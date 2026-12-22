'use strict';

const { query, queryOne, invalidateRules } = require('../db');
const {
  HttpError, assert, parsePaging, toSqlTime, randomCode, compact,
} = require('../utils');
const { hashPassword } = require('../auth');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');
const { settleActivity } = require('../services/hours');

const CONFIG_META = {
  round_mode: {
    label: '工时取整方式',
    type: 'select',
    options: [
      { value: 'round_up_half', label: '满 30 分钟计 0.5 小时' },
      { value: 'round_half', label: '四舍五入到 0.5 小时' },
      { value: 'round_down_half', label: '不足 30 分钟不计' },
      { value: 'round_hour', label: '按整小时向下取整' },
    ],
  },
  max_over_ratio: { label: '异常工时阈值（超出计划时长比例）', type: 'number', step: '0.05' },
  appeal_deadline_days: { label: '申诉办结时限（工作日）', type: 'number' },
  qr_rotate_seconds: { label: '签到二维码轮换周期（秒）', type: 'number' },
  code_max_fail: { label: '签到口令允许错误次数', type: 'number' },
  code_lock_seconds: { label: '口令错误锁定时长（秒）', type: 'number' },
  scan_dedupe_seconds: { label: '同设备重复扫码去重窗口（秒）', type: 'number' },
  log_retain_days: { label: '操作日志保留天数', type: 'number' },
};

