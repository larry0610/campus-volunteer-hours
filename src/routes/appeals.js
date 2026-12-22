'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../../config');
const { query, queryOne } = require('../db');
const {
  HttpError, assert, parsePaging, toSqlTime, addWorkdays, appealNo, randomToken,
} = require('../utils');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');
const { sanitizeName } = require('../framework');

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

function saveAttachment(file) {
  if (!file) return null;
  if (!ALLOWED_MIME.includes(file.mime)) {
    throw new HttpError(400, '仅支持 JPG / PNG / WEBP / PDF 格式的签到截图');
  }
  if (file.data.length > config.maxUploadBytes) {
    throw new HttpError(413, '附件超过 5MB，请压缩后再上传');
  }
  if (!fs.existsSync(config.uploadDir)) fs.mkdirSync(config.uploadDir, { recursive: true });
  const ext = path.extname(file.filename) || (file.mime === 'application/pdf' ? '.pdf' : '.png');
  const name = `appeal-${Date.now()}-${randomToken(4)}${ext}`;
  fs.writeFileSync(path.join(config.uploadDir, name), file.data);
  return `/uploads/${sanitizeName(name)}`;
}

module.exports = function registerAppealRoutes(router) {
  // 提交申诉（S23）
  router.post('/api/appeals', async (ctx) => {
    const workHourId = ctx.body.workHourId ? Number(ctx.body.workHourId) : null;
    const reason = String(ctx.body.reason || '').trim();
    assert(reason.length >= 6, 400, '请把申诉理由写清楚（不少于 6 个字）');
    assert(reason.length <= 1000, 400, '申诉理由不能超过 1000 字');

    let workHour = null;
    if (workHourId) {
      workHour = await queryOne(
        'SELECT * FROM work_hours WHERE id = ? AND user_id = ?', [workHourId, ctx.user.id],
      );
      assert(workHour, 404, '工时记录不存在或不属于你');
    } else {
      const activityId = Number(ctx.body.activityId);
      workHour = await queryOne(
        'SELECT * FROM work_hours WHERE activity_id = ? AND user_id = ?', [activityId, ctx.user.id],
      );
    }

    const pending = workHour
      ? await queryOne(
        "SELECT id FROM appeals WHERE work_hour_id = ? AND status IN ('submitted','processing')",
        [workHour.id],
      )
      : null;
    assert(!pending, 409, '该条工时已有正在处理的申诉，请耐心等待');

    let attachment = null;
    const file = (ctx.files || []).find((f) => f.field === 'attachment');
    if (file) attachment = saveAttachment(file);

    const dayCount = await queryOne('SELECT COUNT(*) AS n FROM appeals WHERE DATE(created_at) = CURDATE()');
    let no = appealNo(Number(dayCount.n) + 1);
    let attempts = 0;
    while (attempts < 5) {
      const exists = await queryOne('SELECT id FROM appeals WHERE appeal_no = ?', [no]);
      if (!exists) break;
      attempts += 1;
      no = appealNo(Number(dayCount.n) + 1 + attempts);
    }

    const deadline = toSqlTime(addWorkdays(new Date(), 3));
    const result = await query(
      `INSERT INTO appeals (appeal_no, user_id, work_hour_id, activity_id, reason, attachment, deadline)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [no, ctx.user.id, workHour ? workHour.id : null, workHour ? workHour.activity_id : null,
        reason, attachment, deadline],
    );
    const appealId = result.insertId;
    await logAction(ctx, 'appeal.create', 'appeal', appealId, null, { appealNo: no, workHourId });
    await notify(ctx.user.id, '申诉已提交',
      `申诉单号 ${no} 已提交，校团委将在 3 个工作日内办结。`, 'appeal');

    const admins = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
    const activity = workHour
      ? await queryOne('SELECT title FROM activities WHERE id = ?', [workHour.activity_id])
      : null;
    for (const a of admins) {
      await notify(a.id, '收到新的工时申诉',
        `${ctx.user.name}（${ctx.user.student_no}）对《${activity ? activity.title : '工时记录'}》提出申诉，单号 ${no}。`,
        'appeal');
    }
    return { id: appealId, appealNo: no, deadline };
  });

  // 我的申诉列表
  router.get('/api/appeals/mine', async (ctx) => {
    const rows = await query(
      `SELECT ap.*, a.title, a.start_time, w.hours AS current_hours, w.raw_minutes
         FROM appeals ap
         LEFT JOIN activities a ON a.id = ap.activity_id
         LEFT JOIN work_hours w ON w.id = ap.work_hour_id
        WHERE ap.user_id = ? ORDER BY ap.id DESC LIMIT 100`,
      [ctx.user.id],
    );
    return rows.map((r) => ({
      id: r.id,
      appealNo: r.appeal_no,
      title: r.title,
      startTime: r.start_time,
      reason: r.reason,
      attachment: r.attachment,
      status: r.status,
      handleComment: r.handle_comment,
      adjustHours: r.adjust_hours === null ? null : Number(r.adjust_hours),
      currentHours: Number(r.current_hours || 0),
      rawMinutes: r.raw_minutes,
      createdAt: r.created_at,
      handledAt: r.handled_at,
      deadline: r.deadline,
      overdue: !r.handled_at && r.deadline && new Date(String(r.deadline).replace(' ', 'T')) < new Date(),
    }));
  });

  // 管理员：申诉处理台（S24）
  router.get('/api/admin/appeals', async (ctx) => {
    const status = ctx.query.get('status') || 'open';
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const where = [];
    const params = [];
    if (status === 'open') where.push("ap.status IN ('submitted','processing')");
    else if (status !== 'all') { where.push('ap.status = ?'); params.push(status); }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM appeals ap ${whereSql}`, params);
    const rows = await query(
      `SELECT ap.*, u.name, u.student_no, u.college, a.title, a.start_time, a.end_time,
              w.hours AS current_hours, w.raw_minutes, w.planned_minutes, w.status AS wh_status
         FROM appeals ap
         JOIN users u ON u.id = ap.user_id
         LEFT JOIN activities a ON a.id = ap.activity_id
         LEFT JOIN work_hours w ON w.id = ap.work_hour_id
         ${whereSql}
        ORDER BY FIELD(ap.status,'submitted','processing','approved','rejected'), ap.created_at ASC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return {
      total: totalRow ? Number(totalRow.n) : 0,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        appealNo: r.appeal_no,
        name: r.name,
        studentNo: r.student_no,
        college: r.college,
        title: r.title,
        startTime: r.start_time,
        reason: r.reason,
        attachment: r.attachment,
        status: r.status,
        comment: r.handle_comment,
        adjustHours: r.adjust_hours === null ? null : Number(r.adjust_hours),
        currentHours: Number(r.current_hours || 0),
        rawMinutes: r.raw_minutes,
        plannedMinutes: r.planned_minutes,
        createdAt: r.created_at,
        handledAt: r.handled_at,
        deadline: r.deadline,
        overdue: !r.handled_at && r.deadline
          && new Date(String(r.deadline).replace(' ', 'T')) < new Date(),
      })),
    };
  }, { roles: ['admin'] });

  // 受理（提交 -> 处理中）
  router.post('/api/admin/appeals/:id/accept', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await queryOne('SELECT * FROM appeals WHERE id = ?', [id]);
    assert(row, 404, '申诉不存在');
    assert(row.status === 'submitted', 400, '该申诉已被受理');
    await query("UPDATE appeals SET status='processing', handler_id=? WHERE id = ?", [ctx.user.id, id]);
    await logAction(ctx, 'appeal.accept', 'appeal', id);
    await notify(row.user_id, '申诉已受理',
      `申诉单 ${row.appeal_no} 已被校团委受理，正在核实中。`, 'appeal');
    return { ok: true };
  }, { roles: ['admin'] });

  // 办结：通过并回写工时 / 驳回（S24）
  router.post('/api/admin/appeals/:id/handle', async (ctx) => {
    const id = Number(ctx.params.id);
    const { approve, comment, adjustHours } = ctx.body || {};
    assert(approve === true || approve === false, 400, '请选择处理结果');
    const row = await queryOne('SELECT * FROM appeals WHERE id = ?', [id]);
    assert(row, 404, '申诉不存在');
    assert(['submitted', 'processing'].includes(row.status), 409, '该申诉已办结');
    if (approve === false) assert(String(comment || '').trim().length >= 2, 400, '驳回时请填写理由');

    let finalHours = null;
    if (approve) {
      const workHour = row.work_hour_id
        ? await queryOne('SELECT * FROM work_hours WHERE id = ?', [row.work_hour_id])
        : null;
      if (workHour) {
        const target = adjustHours === undefined || adjustHours === null || adjustHours === ''
          ? Number(workHour.hours)
          : Number(adjustHours);
        assert(Number.isFinite(target) && target >= 0 && target <= 99, 400, '调整后的工时需为 0—99 之间的数字');
        await query(
          `UPDATE work_hours SET hours = ?, status = 'adjusted', granted_at = NOW(), remark = ?
            WHERE id = ?`,
          [Math.round(target * 10) / 10,
            `申诉 ${row.appeal_no} 复核调整：${Number(workHour.hours)}h → ${Math.round(target * 10) / 10}h`,
            workHour.id],
        );
        finalHours = Math.round(target * 10) / 10;
      }
    }

    await query(
      `UPDATE appeals SET status = ?, handler_id = ?, handle_comment = ?, adjust_hours = ?, handled_at = NOW()
        WHERE id = ?`,
      [approve ? 'approved' : 'rejected', ctx.user.id, comment || (approve ? '申诉成立，已回写工时' : ''),
        finalHours, id],
    );
    await logAction(ctx, approve ? 'appeal.approve' : 'appeal.reject', 'appeal', id,
      { status: row.status }, { status: approve ? 'approved' : 'rejected', finalHours, comment });
    await notify(row.user_id,
      approve ? '申诉处理完成：工时已更正' : '申诉处理完成：未予调整',
      approve
        ? `申诉单 ${row.appeal_no} 已办结，核定工时更新为 ${finalHours === null ? '原值' : `${finalHours} 小时`}。`
        : `申诉单 ${row.appeal_no} 已办结，结论：${comment}。`,
      'appeal');
    return { ok: true, finalHours };
  }, { roles: ['admin'] });
};

/** 申诉超时提醒：超过 3 个工作日未办结的申诉提醒管理员（定时任务调用） */
async function remindOverdueAppeals() {
  const rows = await query(
    `SELECT ap.id, ap.appeal_no, u.name FROM appeals ap JOIN users u ON u.id = ap.user_id
      WHERE ap.status IN ('submitted','processing') AND ap.deadline < NOW()`,
  );
  if (!rows.length) return 0;
  const admins = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
  for (const a of admins) {
    const today = await queryOne(
      `SELECT id FROM notifications WHERE user_id = ? AND type = 'appeal_overdue' AND DATE(created_at) = CURDATE() LIMIT 1`,
      [a.id],
    );
    if (today) continue;
    await notify(a.id, `有 ${rows.length} 条申诉已超时未办结`,
      `申诉单 ${rows.slice(0, 5).map((r) => `${r.appeal_no}(${r.name})`).join('、')} 已超过 3 个工作日时限，请尽快处理。`,
      'appeal_overdue');
  }
  return rows.length;
}

module.exports.remindOverdueAppeals = remindOverdueAppeals;