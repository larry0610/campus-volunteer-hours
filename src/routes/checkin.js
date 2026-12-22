'use strict';

const { query, queryOne } = require('../db');
const { HttpError, assert, toSqlTime, parseTime, minutesBetween } = require('../utils');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');
const { verifySlice, currentSlice } = require('../services/activities');
const { recalcOne } = require('../services/hours');

const CODE_MAX_FAIL = 3;
const CODE_LOCK_SECONDS = 60;
const SCAN_DEDUPE_SECONDS = 10;

function deviceOf(ctx) {
  return (ctx.deviceId || ctx.body.deviceId || ctx.req.headers['x-device-id']
    || `${ctx.ip}|${(ctx.req.headers['user-agent'] || '').slice(0, 60)}`).slice(0, 120);
}

/** 校验二维码签名；过期返回 410 以便前端自动刷新 */
function assertQrValid(activity, slice, sig) {
  if (!slice || !sig) {
    throw new HttpError(400, '请扫描活动现场二维码进入签到页');
  }
  if (!verifySlice(activity, slice, sig)) {
    throw new HttpError(410, '二维码已失效（每 60 秒轮换），请扫描屏幕上最新的二维码');
  }
}

async function recordScan(activityId, userId, device, action, ok, message) {
  await query(
    'INSERT INTO scan_logs (activity_id, user_id, device, action, ok, message) VALUES (?, ?, ?, ?, ?, ?)',
    [activityId, userId, device, action, ok ? 1 : 0, String(message || '').slice(0, 250)],
  );
}

/** 同设备 10 秒内重复扫码只记一次（S14 T3） */
async function isDuplicateScan(activityId, userId, device, action) {
  const row = await queryOne(
    `SELECT id FROM scan_logs
      WHERE activity_id = ? AND user_id = ? AND device = ? AND action = ? AND ok = 1
        AND created_at > DATE_SUB(NOW(), INTERVAL ${SCAN_DEDUPE_SECONDS} SECOND)
      ORDER BY id DESC LIMIT 1`,
    [activityId, userId, device, action],
  );
  return !!row;
}

async function checkPasswordAttempt(activity, userId, password) {
  const attempt = await queryOne(
    'SELECT * FROM checkin_attempts WHERE activity_id = ? AND user_id = ?', [activity.id, userId],
  );
  if (attempt && attempt.locked_until) {
    const until = parseTime(attempt.locked_until);
    if (until && until > new Date()) {
      const remain = Math.ceil((until - new Date()) / 1000);
      throw new HttpError(429, `口令错误次数过多，已锁定 ${remain} 秒`, { lockSeconds: remain });
    }
  }

  if (String(password || '') === String(activity.checkin_password)) {
    if (attempt) {
      await query('UPDATE checkin_attempts SET fail_count = 0, locked_until = NULL WHERE id = ?',
        [attempt.id]);
    }
    return true;
  }

  const failCount = (attempt ? Number(attempt.fail_count) : 0) + 1;
  if (failCount >= CODE_MAX_FAIL) {
    const until = toSqlTime(new Date(Date.now() + CODE_LOCK_SECONDS * 1000));
    if (attempt) {
      await query('UPDATE checkin_attempts SET fail_count = 0, locked_until = ? WHERE id = ?',
        [until, attempt.id]);
    } else {
      await query(
        'INSERT INTO checkin_attempts (activity_id, user_id, fail_count, locked_until) VALUES (?, ?, 0, ?)',
        [activity.id, userId, until],
      );
    }
    throw new HttpError(429, `口令错误 ${CODE_MAX_FAIL} 次，已锁定 ${CODE_LOCK_SECONDS} 秒`, {
      lockSeconds: CODE_LOCK_SECONDS,
    });
  }
  if (attempt) {
    await query('UPDATE checkin_attempts SET fail_count = ? WHERE id = ?', [failCount, attempt.id]);
  } else {
    await query('INSERT INTO checkin_attempts (activity_id, user_id, fail_count) VALUES (?, ?, ?)',
      [activity.id, userId, failCount]);
  }
  throw new HttpError(400, `活动口令不正确，还可尝试 ${CODE_MAX_FAIL - failCount} 次`);
}

