'use strict';

const { query, queryOne } = require('../db');
const { parsePaging } = require('../utils');

module.exports = function registerNotificationRoutes(router) {
  router.get('/api/notifications', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const unreadOnly = ctx.query.get('unread') === '1';
    const where = unreadOnly ? 'WHERE user_id = ? AND is_read = 0' : 'WHERE user_id = ?';
    const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM notifications ${where}`, [ctx.user.id]);
    const rows = await query(
      `SELECT id, title, content, type, is_read, created_at FROM notifications ${where}
        ORDER BY id DESC LIMIT ${pageSize} OFFSET ${offset}`,
      [ctx.user.id],
    );
    return {
      total: totalRow ? Number(totalRow.n) : 0,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        type: r.type,
        isRead: !!r.is_read,
        createdAt: r.created_at,
      })),
    };
  });

  router.post('/api/notifications/:id/read', async (ctx) => {
    await query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?',
      [Number(ctx.params.id), ctx.user.id]);
    return { ok: true };
  });

  router.post('/api/notifications/read-all', async (ctx) => {
    const result = await query('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0',
      [ctx.user.id]);
    return { updated: result.affectedRows };
  });
};