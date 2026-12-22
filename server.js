'use strict';

const http = require('http');
const config = require('./config');
const { Router, createHandler } = require('./src/framework');
const { logAction } = require('./src/services/audit');
const { tickActivityStatuses } = require('./src/services/activities');
const { remindOverdueAppeals } = require('./src/routes/appeals');
const db = require('./src/db');

const router = new Router();

// ---- 路由注册 ----
require('./src/routes/auth')(router);
require('./src/routes/activities')(router);
require('./src/routes/enrollments')(router);
require('./src/routes/checkin')(router);
require('./src/routes/workhours')(router);
require('./src/routes/appeals')(router);
require('./src/routes/admin')(router);
require('./src/routes/reports')(router);
require('./src/routes/notifications')(router);

// ---- 健康检查 ----
router.get('/api/health', async () => {
  const ok = await db.healthCheck();
  return {
    status: ok ? 'up' : 'degraded',
    database: config.db.database,
    time: new Date().toISOString(),
    version: process.env.npm_package_version || '1.0.0',
  };
}, { auth: false });

const handler = createHandler(router);

// 越权访问写审计日志（S04 T3：学生直接访问管理端返回 403 并记录日志）
function withForbiddenAudit(req, res) {
  const originalWriteHead = res.writeHead.bind(res);
  res.writeHead = function patched(statusCode, ...rest) {
    if (statusCode === 403) {
      const fakeCtx = {
        user: null,
        ip: (req.headers['x-forwarded-for'] || '').split(',')[0].trim()
          || (req.socket && req.socket.remoteAddress) || '',
        body: {},
      };
      logAction(fakeCtx, 'security.forbidden', 'path', null, null,
        { method: req.method, path: req.url });
    }
    res.writeHead = originalWriteHead;
    return originalWriteHead(statusCode, ...rest);
  };
  return handler(req, res);
}

const server = http.createServer((req, res) => withForbiddenAudit(req, res));

let tickTimer = null;
let appealTimer = null;

server.listen(config.port, config.host, async () => {
  console.log('');
  console.log('  ┌──────────────────────────────────────────────┐');
  console.log('  │   校园活动志愿工时管理系统  已启动           │');
  console.log('  └──────────────────────────────────────────────┘');
  console.log(`  访问地址 : http://localhost:${config.port}`);
  console.log(`  局域网   : http://${config.lanAddress}:${config.port}  （手机扫码签到请用此地址）`);
  console.log(`  数据库   : mysql://${config.db.host}:${config.db.port}/${config.db.database}`);
  console.log(`  运行模式 : ${config.demoMode ? '演示（验证码回显）' : '生产'}`);
  console.log('');

  try {
    await db.healthCheck();
    console.log('  [OK] 数据库连接正常');
  } catch (err) {
    console.error('  [ERR] 数据库连接失败：', err.message);
    console.error('        请先执行: npm run init-db && npm run seed');
  }

  // 每 30 秒推进活动状态并结算工时（幂等）
  tickTimer = setInterval(() => {
    tickActivityStatuses().catch((err) => console.error('[tick]', err.message));
  }, 30 * 1000);
  tickTimer.unref();

  // 每 10 分钟检查申诉超时
  appealTimer = setInterval(() => {
    remindOverdueAppeals().catch((err) => console.error('[appeal-remind]', err.message));
  }, 10 * 60 * 1000);
  appealTimer.unref();

  // 启动后立即跑一次
  tickActivityStatuses().catch(() => {});
});

function shutdown(signal) {
  console.log(`\n[${signal}] 正在关闭服务...`);
  clearInterval(tickTimer);
  clearInterval(appealTimer);
  server.close(() => {
    db.pool.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = server;
