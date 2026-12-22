'use strict';

const ExcelJS = require('exceljs');
const { query, queryOne, transaction } = require('../db');
const { HttpError, assert, toSqlTime, parseTime, maskPhone } = require('../utils');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');
const { assertEnrollable, deriveActivityState } = require('../services/activities');

const OCCUPY_STATUS = "('pending','approved')";

module.exports = function registerEnrollmentRoutes(router) {
  // 报名（S11）
  router.post('/api/activities/:id/enroll', async (ctx) => {
    assert(ctx.user.role === 'student' || ctx.user.role === 'organizer', 403, '管理员账号不参与报名');
    const id = Number(ctx.params.id);

    const result = await transaction(async (tx) => {
      const activity = await tx.queryOne('SELECT * FROM activities WHERE id = ? FOR UPDATE', [id]);
      if (!activity) throw new HttpError(404, '活动不存在');

      const check = assertEnrollable(activity);
      if (!check.ok) throw new HttpError(409, check.msg);

      const occupied = await tx.queryOne(
        `SELECT COUNT(*) AS n FROM enrollments WHERE activity_id = ? AND status IN ${OCCUPY_STATUS}`,
        [id],
      );
      if (Number(occupied.n) >= Number(activity.recruit_count)) {
        throw new HttpError(409, '名额已满');
      }

      const existing = await tx.queryOne(
        'SELECT * FROM enrollments WHERE activity_id = ? AND user_id = ?', [id, ctx.user.id],
      );
      if (existing) {
        if (existing.status === 'pending' || existing.status === 'approved') {
          throw new HttpError(409, '你已报名该活动，请勿重复提交');
        }
        if (existing.status === 'rejected') {
          throw new HttpError(409, existing.reject_reason
            ? `你的报名被驳回：${existing.reject_reason}`
            : '你的报名已被驳回');
        }
        await tx.execute(
          `UPDATE enrollments SET status='pending', applied_at=NOW(), reviewed_by=NULL,
                  reviewed_at=NULL, reject_reason=NULL WHERE id = ?`,
          [existing.id],
        );
        return { enrollmentId: existing.id, status: 'pending', reapplied: true };
      }

      const inserted = await tx.execute(
        `INSERT INTO enrollments (activity_id, user_id, status) VALUES (?, ?, 'pending')`,
        [id, ctx.user.id],
      );
      return { enrollmentId: inserted.insertId, status: 'pending', reapplied: false };
    });

    await logAction(ctx, 'enrollment.create', 'activity', id, null, result);
    await notify(ctx.user.id, '报名已提交',
      '报名信息已提交，请等待活动组织者确认。确认后请按时到场并扫码签到。', 'enrollment');

    // 通知组织者
    const activity = await queryOne('SELECT title, organizer_id FROM activities WHERE id = ?', [id]);
    if (activity) {
      await notify(activity.organizer_id, '收到新的报名',
        `${ctx.user.name}（${ctx.user.student_no}）报名了《${activity.title}》，请及时审核。`, 'enrollment');
    }
    return result;
  });

  // 撤销报名（S11）
  router.delete('/api/activities/:id/enroll', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    const state = deriveActivityState(activity);
    assert(!state.serviceOngoing && !state.ended, 409, '活动已开始，无法撤销报名；如无法参加请联系组织者');

    const enrollment = await queryOne(
      'SELECT * FROM enrollments WHERE activity_id = ? AND user_id = ?', [id, ctx.user.id],
    );
    assert(enrollment, 404, '你还没有报名该活动');
    assert(['pending', 'approved'].includes(enrollment.status), 409, '当前状态无法撤销');

    await query("UPDATE enrollments SET status = 'cancelled', reviewed_at = NOW() WHERE id = ?",
      [enrollment.id]);
    await logAction(ctx, 'enrollment.cancel', 'enrollment', enrollment.id, { status: enrollment.status },
      { status: 'cancelled' });
    return { ok: true, status: 'cancelled' };
  });

  // 报名审核（S12）：单条
  router.post('/api/activities/:id/enrollments/:enrollmentId/review', async (ctx) => {
    const id = Number(ctx.params.id);
    const enrollmentId = Number(ctx.params.enrollmentId);
    const { approve, reason } = ctx.body || {};
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权审核该报名');

    const enrollment = await queryOne(
      `SELECT e.*, u.name, u.student_no FROM enrollments e JOIN users u ON u.id = e.user_id
        WHERE e.id = ? AND e.activity_id = ?`,
      [enrollmentId, id],
    );
    assert(enrollment, 404, '报名记录不存在');
    assert(enrollment.status === 'pending', 400, '该报名不在待确认状态');
    assert(approve === true || approve === false, 400, '请选择确认或驳回');
    if (approve === false) assert(String(reason || '').trim().length >= 2, 400, '驳回时请填写原因');

    await query(
      `UPDATE enrollments SET status = ?, reviewed_by = ?, reviewed_at = NOW(), reject_reason = ?
        WHERE id = ?`,
      [approve ? 'approved' : 'rejected', ctx.user.id, approve ? null : reason, enrollmentId],
    );
    await logAction(ctx, approve ? 'enrollment.approve' : 'enrollment.reject', 'enrollment', enrollmentId,
      { status: 'pending' }, { status: approve ? 'approved' : 'rejected', reason: reason || null });
    await notify(enrollment.user_id,
      approve ? '报名已确认' : '报名未通过',
      approve ? `你报名的《${activity.title}》已确认，请按时参加并扫码签到。`
        : `你报名的《${activity.title}》未通过：${reason}。`,
      'enrollment');
    return { ok: true, status: approve ? 'approved' : 'rejected' };
  });

  // 批量确认 / 驳回（S12 T2）
  router.post('/api/activities/:id/enrollments/batch', async (ctx) => {
    const id = Number(ctx.params.id);
    const { ids, action, reason } = ctx.body || {};
    assert(Array.isArray(ids) && ids.length > 0, 400, '请选择要处理的报名记录');
    assert(['approve', 'reject'].includes(action), 400, '操作类型不合法');
    if (action === 'reject') assert(String(reason || '').trim().length >= 2, 400, '批量驳回时请填写原因');

    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权审核该报名');

    const numericIds = ids.map(Number).filter(Number.isInteger);
    assert(numericIds.length > 0, 400, '报名编号不合法');
    const placeholders = numericIds.map(() => '?').join(',');
    const rows = await query(
      `SELECT id, user_id FROM enrollments WHERE activity_id = ? AND status = 'pending' AND id IN (${placeholders})`,
      [id, ...numericIds],
    );
    if (!rows.length) return { updated: 0 };

    await query(
      `UPDATE enrollments SET status = ?, reviewed_by = ?, reviewed_at = NOW(), reject_reason = ?
        WHERE activity_id = ? AND status = 'pending' AND id IN (${rows.map(() => '?').join(',')})`,
      [action === 'approve' ? 'approved' : 'rejected', ctx.user.id,
        action === 'reject' ? reason : null, id, ...rows.map((r) => r.id)],
    );
    for (const r of rows) {
      await notify(r.user_id,
        action === 'approve' ? '报名已确认' : '报名未通过',
        action === 'approve'
          ? `你报名的《${activity.title}》已确认，请按时参加并扫码签到。`
          : `你报名的《${activity.title}》未通过：${reason}。`,
        'enrollment');
    }
    await logAction(ctx, `enrollment.batch_${action}`, 'activity', id, null,
      { ids: rows.map((r) => r.id), reason: reason || null });
    return { updated: rows.length };
  });

  // 名单导出（S13）：Excel + 字段脱敏开关 + 导出审计
  router.get('/api/activities/:id/export', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权导出该名单');

    const mask = ctx.query.get('mask');
    const shouldMask = mask === null ? ctx.user.role !== 'admin' : mask !== '0';

    const rows = await query(
      `SELECT e.status, e.applied_at, u.name, u.student_no, u.college, u.grade, u.phone, u.email,
              c.checkin_at, c.checkout_at, w.hours, w.status AS hours_status
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         LEFT JOIN checkins c ON c.activity_id = e.activity_id AND c.user_id = e.user_id
         LEFT JOIN work_hours w ON w.activity_id = e.activity_id AND w.user_id = e.user_id
        WHERE e.activity_id = ? ORDER BY u.student_no`,
      [id],
    );

    const workbook = new ExcelJS.Workbook();
    workbook.creator = '校园活动志愿工时管理系统';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet('报名名单');
    sheet.columns = [
      { header: '序号', key: 'index', width: 8 },
      { header: '姓名', key: 'name', width: 12 },
      { header: '学号', key: 'studentNo', width: 16 },
      { header: '学院', key: 'college', width: 20 },
      { header: '年级', key: 'grade', width: 10 },
      { header: '联系方式', key: 'phone', width: 18 },
      { header: '邮箱', key: 'email', width: 26 },
      { header: '报名状态', key: 'status', width: 12 },
      { header: '报名时间', key: 'appliedAt', width: 20 },
      { header: '签到时间', key: 'checkinAt', width: 20 },
      { header: '签退时间', key: 'checkoutAt', width: 20 },
      { header: '核定工时', key: 'hours', width: 12 },
    ];
    const STATUS_TEXT = { pending: '待确认', approved: '已确认', rejected: '已驳回', cancelled: '已撤销' };
    rows.forEach((r, i) => {
      sheet.addRow({
        index: i + 1,
        name: r.name,
        studentNo: r.student_no,
        college: r.college || '',
        grade: r.grade || '',
        phone: shouldMask ? maskPhone(r.phone) : (r.phone || ''),
        email: shouldMask ? String(r.email || '').replace(/^(.{2}).*(@.*)$/, '$1***$2') : r.email,
        status: STATUS_TEXT[r.status] || r.status,
        appliedAt: r.applied_at || '',
        checkinAt: r.checkin_at || '',
        checkoutAt: r.checkout_at || '',
        hours: r.hours_status === 'granted' || r.hours_status === 'adjusted' ? Number(r.hours) : '未发放',
      });
    });
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FE' } };

    await logAction(ctx, 'enrollment.export', 'activity', id, null,
      { count: rows.length, masked: shouldMask });

    const buffer = await workbook.xlsx.writeBuffer();
    const filename = encodeURIComponent(`${activity.title}-报名名单.xlsx`);
    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="enrollments-${id}.xlsx"; filename*=UTF-8''${filename}`,
    });
    ctx.res.end(Buffer.from(buffer));
    return { __raw: true };
  });
};