module.exports = function registerCheckinRoutes(router) {
  // 签到页上下文（校验二维码 + 返回活动信息）
  router.get('/api/checkin/context', async (ctx) => {
    const activityId = Number(ctx.query.get('activityId'));
    const slice = ctx.query.get('slice');
    const sig = ctx.query.get('sig');
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [activityId]);
    assert(activity, 404, '活动不存在');
    assertQrValid(activity, slice, sig);

    const now = new Date();
    const open = parseTime(activity.checkin_open);
    const close = parseTime(activity.checkin_close);
    const inWindow = open && close && now >= open && now <= close;

    const enrollment = await queryOne(
      'SELECT status FROM enrollments WHERE activity_id = ? AND user_id = ?', [activityId, ctx.user.id],
    );
    const checkin = await queryOne(
      'SELECT checkin_at, checkout_at FROM checkins WHERE activity_id = ? AND user_id = ?',
      [activityId, ctx.user.id],
    );

    let phase = 'ready';
    if (!enrollment || !['approved', 'pending'].includes(enrollment.status)) phase = 'not_enrolled';
    else if (!inWindow) phase = now < open ? 'not_started' : 'closed';
    else if (checkin && checkin.checkout_at) phase = 'done';
    else if (checkin && checkin.checkin_at) phase = 'checkout';

    return {
      activity: {
        id: activity.id,
        title: activity.title,
        location: activity.location,
        startTime: activity.start_time,
        endTime: activity.end_time,
        organizationName: activity.organization_name,
        college: activity.college,
        checkinOpen: activity.checkin_open,
        checkinClose: activity.checkin_close,
      },
      window: {
        open: inWindow,
        opensAt: activity.checkin_open,
        closesAt: activity.checkin_close,
        remainingSeconds: inWindow ? Math.max(0, Math.round((close - now) / 1000)) : 0,
      },
      enrollmentStatus: enrollment ? enrollment.status : null,
      checkin: checkin ? { checkinAt: checkin.checkin_at, checkoutAt: checkin.checkout_at } : null,
      phase,
    };
  });

  // 扫码签到 / 签退（S14 / S15）
  router.post('/api/checkin/scan', async (ctx) => {
    assert(ctx.user.role !== 'admin', 403, '管理员账号不参与签到');
    const body = ctx.body || {};
    const activityId = Number(body.activityId);
    const slice = body.slice;
    const sig = body.sig;
    const password = String(body.password || '');
    const device = deviceOf(ctx);

    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [activityId]);
    assert(activity, 404, '活动不存在');
    assert(['approved', 'finished'].includes(activity.status), 409, '活动不在进行中');
    assertQrValid(activity, slice, sig);

    const now = new Date();
    const open = parseTime(activity.checkin_open);
    const close = parseTime(activity.checkin_close);
    if (!(open && close && now >= open && now <= close)) {
      await recordScan(activityId, ctx.user.id, device, 'checkin', false, '不在签到时间内');
      throw new HttpError(409, `不在签到时间内（${activity.checkin_open} 至 ${activity.checkin_close}）`);
    }

    const enrollment = await queryOne(
      'SELECT * FROM enrollments WHERE activity_id = ? AND user_id = ?', [activityId, ctx.user.id],
    );
    if (!enrollment) {
      await recordScan(activityId, ctx.user.id, device, 'checkin', false, '未报名');
      throw new HttpError(403, '你还没有报名该活动');
    }
    if (enrollment.status === 'pending') {
      await recordScan(activityId, ctx.user.id, device, 'checkin', false, '报名待确认');
      throw new HttpError(403, '报名尚未被组织者确认，请联系现场负责人');
    }
    if (enrollment.status !== 'approved') {
      await recordScan(activityId, ctx.user.id, device, 'checkin', false, '报名无效');
      throw new HttpError(403, '当前报名状态无法签到');
    }

    const checkin = await queryOne(
      'SELECT * FROM checkins WHERE activity_id = ? AND user_id = ?', [activityId, ctx.user.id],
    );

    if (checkin && checkin.checkout_at) {
      throw new HttpError(409, '你已完成本场活动的签到与签退');
    }

    const action = checkin ? 'checkout' : 'checkin';

    // 刚签到 10 秒内的再次扫码视为重复提交（例如双击、网络重发），
    // 否则第二次扫码会被误判为「签退」，导致学生当场被签退。
    if (action === 'checkout') {
      const elapsedSeconds = (Date.now() - parseTime(checkin.checkin_at)) / 1000;
      if (elapsedSeconds < SCAN_DEDUPE_SECONDS) {
        await recordScan(activityId, ctx.user.id, device, 'checkin', false, '重复扫码（间隔过短）');
        return {
          ok: true,
          duplicated: true,
          action: 'checkin',
          message: '已记录，请勿重复扫码（同一设备 10 秒内只记一次）',
          checkinAt: checkin.checkin_at,
          checkoutAt: null,
        };
      }
    }

    if (await isDuplicateScan(activityId, ctx.user.id, device, action)) {
      return {
        ok: true,
        duplicated: true,
        action,
        message: '已记录，请勿重复扫码（同一设备 10 秒内只记一次）',
        checkinAt: checkin ? checkin.checkin_at : toSqlTime(),
        checkoutAt: checkin ? checkin.checkout_at : null,
      };
    }

    await checkPasswordAttempt(activity, ctx.user.id, password);

    if (action === 'checkin') {
      await query(
        `INSERT INTO checkins (activity_id, user_id, enroll_id, checkin_at, checkin_device, checkin_ip, source)
         VALUES (?, ?, ?, ?, ?, ?, 'qrcode')`,
        [activityId, ctx.user.id, enrollment.id, toSqlTime(), device, ctx.ip],
      );
      await recordScan(activityId, ctx.user.id, device, 'checkin', true, '签到成功');
      await logAction(ctx, 'checkin.checkin', 'activity', activityId, null,
        { at: toSqlTime(), device });
      return {
        ok: true,
        action: 'checkin',
        message: '签到成功',
        checkinAt: toSqlTime(),
        serviceStart: activity.start_time,
        serviceEnd: activity.end_time,
      };
    }

    const checkoutAt = toSqlTime();
    await query('UPDATE checkins SET checkout_at = ?, checkout_device = ?, checkout_ip = ? WHERE id = ?',
      [checkoutAt, device, ctx.ip, checkin.id]);
    await recordScan(activityId, ctx.user.id, device, 'checkout', true, '签退成功');

    const evaluation = await recalcOne(ctx.user.id, activityId);
    await logAction(ctx, 'checkin.checkout', 'activity', activityId, null,
      { at: checkoutAt, rawMinutes: evaluation ? evaluation.raw_minutes : 0 });

    return {
      ok: true,
      action: 'checkout',
      message: '签退成功',
      checkinAt: checkin.checkin_at,
      checkoutAt,
      servedMinutes: evaluation ? evaluation.raw_minutes : minutesBetween(checkin.checkin_at, checkoutAt),
      hours: evaluation ? evaluation.hours : 0,
      hoursGranted: evaluation ? evaluation.status === 'granted' : false,
      remark: evaluation ? evaluation.remark : null,
    };
  });

  // 现场看板：组织者手动补登签到（S17 现场管理）
  router.post('/api/activities/:id/manual-checkin', async (ctx) => {
    const activityId = Number(ctx.params.id);
    const { userId, action = 'checkin', reason } = ctx.body || {};
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [activityId]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权操作');
    assert(String(reason || '').trim().length >= 2, 400, '手工补登必须填写理由');

    const enrollment = await queryOne(
      "SELECT * FROM enrollments WHERE activity_id = ? AND user_id = ? AND status = 'approved'",
      [activityId, Number(userId)],
    );
    assert(enrollment, 404, '该学生不在已确认名单中');

    const checkin = await queryOne(
      'SELECT * FROM checkins WHERE activity_id = ? AND user_id = ?', [activityId, Number(userId)],
    );
    const now = toSqlTime();

    if (action === 'checkin') {
      if (checkin) throw new HttpError(409, '该学生已签到');
      await query(
        `INSERT INTO checkins (activity_id, user_id, enroll_id, checkin_at, checkin_device, source)
         VALUES (?, ?, ?, ?, 'organizer-manual', 'supplement')`,
        [activityId, Number(userId), enrollment.id, now],
      );
    } else {
      assert(checkin && !checkin.checkout_at, 409, '该学生尚未签到或已签退');
      await query("UPDATE checkins SET checkout_at = ?, checkout_device = 'organizer-manual', source = 'supplement' WHERE id = ?",
        [now, checkin.id]);
    }
    await recalcOne(Number(userId), activityId);
    await logAction(ctx, `checkin.manual_${action}`, 'activity', activityId, null,
      { userId, reason, at: now });
    await notify(Number(userId), '现场签到记录已补登',
      `组织者为你在《${activity.title}》补登了${action === 'checkin' ? '签到' : '签退'}，理由：${reason}`, 'checkin');
    return { ok: true };
  });

  // 补签申请（S16）
  router.post('/api/supplements', async (ctx) => {
    const { activityId, type, reason, requestedAt } = ctx.body || {};
    const id = Number(activityId);
    assert(['checkin', 'checkout'].includes(type), 400, '补签类型不正确');
    assert(String(reason || '').trim().length >= 4, 400, '请填写补签说明（不少于 4 个字）');

    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    const enrollment = await queryOne(
      "SELECT * FROM enrollments WHERE activity_id = ? AND user_id = ? AND status = 'approved'",
      [id, ctx.user.id],
    );
    assert(enrollment, 403, '只有已确认报名的学生可以申请补签');

    const pending = await queryOne(
      "SELECT id FROM supplements WHERE activity_id = ? AND user_id = ? AND status = 'pending'",
      [id, ctx.user.id],
    );
    assert(!pending, 409, '已有待处理的补签申请，请等待组织者确认');

    const requested = parseTime(requestedAt) || new Date();
    await query(
      `INSERT INTO supplements (activity_id, user_id, type, reason, requested_at)
       VALUES (?, ?, ?, ?, ?)`,
      [id, ctx.user.id, type, String(reason).slice(0, 500), toSqlTime(requested)],
    );
    await logAction(ctx, 'supplement.apply', 'activity', id, null, { type });
    await notify(activity.organizer_id, '收到补签申请',
      `${ctx.user.name} 申请为《${activity.title}》补${type === 'checkin' ? '签到' : '签退'}，请及时确认。`,
      'supplement');
    return { ok: true };
  });

  router.get('/api/supplements/mine', async (ctx) => {
    const rows = await query(
      `SELECT s.*, a.title FROM supplements s JOIN activities a ON a.id = s.activity_id
        WHERE s.user_id = ? ORDER BY s.id DESC LIMIT 50`,
      [ctx.user.id],
    );
    return rows;
  });

  // 组织者待处理补签列表
  router.get('/api/organizer/supplements', async (ctx) => {
    const status = ctx.query.get('status') || 'pending';
    const rows = await query(
      `SELECT s.*, a.title, u.name, u.student_no, u.college
         FROM supplements s
         JOIN activities a ON a.id = s.activity_id
         JOIN users u ON u.id = s.user_id
        WHERE a.organizer_id = ? AND s.status = ?
        ORDER BY s.created_at ASC`,
      [ctx.user.id, status],
    );
    return rows;
  });

  // 补签审核（S16 T2）：通过后写入签到记录并重算工时
  router.post('/api/supplements/:id/review', async (ctx) => {
    const id = Number(ctx.params.id);
    const { approve, comment } = ctx.body || {};
    assert(approve === true || approve === false, 400, '请选择通过或驳回');

    const row = await queryOne(
      `SELECT s.*, a.title, a.organizer_id, a.checkin_open, a.checkin_close, a.start_time, a.end_time
         FROM supplements s JOIN activities a ON a.id = s.activity_id WHERE s.id = ?`,
      [id],
    );
    assert(row, 404, '补签申请不存在');
    assert(row.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权处理该申请');
    assert(row.status === 'pending', 400, '该申请已处理');

    await query(
      `UPDATE supplements SET status = ?, reviewed_by = ?, reviewed_at = NOW(), review_comment = ? WHERE id = ?`,
      [approve ? 'approved' : 'rejected', ctx.user.id, comment || null, id],
    );

    if (approve) {
      const checkin = await queryOne(
        'SELECT * FROM checkins WHERE activity_id = ? AND user_id = ?', [row.activity_id, row.user_id],
      );
      if (row.type === 'checkin') {
        if (checkin) {
          await query('UPDATE checkins SET checkin_at = ?, source = ? WHERE id = ?',
            [row.requested_at, 'supplement', checkin.id]);
        } else {
          const enroll = await queryOne(
            'SELECT id FROM enrollments WHERE activity_id = ? AND user_id = ?',
            [row.activity_id, row.user_id],
          );
          await query(
            `INSERT INTO checkins (activity_id, user_id, enroll_id, checkin_at, checkin_device, source)
             VALUES (?, ?, ?, ?, 'supplement', 'supplement')`,
            [row.activity_id, row.user_id, enroll ? enroll.id : null, row.requested_at],
          );
        }
      } else {
        assert(checkin, 409, '补签退前必须先有签到记录');
        await query('UPDATE checkins SET checkout_at = ?, checkout_device = ?, source = ? WHERE id = ?',
          [row.requested_at, 'supplement', 'supplement', checkin.id]);
      }
      await recalcOne(row.user_id, row.activity_id);
    }

    await logAction(ctx, approve ? 'supplement.approve' : 'supplement.reject', 'supplement', id,
      { status: 'pending' }, { status: approve ? 'approved' : 'rejected' });
    await notify(row.user_id,
      approve ? '补签已通过' : '补签未通过',
      approve ? `《${row.title}》的补签申请已通过，工时已重新核算。`
        : `《${row.title}》的补签申请未通过：${comment || '不符合补签条件'}。`,
      'supplement');
    return { ok: true };
  });
};
