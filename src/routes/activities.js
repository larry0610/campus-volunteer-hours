'use strict';

const config = require('../../config');
const { query, queryOne, transaction } = require('../db');
const { HttpError, assert, parsePaging, parseTime, toSqlTime } = require('../utils');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');
const {
  deriveActivityState, randomCheckinPassword, currentSlice, signSlice, buildCheckinUrl,
} = require('../services/activities');
const { maskPhone } = require('../utils');

const ACTIVITY_TYPES = ['图书馆服务', '支教助学', '社区服务', '赛会服务', '环保宣传', '敬老助残', '其他'];

function validateActivityInput(body, isUpdate = false) {
  const errors = [];
  const title = String(body.title || '').trim();
  if (!title) errors.push('活动名称不能为空');
  if (title.length > 100) errors.push('活动名称不能超过 100 个字符');
  if (!String(body.location || '').trim()) errors.push('服务地点不能为空');

  const start = parseTime(body.startTime);
  const end = parseTime(body.endTime);
  const enrollStart = parseTime(body.enrollStart);
  const enrollEnd = parseTime(body.enrollEnd);
  const checkinOpen = parseTime(body.checkinOpen);
  const checkinClose = parseTime(body.checkinClose);

  if (!start || !end) errors.push('服务开始与结束时间不能为空');
  if (start && end && start >= end) errors.push('服务结束时间必须晚于开始时间');
  if (!enrollStart || !enrollEnd) errors.push('报名起止时间不能为空');
  if (enrollStart && enrollEnd && enrollStart >= enrollEnd) errors.push('报名截止时间必须晚于报名开始时间');
  if (enrollEnd && start && enrollEnd > start) errors.push('报名截止时间不能晚于服务开始时间');
  if (!checkinOpen || !checkinClose) errors.push('签到时间窗不能为空');
  if (checkinOpen && checkinClose && checkinOpen >= checkinClose) errors.push('签到截止时间必须晚于签到开放时间');
  if (checkinOpen && start && checkinOpen > start) errors.push('签到开放时间不能晚于服务开始时间');
  if (checkinClose && end && checkinClose < end) errors.push('签到截止时间不能早于服务结束时间');

  const recruitCount = Number(body.recruitCount);
  if (!Number.isInteger(recruitCount) || recruitCount < 1 || recruitCount > 2000) {
    errors.push('招募人数需为 1—2000 的整数');
  }
  const unitHours = Number(body.unitHours);
  if (!(unitHours > 0) || unitHours > 10) errors.push('单位工时折算系数需在 0—10 之间');

  const type = body.type && ACTIVITY_TYPES.includes(body.type) ? body.type : '其他';

  return {
    errors,
    data: {
      title,
      type,
      description: String(body.description || '').slice(0, 5000),
      location: String(body.location || '').trim(),
      startTime: toSqlTime(start),
      endTime: toSqlTime(end),
      enrollStart: toSqlTime(enrollStart),
      enrollEnd: toSqlTime(enrollEnd),
      checkinOpen: toSqlTime(checkinOpen),
      checkinClose: toSqlTime(checkinClose),
      recruitCount,
      unitHours,
      college: body.college || null,
      organizationName: body.organizationName || null,
    },
  };
}

function decorateActivity(row, now = new Date()) {
  const state = deriveActivityState(row, now);
  const plannedMinutes = Math.max(0, Math.round(
    (parseTime(row.end_time) - parseTime(row.start_time)) / 60000,
  ));
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    description: row.description,
    organizerId: row.organizer_id,
    organizerName: row.organizer_name,
    organizationName: row.organization_name,
    college: row.college,
    location: row.location,
    startTime: row.start_time,
    endTime: row.end_time,
    recruitCount: row.recruit_count,
    unitHours: Number(row.unit_hours),
    enrollStart: row.enroll_start,
    enrollEnd: row.enroll_end,
    checkinOpen: row.checkin_open,
    checkinClose: row.checkin_close,
    checkinPassword: undefined,
    status: row.status,
    reviewComment: row.review_comment,
    createdAt: row.created_at,
    enrolledCount: Number(row.enrolled_count || 0),
    approvedCount: Number(row.approved_count || 0),
    remaining: Math.max(0, Number(row.recruit_count) - Number(row.approved_count || 0)),
    checkedInCount: Number(row.checked_in_count || 0),
    plannedMinutes,
    plannedHours: Math.round((plannedMinutes / 60) * 10) / 10,
    state,
    canEnroll: row.status === 'approved' && state.enrollOpen
      && Number(row.approved_count || 0) < Number(row.recruit_count),
  };
}

