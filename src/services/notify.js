'use strict';

const { query } = require('../db');

/** 站内通知（S03 审批结果 / S12 报名结果 / S24 申诉结果） */
async function notify(userId, title, content, type = 'system') {
  if (!userId) return;
  try {
    await query(
      'INSERT INTO notifications (user_id, title, content, type) VALUES (?, ?, ?, ?)',
      [userId, title, String(content || '').slice(0, 500), type],
    );
  } catch (err) {
    console.error('[notify] 写入失败', err.message);
  }
}

module.exports = { notify };