module.exports = function registerAdminRoutes(router) {
  // ---------- 组织者权限申请审核（S03） ----------
  router.get('/api/admin/organizer-applications', async (ctx) => {
    const status = ctx.query.get('status') || 'pending';
    const where = status === 'all' ? '' : 'WHERE ap.status = ?';
    const params = status === 'all' ? [] : [status];
    const rows = await query(
      `SELECT ap.*, u.name, u.student_no, u.college, u.email
         FROM organizer_applications ap JOIN users u ON u.id = ap.user_id
         ${where} ORDER BY ap.created_at ASC`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      studentNo: r.student_no,
      college: r.college,
      email: r.email,
      organizationName: r.organization_name,
      reason: r.reason,
      status: r.status,
      reviewComment: r.review_comment,
      createdAt: r.created_at,
      reviewedAt: r.reviewed_at,
    }));
  }, { roles: ['admin'] });

  router.post('/api/admin/organizer-applications/:id/review', async (ctx) => {
    const id = Number(ctx.params.id);
    const { approve, comment } = ctx.body || {};
    assert(approve === true || approve === false, 400, '请选择审批结果');
    if (!approve) assert(String(comment || '').trim().length >= 2, 400, '驳回时请填写原因');

    const row = await queryOne('SELECT * FROM organizer_applications WHERE id = ?', [id]);
    assert(row, 404, '申请不存在');
    assert(row.status === 'pending', 400, '该申请已处理');

    await query(
      `UPDATE organizer_applications SET status = ?, reviewed_by = ?, review_comment = ?, reviewed_at = NOW()
        WHERE id = ?`,
      [approve ? 'approved' : 'rejected', ctx.user.id, comment || null, id],
    );
    if (approve) {
      await query("UPDATE users SET role = 'organizer' WHERE id = ? AND role = 'student'", [row.user_id]);
    }
    await logAction(ctx, approve ? 'organizer.approve' : 'organizer.reject', 'organizer_application', id,
      { status: 'pending' }, { status: approve ? 'approved' : 'rejected' });
    await notify(row.user_id,
      approve ? '活动发布权限已开通' : '活动发布权限申请未通过',
      approve ? '你的活动发布权限已开通，刷新页面即可看到“发布活动”入口。'
        : `申请未通过：${comment}。`,
      'organizer_apply');
    return { ok: true };
  }, { roles: ['admin'] });

  // ---------- 账号管理（S26） ----------
  router.get('/api/admin/users', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const where = [];
    const params = [];
    const keyword = ctx.query.get('keyword');
    if (keyword) {
      where.push('(student_no LIKE ? OR name LIKE ? OR email LIKE ?)');
      const like = `%${keyword}%`;
      params.push(like, like, like);
    }
    const role = ctx.query.get('role');
    if (role) { where.push('role = ?'); params.push(role); }
    const status = ctx.query.get('status');
    if (status) { where.push('status = ?'); params.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM users ${whereSql}`, params);
    const rows = await query(
      `SELECT id, student_no, name, email, role, college, grade, phone, status,
              must_change_password, last_login_at, created_at
         FROM users ${whereSql} ORDER BY created_at DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return {
      total: totalRow ? Number(totalRow.n) : 0,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        studentNo: r.student_no,
        name: r.name,
        email: r.email,
        role: r.role,
        college: r.college,
        grade: r.grade,
        phone: r.phone,
        status: r.status,
        mustChangePassword: !!r.must_change_password,
        lastLoginAt: r.last_login_at,
        createdAt: r.created_at,
      })),
    };
  }, { roles: ['admin'] });

  // 批量停用 / 启用（S26 T2）
  router.post('/api/admin/users/batch-status', async (ctx) => {
    const { ids, status, reason } = ctx.body || {};
    assert(Array.isArray(ids) && ids.length, 400, '请选择账号');
    assert(['active', 'disabled'].includes(status), 400, '账号状态不合法');
    const numeric = ids.map(Number).filter(Number.isInteger).filter((id) => id !== ctx.user.id);
    assert(numeric.length, 400, '不能停用当前登录的账号');
    if (status === 'disabled') assert(String(reason || '').trim().length >= 2, 400, '停用账号必须填写原因');

    const placeholders = numeric.map(() => '?').join(',');
    await query(`UPDATE users SET status = ? WHERE id IN (${placeholders})`, [status, ...numeric]);
    for (const id of numeric) {
      await notify(id, status === 'disabled' ? '账号已被停用' : '账号已恢复',
        status === 'disabled' ? `停用原因：${reason}` : '你的账号已恢复使用。', 'account');
    }
    await logAction(ctx, `user.batch_${status}`, 'user', null, null, { ids: numeric, reason });
    return { updated: numeric.length };
  }, { roles: ['admin'] });

  // 重置密码（S26 T3）
  router.post('/api/admin/users/:id/reset-password', async (ctx) => {
    const id = Number(ctx.params.id);
    const user = await queryOne('SELECT * FROM users WHERE id = ?', [id]);
    assert(user, 404, '账号不存在');
    const temp = `Cv${randomCode(6)}`;
    await query('UPDATE users SET password_hash = ?, must_change_password = 1, fail_count = 0, locked_until = NULL WHERE id = ?',
      [hashPassword(temp), id]);
    await logAction(ctx, 'user.reset_password', 'user', id);
    await notify(id, '密码已被重置', '管理员重置了你的登录密码，首次登录后必须修改。', 'account');
    return { tempPassword: temp, mustChangePassword: true };
  }, { roles: ['admin'] });

  // ---------- 异常工时复核（S20） ----------
  router.get('/api/admin/work-hours', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const where = [];
    const params = [];
    if (ctx.query.get('anomaly') === '1') where.push('w.anomaly_flag = 1');
    const status = ctx.query.get('status');
    if (status) { where.push('w.status = ?'); params.push(status); }
    const keyword = ctx.query.get('keyword');
    if (keyword) {
      where.push('(u.name LIKE ? OR u.student_no LIKE ? OR a.title LIKE ?)');
      const like = `%${keyword}%`;
      params.push(like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = await queryOne(
      `SELECT COUNT(*) AS n FROM work_hours w JOIN users u ON u.id = w.user_id
        JOIN activities a ON a.id = w.activity_id ${whereSql}`, params,
    );
    const rows = await query(
      `SELECT w.*, u.name, u.student_no, u.college, a.title, a.start_time, a.end_time
         FROM work_hours w
         JOIN users u ON u.id = w.user_id
         JOIN activities a ON a.id = w.activity_id
         ${whereSql}
        ORDER BY w.anomaly_flag DESC, a.start_time DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return {
      total: totalRow ? Number(totalRow.n) : 0,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        studentNo: r.student_no,
        college: r.college,
        title: r.title,
        startTime: r.start_time,
        rawMinutes: r.raw_minutes,
        plannedMinutes: r.planned_minutes,
        hours: Number(r.hours),
        status: r.status,
        anomaly: !!r.anomaly_flag,
        anomalyReason: r.anomaly_reason,
        remark: r.remark,
        ruleSnapshot: r.rule_snapshot,
      })),
    };
  }, { roles: ['admin'] });

  router.post('/api/admin/work-hours/:id/review', async (ctx) => {
    const id = Number(ctx.params.id);
    const { action, hours, comment } = ctx.body || {};
    assert(['verified', 'corrected'].includes(action), 400, '请选择复核结论');
    const row = await queryOne('SELECT * FROM work_hours WHERE id = ?', [id]);
    assert(row, 404, '工时记录不存在');

    if (action === 'verified') {
      await query('UPDATE work_hours SET anomaly_flag = 0, anomaly_reason = NULL, remark = ? WHERE id = ?',
        [`已复核无误${comment ? `：${comment}` : ''}`, id]);
    } else {
      const target = Number(hours);
      assert(Number.isFinite(target) && target >= 0 && target <= 99, 400, '修正后的工时需为 0—99 之间的数字');
      await query(
        `UPDATE work_hours SET hours = ?, status = 'adjusted', anomaly_flag = 0, anomaly_reason = NULL,
                remark = ?, granted_at = NOW() WHERE id = ?`,
        [Math.round(target * 10) / 10, `管理员复核修正：${Number(row.hours)}h → ${target}h`, id],
      );
    }
    await logAction(ctx, `workhours.review_${action}`, 'work_hours', id,
      { hours: Number(row.hours), anomaly: !!row.anomaly_flag },
      { hours: action === 'corrected' ? Number(hours) : Number(row.hours) });
    await notify(row.user_id, '工时记录已复核',
      action === 'verified' ? '你的异常工时记录经复核无误。' : `你的工时已修正为 ${hours} 小时。`, 'workhours');
    return { ok: true };
  }, { roles: ['admin'] });

  // 手动触发核算
  router.post('/api/admin/activities/:id/settle', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    const result = await settleActivity(id);
    await logAction(ctx, 'workhours.settle', 'activity', id, null, result);
    return result;
  }, { roles: ['admin'] });

  // ---------- 操作日志（S27） ----------
  router.get('/api/admin/logs', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const where = [];
    const params = [];
    const action = ctx.query.get('action');
    if (action) { where.push('l.action LIKE ?'); params.push(`%${action}%`); }
    const keyword = ctx.query.get('keyword');
    if (keyword) { where.push('(l.user_name LIKE ? OR l.target_type LIKE ?)'); params.push(`%${keyword}%`, `%${keyword}%`); }
    const dateFrom = ctx.query.get('dateFrom');
    if (dateFrom) { where.push('l.created_at >= ?'); params.push(`${dateFrom} 00:00:00`); }
    const dateTo = ctx.query.get('dateTo');
    if (dateTo) { where.push('l.created_at <= ?'); params.push(`${dateTo} 23:59:59`); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM audit_logs l ${whereSql}`, params);
    const rows = await query(
      `SELECT l.* FROM audit_logs l ${whereSql} ORDER BY l.id DESC LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return {
      total: totalRow ? Number(totalRow.n) : 0,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        userName: r.user_name,
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        before: r.before_value,
        after: r.after_value,
        ip: r.ip,
        createdAt: r.created_at,
      })),
    };
  }, { roles: ['admin'] });

  // 清理过期日志（S27 留存 180 天）
  router.post('/api/admin/logs/purge', async (ctx) => {
    const { getRules } = require('../db');
    const rules = await getRules();
    const days = Number(rules.log_retain_days || 180);
    const result = await query(
      'DELETE FROM audit_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)', [days],
    );
    await logAction(ctx, 'log.purge', 'audit_log', null, null, { days, deleted: result.affectedRows });
    return { deleted: result.affectedRows, retainDays: days };
  }, { roles: ['admin'] });

  // ---------- 规则参数配置（S30） ----------
  router.get('/api/admin/configs', async (ctx) => {
    const rows = await query('SELECT * FROM configs ORDER BY config_key');
    const merged = new Map(rows.map((r) => [r.config_key, r]));
    const items = Object.entries(CONFIG_META).map(([key, meta]) => {
      const row = merged.get(key);
      return {
        key,
        label: meta.label,
        type: meta.type,
        options: meta.options || null,
        value: row ? row.config_value : config_default(key),
        description: row ? row.description : null,
        updatedAt: row ? row.updated_at : null,
      };
    });
    return { items };
  }, { roles: ['admin'] });

  router.put('/api/admin/configs', async (ctx) => {
    const body = ctx.body || {};
    const updated = [];
    for (const [key, value] of Object.entries(body)) {
      if (!CONFIG_META[key]) continue;
      const meta = CONFIG_META[key];
      if (meta.type === 'number') {
        const num = Number(value);
        assert(Number.isFinite(num) && num >= 0, 400, `${meta.label} 必须是非负数字`);
      } else if (meta.type === 'select') {
        assert(meta.options.some((o) => o.value === value), 400, `${meta.label} 取值不合法`);
      }
      const before = await queryOne('SELECT config_value FROM configs WHERE config_key = ?', [key]);
      await query(
        `INSERT INTO configs (config_key, config_value, description, updated_by)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE config_value = VALUES(config_value), updated_by = VALUES(updated_by)`,
        [key, String(value), meta.label, ctx.user.id],
      );
      updated.push({ key, from: before ? before.config_value : null, to: String(value) });
    }
    invalidateRules();
    await logAction(ctx, 'config.update', 'config', null, null, { updated });
    return { updated };
  }, { roles: ['admin'] });

  // 学期管理（S22 依赖）
  router.get('/api/admin/semesters', async (ctx) => {
    const rows = await query('SELECT * FROM semesters ORDER BY start_date DESC');
    return rows;
  }, { roles: ['admin'] });

  router.post('/api/admin/semesters', async (ctx) => {
    const { name, displayName, startDate, endDate, isCurrent } = ctx.body || {};
    assert(name && displayName && startDate && endDate, 400, '请填写完整的学期信息');
    const result = await query(
      'INSERT INTO semesters (name, display_name, start_date, end_date, is_current) VALUES (?, ?, ?, ?, 0)',
      [name, displayName, startDate, endDate],
    );
    if (isCurrent) {
      await query('UPDATE semesters SET is_current = 0');
      await query('UPDATE semesters SET is_current = 1 WHERE id = ?', [result.insertId]);
    }
    await logAction(ctx, 'semester.create', 'semester', result.insertId, null, { name });
    return { id: result.insertId };
  }, { roles: ['admin'] });

  router.post('/api/admin/semesters/:id/current', async (ctx) => {
    const id = Number(ctx.params.id);
    await query('UPDATE semesters SET is_current = 0');
    await query('UPDATE semesters SET is_current = 1 WHERE id = ?', [id]);
    await logAction(ctx, 'semester.set_current', 'semester', id);
    return { ok: true };
  }, { roles: ['admin'] });
};

function config_default(key) {
  return {
    round_mode: 'round_up_half',
    max_over_ratio: '0.2',
    appeal_deadline_days: '3',
    qr_rotate_seconds: '60',
    code_max_fail: '3',
    code_lock_seconds: '60',
    scan_dedupe_seconds: '10',
    log_retain_days: '180',
  }[key] || '';
}