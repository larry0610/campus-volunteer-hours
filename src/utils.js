'use strict';

const crypto = require('crypto');

/** 本地时间 -> 'YYYY-MM-DD HH:mm:ss'（与 MySQL DATETIME 对齐，避免 UTC 偏移） */
function toSqlTime(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} `
    + `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}`;
}

function toSqlDate(date = new Date()) {
  return toSqlTime(date).slice(0, 10);
}

/** '2026-11-09 08:00:00' -> Date（按本地时间解析） */
function parseTime(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const normalized = String(value).trim().replace(' ', 'T');
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

function minutesBetween(a, b) {
  const start = parseTime(a);
  const end = parseTime(b);
  if (!start || !end) return 0;
  return Math.max(0, Math.round((end - start) / 60000));
}

/** 在给定时间上增加工作日（用于申诉 3 个工作日时限） */
function addWorkdays(date, days) {
  const d = new Date(date.getTime());
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const w = d.getDay();
    if (w !== 0 && w !== 6) added += 1;
  }
  return d;
}

/** 统一 API 响应 */
function ok(res, data = null, message = 'ok') {
  sendJson(res, 200, { code: 0, message, data });
}

function fail(res, status, message, extra = {}) {
  sendJson(res, status, { code: status, message, ...extra });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function assert(condition, status, message, extra) {
  if (!condition) throw new HttpError(status, message, extra);
}

/** 分页参数解析 */
function parsePaging(qs) {
  const page = Math.max(1, parseInt(qs.get('page') || '1', 10) || 1);
  const rawSize = parseInt(qs.get('pageSize') || '20', 10) || 20;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function randomCode(len = 6) {
  let s = '';
  for (let i = 0; i < len; i += 1) s += crypto.randomInt(0, 10);
  return s;
}

function randomToken(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function appealNo(seq) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `SQ${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${String(seq).padStart(4, '0')}`;
}

/** 手机号/邮箱脱敏 */
function maskPhone(phone) {
  if (!phone) return '';
  return String(phone).replace(/^(\d{3})\d{4}(\d{3,})$/, '$1****$2');
}

function maskEmail(email) {
  if (!email) return '';
  const [name, domain] = String(email).split('@');
  if (!domain) return email;
  const visible = name.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`;
}

/** 去掉 undefined，便于拼装 SQL 更新字段 */
function compact(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

module.exports = {
  toSqlTime,
  toSqlDate,
  parseTime,
  minutesBetween,
  addWorkdays,
  ok,
  fail,
  sendJson,
  HttpError,
  assert,
  parsePaging,
  randomCode,
  randomToken,
  appealNo,
  maskPhone,
  maskEmail,
  compact,
};