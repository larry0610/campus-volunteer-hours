'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../config');
const { HttpError, sendJson } = require('./utils');
const { getCurrentUser } = require('./auth');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

class Router {
  constructor() {
    this.routes = [];
  }

  /**
   * 注册路由。handler(ctx) 返回任意 JSON 数据；抛出 HttpError 会转成对应状态码。
   */
  add(method, pattern, handler, options = {}) {
    const keys = [];
    const regexSource = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        if (seg === '*') return '(.*)';
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({
      method,
      regex: new RegExp(`^${regexSource}$`),
      keys,
      handler,
      options,
    });
    return this;
  }

  get(p, h, o) { return this.add('GET', p, h, o); }
  post(p, h, o) { return this.add('POST', p, h, o); }
  put(p, h, o) { return this.add('PUT', p, h, o); }
  patch(p, h, o) { return this.add('PATCH', p, h, o); }
  delete(p, h, o) { return this.add('DELETE', p, h, o); }

  match(method, pathname) {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = route.regex.exec(pathname);
      if (!m) continue;
      const params = {};
      route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route, params };
    }
    return null;
  }
}

async function readBody(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, '请求体过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req) {
  const buf = await readBody(req, 2 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch (_) {
    throw new HttpError(400, '请求体不是合法的 JSON');
  }
}

/**
 * 解析 multipart/form-data。只用于附件上传（S23），限制总大小 5MB。
 */
async function readMultipart(req, limit = config.maxUploadBytes) {
  const contentType = req.headers['content-type'] || '';
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) throw new HttpError(400, '请使用 multipart/form-data 上传');
  const boundary = `--${m[1] || m[2]}`;
  const buf = await readBody(req, limit + 64 * 1024);

  const fields = {};
  const files = [];
  const parts = [];
  let start = buf.indexOf(Buffer.from(boundary));
  if (start === -1) throw new HttpError(400, '上传内容格式错误');
  while (start !== -1) {
    const from = start + boundary.length;
    if (buf.slice(from, from + 2).toString() === '--') break;
    const next = buf.indexOf(Buffer.from(boundary), from);
    if (next === -1) break;
    const segment = buf.slice(from + 2, next - 2); // 去掉前导 \r\n 与结尾 \r\n
    const headerEnd = segment.indexOf('\r\n\r\n');
    if (headerEnd !== -1) {
      const headerText = segment.slice(0, headerEnd).toString('utf8');
      const data = segment.slice(headerEnd + 4);
      const nameMatch = /name="([^"]*)"/i.exec(headerText);
      const fileMatch = /filename="([^"]*)"/i.exec(headerText);
      const mimeMatch = /Content-Type:\s*([^\r\n]+)/i.exec(headerText);
      const name = nameMatch ? nameMatch[1] : '';
      if (fileMatch) {
        if (fileMatch[1]) {
          if (data.length > limit) throw new HttpError(413, '附件超过 5MB，请压缩后再上传');
          files.push({
            field: name,
            filename: fileMatch[1],
            mime: mimeMatch ? mimeMatch[1].trim() : 'application/octet-stream',
            data,
          });
        }
      } else {
        fields[name] = data.toString('utf8');
      }
      parts.push(name);
    }
    start = next;
  }
  return { fields, files };
}

function sanitizeName(name) {
  return String(name).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(-80);
}

/** 静态文件服务，带 SPA 回退 */
function serveStatic(req, res, urlPath) {
  const root = path.join(__dirname, '..', 'public');
  let relative = decodeURIComponent(urlPath);
  if (relative === '/' || relative === '') relative = '/index.html';
  const target = path.normalize(path.join(root, relative));
  if (!target.startsWith(root)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    });
    fs.createReadStream(target).pipe(res);
    return true;
  }
  // SPA 路由回退
  if (!path.extname(relative)) {
    const index = path.join(root, 'index.html');
    if (fs.existsSync(index)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
      fs.createReadStream(index).pipe(res);
      return true;
    }
  }
  return false;
}

/**
 * 创建请求处理函数：匹配路由 -> 认证 -> 调用 handler -> 统一响应。
 */
function createHandler(router) {
  return async function handler(req, res) {
    const started = Date.now();
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // 静态资源
    if (!pathname.startsWith('/api/')) {
      if (serveStatic(req, res, pathname)) return;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 Not Found');
      return;
    }

    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Token, X-Device-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const matched = router.match(req.method, pathname);
    if (!matched) {
      sendJson(res, 404, { code: 404, message: `接口不存在: ${req.method} ${pathname}` });
      return;
    }

    const ctx = {
      req,
      res,
      url,
      params: matched.params,
      query: url.searchParams,
      pathname,
      origin: `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${config.port}`}`,
      ip: (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
        || req.socket.remoteAddress || '',
      deviceId: req.headers['x-device-id'] || '',
      user: null,
      body: {},
      files: [],
      started,
    };

    try {
      const { options } = matched.route;
      if (options.auth !== false) {
        ctx.user = await getCurrentUser(req);
        if (!ctx.user && options.auth !== 'optional') {
          throw new HttpError(401, '请先登录');
        }
        if (ctx.user && options.roles && options.roles.length
          && !options.roles.includes(ctx.user.role)) {
          throw new HttpError(403, '当前角色无权访问该功能');
        }
      }

      if (req.method !== 'GET' && req.method !== 'DELETE') {
        const ct = req.headers['content-type'] || '';
        if (ct.includes('multipart/form-data')) {
          const mp = await readMultipart(req);
          ctx.body = mp.fields;
          ctx.files = mp.files;
        } else if (ct.includes('application/json')) {
          ctx.body = await readJson(req);
        }
      }

      const result = await matched.route.handler(ctx);
      if (res.writableEnded) return;
      if (result && result.__raw === true) return; // 处理器自行输出
      sendJson(res, 200, { code: 0, message: 'ok', data: result === undefined ? null : result });
    } catch (err) {
      if (res.writableEnded) return;
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) {
        console.error(`[ERROR] ${req.method} ${pathname}`, err);
      }
      if (status === 403) {
        // S04 T3：越权访问记录日志，便于管理员审计
        const { logAction } = require('./services/audit');
        logAction(ctx, 'security.forbidden', 'path', null, null,
          { method: req.method, path: pathname, role: ctx.user ? ctx.user.role : 'guest' });
      }
      sendJson(res, status, {
        code: status,
        message: err.message || '服务器内部错误',
        ...(err.extra || {}),
      });
    } finally {
      if (process.env.LOG_REQUESTS === '1') {
        console.log(`${req.method} ${pathname} ${Date.now() - started}ms`);
      }
    }
  };
}

module.exports = {
  Router,
  createHandler,
  readJson,
  readMultipart,
  readBody,
  serveStatic,
  sanitizeName,
  MIME,
};