const LIST_SELECT = `
  SELECT a.*, u.name AS organizer_name,
         (SELECT COUNT(*) FROM enrollments e WHERE e.activity_id = a.id AND e.status IN ('pending','approved')) AS enrolled_count,
         (SELECT COUNT(*) FROM enrollments e WHERE e.activity_id = a.id AND e.status = 'approved') AS approved_count,
         (SELECT COUNT(*) FROM checkins c WHERE c.activity_id = a.id) AS checked_in_count
    FROM activities a
    JOIN users u ON u.id = a.organizer_id
`;

module.exports = function registerActivityRoutes(router) {
  // 基础字典
  router.get('/api/meta', async () => {
    const colleges = await query('SELECT name FROM colleges ORDER BY id');
    const semesters = await query('SELECT * FROM semesters ORDER BY start_date DESC');
    return {
      colleges: colleges.map((c) => c.name),
      activityTypes: ACTIVITY_TYPES,
      semesters,
    };
  }, { auth: 'optional' });

  // 活动列表（S09 多条件筛选 + 关键词）
  router.get('/api/activities', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const where = [];
    const params = [];

    const scope = ctx.query.get('scope') || 'public';
    if (scope === 'mine') {
      assert(ctx.user, 401, '请先登录');
      where.push('a.organizer_id = ?');
      params.push(ctx.user.id);
      const status = ctx.query.get('status');
      if (status) { where.push('a.status = ?'); params.push(status); }
    } else {
      if (ctx.user && ctx.user.role === 'admin' && ctx.query.get('all') === '1') {
        const status = ctx.query.get('status');
        if (status) { where.push('a.status = ?'); params.push(status); }
      } else {
        where.push("a.status IN ('approved','finished')");
      }
    }

    const college = ctx.query.get('college');
    if (college) { where.push('a.college = ?'); params.push(college); }
    const type = ctx.query.get('type');
    if (type) { where.push('a.type = ?'); params.push(type); }
    const dateFrom = ctx.query.get('dateFrom');
    if (dateFrom) { where.push('a.start_time >= ?'); params.push(`${dateFrom} 00:00:00`); }
    const dateTo = ctx.query.get('dateTo');
    if (dateTo) { where.push('a.start_time <= ?'); params.push(`${dateTo} 23:59:59`); }
    const keyword = ctx.query.get('keyword');
    if (keyword) {
      where.push('(a.title LIKE ? OR a.description LIKE ? OR a.location LIKE ?)');
      const like = `%${keyword}%`;
      params.push(like, like, like);
    }
    const sort = ctx.query.get('sort');
    const orderBy = sort === 'latest' ? 'a.created_at DESC'
      : sort === 'deadline' ? 'a.enroll_end ASC' : 'a.start_time ASC';

    // 只保留尚未结束的活动（首页推荐、报名广场使用）
    if (ctx.query.get('active') === '1') where.push('a.end_time >= NOW()');

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const totalRow = await queryOne(
      `SELECT COUNT(*) AS total FROM activities a ${whereSql}`, params,
    );
    const rows = await query(
      `${LIST_SELECT} ${whereSql} ORDER BY ${orderBy} LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );

    // 当前用户在各活动中的报名状态
    let myMap = {};
    if (ctx.user && rows.length) {
      const ids = rows.map((r) => r.id);
      const mine = await query(
        `SELECT activity_id, status FROM enrollments WHERE user_id = ? AND activity_id IN (${ids.map(() => '?').join(',')})`,
        [ctx.user.id, ...ids],
      );
      myMap = mine.reduce((acc, cur) => { acc[cur.activity_id] = cur.status; return acc; }, {});
    }

    return {
      page,
      pageSize,
      total: totalRow ? Number(totalRow.total) : 0,
      items: rows.map((r) => ({ ...decorateActivity(r), myEnrollmentStatus: myMap[r.id] || null })),
    };
  }, { auth: 'optional' });

  // 活动详情（S10）
  router.get('/api/activities/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    assert(Number.isInteger(id), 400, '活动编号不合法');
    const row = await queryOne(`${LIST_SELECT} WHERE a.id = ?`, [id]);
    assert(row, 404, '活动不存在');

    const isOwner = ctx.user && ctx.user.id === row.organizer_id;
    const isAdmin = ctx.user && ctx.user.role === 'admin';
    assert(
      row.status !== 'draft' || isOwner || isAdmin,
      404,
      '活动不存在或尚未发布',
    );

    const data = decorateActivity(row);
    if (isOwner || isAdmin) {
      data.checkinPassword = row.checkin_password;
      data.shareUrl = `/checkin?activityId=${row.id}`;
    }

    if (ctx.user) {
      data.myEnrollment = await queryOne(
        'SELECT id, status, applied_at, reject_reason FROM enrollments WHERE activity_id = ? AND user_id = ?',
        [id, ctx.user.id],
      );
      data.myCheckin = await queryOne(
        'SELECT checkin_at, checkout_at, source FROM checkins WHERE activity_id = ? AND user_id = ?',
        [id, ctx.user.id],
      );
      data.myWorkHour = await queryOne(
        'SELECT id, hours, status, raw_minutes, remark FROM work_hours WHERE activity_id = ? AND user_id = ?',
        [id, ctx.user.id],
      );
    }

    // 二维码（组织者/管理员可见，60 秒轮换）
    if (isOwner || isAdmin) {
      const slice = currentSlice();
      const sig = signSlice(row, slice);
      const base = config.publicBaseUrl || ctx.origin;
      data.qr = {
        slice,
        sig,
        url: buildCheckinUrl(base, row, slice, sig),
        expiresInSeconds: 60 - (Math.floor(Date.now() / 1000) % 60),
      };
    }
    return data;
  }, { auth: 'optional' });

  // 创建活动（S06）
  router.post('/api/activities', async (ctx) => {
    assert(ctx.user.role === 'organizer', 403, '仅通过审核的活动组织者可以发布活动');
    const { errors, data } = validateActivityInput(ctx.body || {});
    if (errors.length) throw new HttpError(400, errors[0], { errors });

    const submit = ctx.body.submit !== false;
    const status = submit ? 'pending' : 'draft';

    const result = await query(
      `INSERT INTO activities (title, type, description, organizer_id, organization_name, college, location,
              start_time, end_time, recruit_count, unit_hours, enroll_start, enroll_end, checkin_open, checkin_close,
              checkin_password, checkin_secret, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [data.title, data.type, data.description, ctx.user.id,
        data.organizationName || `${ctx.user.name}的活动`, data.college,
        data.location, data.startTime, data.endTime, data.recruitCount, data.unitHours,
        data.enrollStart, data.enrollEnd, data.checkinOpen, data.checkinClose,
        randomCheckinPassword(), require('crypto').randomBytes(16).toString('hex'), status],
    );
    const activityId = result.insertId;
    await logAction(ctx, 'activity.create', 'activity', activityId, null, { title: data.title, status });

    if (submit) {
      const admins = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
      for (const a of admins) {
        await notify(a.id, '有新的志愿活动待审核',
          `${ctx.user.name} 提交了《${data.title}》，请前往活动审核处理。`, 'activity_review');
      }
    }
    return { id: activityId, status };
  });

  // 编辑活动（仅草稿 / 被驳回可改，审核中的活动锁定）
  router.put('/api/activities/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(row, 404, '活动不存在');
    assert(row.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '只能编辑自己发布的活动');
    assert(['draft', 'rejected'].includes(row.status), 400, '仅草稿或被驳回的活动可以修改');

    const { errors, data } = validateActivityInput(ctx.body || {});
    if (errors.length) throw new HttpError(400, errors[0], { errors });
    const status = ctx.body.submit !== false ? 'pending' : 'draft';

    await query(
      `UPDATE activities SET title=?, type=?, description=?, organization_name=?, college=?, location=?,
              start_time=?, end_time=?, recruit_count=?, unit_hours=?, enroll_start=?, enroll_end=?,
              checkin_open=?, checkin_close=?, status=?, review_comment=NULL, updated_at=NOW()
        WHERE id = ?`,
      [data.title, data.type, data.description, data.organizationName, data.college, data.location,
        data.startTime, data.endTime, data.recruitCount, data.unitHours, data.enrollStart,
        data.enrollEnd, data.checkinOpen, data.checkinClose, status, id],
    );
    await logAction(ctx, 'activity.update', 'activity', id, { status: row.status }, { status });
    return { id, status };
  });

  // 活动审核（S08）
  router.post('/api/activities/:id/review', async (ctx) => {
    const id = Number(ctx.params.id);
    const { approve, comment } = ctx.body || {};
    const row = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(row, 404, '活动不存在');
    assert(row.status === 'pending', 400, '该活动不在待审核状态');
    assert(approve === true || approve === false, 400, '请选择通过或驳回');
    if (approve === false) assert(String(comment || '').trim().length >= 4, 400, '驳回时必须填写原因');

    await query(
      `UPDATE activities SET status = ?, review_comment = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?`,
      [approve ? 'approved' : 'rejected', comment || '审核通过', ctx.user.id, id],
    );
    await logAction(ctx, approve ? 'activity.approve' : 'activity.reject', 'activity', id,
      { status: 'pending' }, { status: approve ? 'approved' : 'rejected', comment });
    await notify(row.organizer_id,
      approve ? '活动审核通过' : '活动审核未通过',
      approve ? `《${row.title}》已通过审核，现已在学生端上架。`
        : `《${row.title}》被驳回：${comment}。请修改后重新提交。`,
      'activity_review');
    return { id, status: approve ? 'approved' : 'rejected' };
  }, { roles: ['admin'] });

  // 草稿 / 被驳回的活动直接提交审核（无需重填表单）
  router.post('/api/activities/:id/submit', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(row, 404, '活动不存在');
    assert(row.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '只能提交自己发布的活动');
    assert(['draft', 'rejected'].includes(row.status), 409, '仅草稿或被驳回的活动可以提交审核');

    // 用已保存的数据重新做一次完整性校验，避免草稿缺字段直接送审
    const { errors } = validateActivityInput({
      title: row.title,
      type: row.type,
      description: row.description,
      location: row.location,
      startTime: row.start_time,
      endTime: row.end_time,
      enrollStart: row.enroll_start,
      enrollEnd: row.enroll_end,
      checkinOpen: row.checkin_open,
      checkinClose: row.checkin_close,
      recruitCount: row.recruit_count,
      unitHours: Number(row.unit_hours),
      college: row.college,
      organizationName: row.organization_name,
    });
    if (errors.length) {
      // 数据不完整时引导用户去编辑页补全
      throw new HttpError(400, `活动信息不完整，请编辑后提交：${errors[0]}`, { errors, needEdit: true });
    }

    await query(
      "UPDATE activities SET status='pending', review_comment=NULL, updated_at=NOW() WHERE id = ?",
      [id],
    );
    await logAction(ctx, 'activity.submit', 'activity', id, { status: row.status }, { status: 'pending' });
    const admins = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
    for (const a of admins) {
      await notify(a.id, '有新的志愿活动待审核',
        `${ctx.user.name} 提交了《${row.title}》，请前往活动审核处理。`, 'activity_review');
    }
    return { id, status: 'pending' };
  });

  // 组织者下架活动
  router.post('/api/activities/:id/offline', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(row, 404, '活动不存在');
    assert(row.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权操作');
    assert(['approved', 'pending'].includes(row.status), 400, '当前状态不能下架');
    await query("UPDATE activities SET status = 'offline' WHERE id = ?", [id]);
    await logAction(ctx, 'activity.offline', 'activity', id, { status: row.status }, { status: 'offline' });
    return { ok: true };
  });

  // 报名名单（S12 名单页 / S13 导出数据源）
  router.get('/api/activities/:id/participants', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权查看该名单');

    const rows = await query(
      `SELECT e.id, e.status, e.applied_at, e.reviewed_at, e.reject_reason,
              u.id AS user_id, u.name, u.student_no, u.college, u.grade, u.phone, u.email,
              c.checkin_at, c.checkout_at, c.source,
              w.hours, w.status AS hours_status, w.anomaly_flag
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         LEFT JOIN checkins c ON c.activity_id = e.activity_id AND c.user_id = e.user_id
         LEFT JOIN work_hours w ON w.activity_id = e.activity_id AND w.user_id = e.user_id
        WHERE e.activity_id = ?
        ORDER BY e.applied_at ASC`,
      [id],
    );
    return {
      activity: decorateActivity(activity),
      items: rows.map((r) => ({
        enrollmentId: r.id,
        userId: r.user_id,
        name: r.name,
        studentNo: r.student_no,
        college: r.college,
        grade: r.grade,
        phone: maskPhone(r.phone),
        email: r.email,
        status: r.status,
        appliedAt: r.applied_at,
        rejectReason: r.reject_reason,
        checkinAt: r.checkin_at,
        checkoutAt: r.checkout_at,
        source: r.source,
        hours: r.hours === null ? null : Number(r.hours),
        hoursStatus: r.hours_status,
        anomaly: !!r.anomaly_flag,
      })),
    };
  });

  // 签到现场看板（S17：30 秒轮询）
  router.get('/api/activities/:id/checkin-board', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权查看签到看板');

    const rows = await query(
      `SELECT e.status, u.name, u.student_no, u.college,
              c.checkin_at, c.checkout_at, c.source
         FROM enrollments e
         JOIN users u ON u.id = e.user_id
         LEFT JOIN checkins c ON c.activity_id = e.activity_id AND c.user_id = e.user_id
        WHERE e.activity_id = ? AND e.status = 'approved'
        ORDER BY u.student_no ASC`,
      [id],
    );
    const checkedIn = rows.filter((r) => r.checkin_at).length;
    const checkedOut = rows.filter((r) => r.checkout_at).length;
    return {
      activity: decorateActivity(activity),
      shouldAttend: rows.length,
      checkedIn,
      notCheckedIn: rows.length - checkedIn,
      checkedOut,
      notCheckedOut: checkedIn - checkedOut,
      items: rows.map((r) => ({
        name: r.name,
        studentNo: r.student_no,
        college: r.college,
        checkedIn: !!r.checkin_at,
        checkedOut: !!r.checkout_at,
        checkinAt: r.checkin_at,
        checkoutAt: r.checkout_at,
        source: r.source,
      })),
      serverTime: toSqlTime(),
    };
  });
};
