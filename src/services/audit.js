'use strict';

const { query } = require('../db');

/**
 * 写操作日志（S27 / S04 越权访问）。
 * before/after 允许传对象，内部序列化为 JSON 文本。
 */
async function logAction(ctx, action, targetType = null, targetId = null, before = null, after = null) {
  const user = ctx && ctx.user ? ctx.user : null;
  try {
    await query(
      `INSERT INTO audit_logs (user_id, user_name, action, target_type, target_id, before_value, after_value, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user ? user.id : null,
        user ? user.name : (ctx && ctx.body && ctx.body.student_no) || '匿名',
        action,
        targetType,
        targetId,
        before === null ? null : JSON.stringify(before).slice(0, 4000),
        after === null ? null : JSON.stringify(after).slice(0, 4000),
        ctx ? ctx.ip : null,
      ],
    );
  } catch (err) {
    console.error('[audit] 写入失败', err.message);
  }
}

module.exports = { logAction };