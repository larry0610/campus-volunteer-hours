'use strict';

const mysql = require('mysql2/promise');
const config = require('../config');

const pool = mysql.createPool(config.db);

/** 简易查询封装：返回 rows */
async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

/** 查询单条 */
async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows.length ? rows[0] : null;
}

/** 事务封装：fn 抛出异常则整体回滚 */
async function transaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const api = {
      query: async (sql, params = []) => {
        const [rows] = await conn.execute(sql, params);
        return rows;
      },
      queryOne: async (sql, params = []) => {
        const [rows] = await conn.execute(sql, params);
        return rows.length ? rows[0] : null;
      },
      execute: async (sql, params = []) => {
        const [result] = await conn.execute(sql, params);
        return result;
      },
    };
    const result = await fn(api);
    await conn.commit();
    return result;
  } catch (err) {
    try { await conn.rollback(); } catch (_) { /* ignore */ }
    throw err;
  } finally {
    conn.release();
  }
}

/** 读取系统参数表，合并默认值 */
let rulesCache = null;
let rulesCachedAt = 0;
async function getRules(force = false) {
  if (!force && rulesCache && Date.now() - rulesCachedAt < 5000) return rulesCache;
  const defaults = { ...config.defaultRules };
  try {
    const rows = await query('SELECT config_key, config_value FROM configs');
    for (const r of rows) defaults[r.config_key] = r.config_value;
  } catch (_) { /* 表尚未初始化时使用默认值 */ }
  rulesCache = defaults;
  rulesCachedAt = Date.now();
  return defaults;
}

function invalidateRules() {
  rulesCache = null;
}

async function healthCheck() {
  const row = await queryOne('SELECT 1 AS ok');
  return row && row.ok === 1;
}

module.exports = { pool, query, queryOne, transaction, getRules, invalidateRules, healthCheck };