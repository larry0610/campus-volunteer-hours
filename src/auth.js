'use strict';

const crypto = require('crypto');
const config = require('../config');
const { queryOne } = require('./db');
const { toSqlTime, parseTime, HttpError } = require('./utils');

const SCRYPT_KEYLEN = 64;

/** scrypt 加盐哈希，格式: scrypt$salt$hash */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  const candidate = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

/** 自签名令牌: base64url(payload).hmac */
function createToken(payload, ttlSeconds = config.sessionTtlSeconds) {
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const data = b64url(JSON.stringify(body));
  const sig = crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', config.sessionSecret).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function buildCookie(name, value, maxAgeSeconds) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  return parts.join('; ');
}

function clearCookie(name) {
  return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/**
 * 从请求中解析当前用户。
 * 依次尝试 Cookie、Authorization: Bearer、X-Token（便于移动端二维码页面）。
 */
async function getCurrentUser(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookies.cv_token || bearer || req.headers['x-token'] || '';
  const payload = verifyToken(token);
  if (!payload || !payload.uid) return null;

  const user = await queryOne(
    `SELECT id, student_no, name, email, role, college, grade, phone, status,
            email_verified, must_change_password, last_login_at, created_at
       FROM users WHERE id = ?`,
    [payload.uid],
  );
  if (!user || user.status !== 'active') return null;

  // 锁定检查（登录态期间被停用 / 锁定则强制失效）
  if (user.locked_until) {
    const until = parseTime(user.locked_until);
    if (until && until > new Date()) return null;
  }
  return user;
}

/** 登录失败计数与锁定（S02: 连续 5 次错误锁定 15 分钟） */
const MAX_LOGIN_FAIL = 5;
const LOCK_MINUTES = 15;

function lockRemainingSeconds(user) {
  if (!user || !user.locked_until) return 0;
  const until = parseTime(user.locked_until);
  if (!until) return 0;
  return Math.max(0, Math.ceil((until - new Date()) / 1000));
}

function lockedUntilFromNow() {
  return toSqlTime(new Date(Date.now() + LOCK_MINUTES * 60 * 1000));
}

function assertNotLocked(user) {
  const remain = lockRemainingSeconds(user);
  if (remain > 0) {
    throw new HttpError(423, `账号因连续登录失败已被锁定，请 ${Math.ceil(remain / 60)} 分钟后再试`, { lockSeconds: remain });
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  createToken,
  verifyToken,
  parseCookies,
  buildCookie,
  clearCookie,
  getCurrentUser,
  assertNotLocked,
  lockRemainingSeconds,
  lockedUntilFromNow,
  MAX_LOGIN_FAIL,
  LOCK_MINUTES,
};