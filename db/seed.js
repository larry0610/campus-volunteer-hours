'use strict';

/**
 * 演示数据：覆盖三类角色、六类活动状态、完整签到—核算—申诉链路。
 * 用法: node db/seed.js
 */
const crypto = require('crypto');
const { query, queryOne, pool } = require('../src/db');
const { hashPassword } = require('../src/auth');
const { toSqlTime, addWorkdays, appealNo } = require('../src/utils');
const { settleActivity } = require('../src/services/hours');
const { randomCheckinPassword } = require('../src/services/activities');

const COLLEGES = [
  '智慧教育学院', '计算机与信息工程学院', '外国语学院', '商学院',
  '教育科学学院', '文学院', '数学与统计学院', '体育学院',
];

const STUDENTS = [
  ['202600041', '林知远', '智慧教育学院', '2024级', '13800000001'],
  ['202600043', '李思远', '计算机与信息工程学院', '2023级', '13800000002'],
  ['202600044', '王雨桐', '外国语学院', '2024级', '13800000003'],
  ['202600045', '陈子涵', '商学院', '2022级', '13800000004'],
  ['202600046', '刘欣然', '教育科学学院', '2023级', '13800000005'],
  ['202600047', '赵一鸣', '文学院', '2024级', '13800000006'],
  ['202600048', '孙若曦', '数学与统计学院', '2023级', '13800000007'],
  ['202600049', '周昊然', '体育学院', '2022级', '13800000008'],
  ['202600050', '吴佳怡', '智慧教育学院', '2024级', '13800000009'],
  ['202600051', '郑天翊', '计算机与信息工程学院', '2023级', '13800000010'],
  ['202600052', '冯雅雯', '外国语学院', '2024级', '13800000011'],
  ['202600053', '褚明轩', '商学院', '2023级', '13800000012'],
  ['202600054', '卫子萱', '教育科学学院', '2024级', '13800000013'],
  ['202600055', '蒋博文', '文学院', '2022级', '13800000014'],
  ['202600056', '沈嘉禾', '数学与统计学院', '2024级', '13800000015'],
  ['202600057', '韩雪莹', '体育学院', '2023级', '13800000016'],
  ['202600058', '杨浩然', '智慧教育学院', '2023级', '13800000017'],
  ['202600059', '朱可欣', '计算机与信息工程学院', '2024级', '13800000018'],
  ['202600060', '秦朗', '外国语学院', '2022级', '13800000019'],
  ['202600061', '许清和', '商学院', '2024级', '13800000020'],
];

/** 相对现在偏移的日期 */
function shift(days, hours = 0, minutes = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(d.getHours() + hours);
  d.setMinutes(d.getMinutes() + minutes);
  d.setSeconds(0, 0);
  return d;
}

function at(dayOffset, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

async function truncateAll() {
  const tables = [
    'audit_logs', 'notifications', 'appeals', 'work_hours', 'supplements',
    'checkin_attempts', 'scan_logs', 'checkins', 'enrollments', 'activities',
    'organizer_applications', 'email_codes', 'users', 'semesters', 'colleges', 'configs',
  ];
  await query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of tables) await query(`TRUNCATE TABLE ${t}`);
  await query('SET FOREIGN_KEY_CHECKS = 1');
}

async function main() {
  console.log('[seed] 清空业务数据 ...');
  await truncateAll();

  console.log('[seed] 写入学院与学期 ...');
  for (const c of COLLEGES) {
    await query('INSERT INTO colleges (name) VALUES (?)', [c]);
  }
  await query(
    `INSERT INTO semesters (name, display_name, start_date, end_date, is_current) VALUES
     ('2025-2026-2', '2025-2026学年第二学期', '2026-02-23', '2026-07-10', 0),
     ('2026-2027-1', '2026-2027学年第一学期', '2026-09-01', '2027-01-20', 1)`,
  );

  console.log('[seed] 写入系统参数 ...');
  const configs = [
    ['round_mode', 'round_up_half', '工时取整方式'],
    ['max_over_ratio', '0.2', '异常工时阈值（超出计划时长比例）'],
    ['appeal_deadline_days', '3', '申诉办结时限（工作日）'],
    ['qr_rotate_seconds', '60', '签到二维码轮换周期（秒）'],
    ['code_max_fail', '3', '签到口令允许错误次数'],
    ['code_lock_seconds', '60', '口令错误锁定时长（秒）'],
    ['scan_dedupe_seconds', '10', '同设备重复扫码去重窗口（秒）'],
    ['log_retain_days', '180', '操作日志保留天数'],
  ];
  for (const [k, v, d] of configs) {
    await query('INSERT INTO configs (config_key, config_value, description) VALUES (?, ?, ?)', [k, v, d]);
  }

  console.log('[seed] 写入用户 ...');
  const pwd = hashPassword('123456');
  const userMap = {};

  // 管理员
  const adminRes = await query(
    `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
     VALUES ('90000001', '周岚', 'youth@njnu.edu.cn', ?, 'admin', '校团委', NULL, '13900000001', 1)`, [pwd],
  );
  userMap.admin = adminRes.insertId;

  // 第二位管理员
  await query(
    `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
     VALUES ('90000002', '陈立', 'youth2@njnu.edu.cn', ?, 'admin', '校团委', NULL, '13900000002', 1)`, [pwd],
  );

  // 组织者：苏明远（组长同组同学）
  const orgRes = await query(
    `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
     VALUES ('202600042', '苏明远', 'organizer01@njnu.edu.cn', ?, 'organizer', '计算机与信息工程学院', '2023级', '13800000021', 1)`,
    [pwd],
  );
  userMap.organizer = orgRes.insertId;

  // 第二个组织者
  const org2Res = await query(
    `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
     VALUES ('202600062', '叶知秋', 'organizer02@njnu.edu.cn', ?, 'organizer', '教育科学学院', '2022级', '13800000022', 1)`,
    [pwd],
  );
  userMap.organizer2 = org2Res.insertId;

  // 学生
  userMap.students = [];
  for (const [no, name, college, grade, phone] of STUDENTS) {
    const email = `${no}@njnu.edu.cn`;
    const r = await query(
      `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
       VALUES (?, ?, ?, ?, 'student', ?, ?, ?, 1)`,
      [no, name, email, pwd, college, grade, phone],
    );
    userMap.students.push({ id: r.insertId, no, name, college });
  }
  const stu = (i) => userMap.students[i % userMap.students.length].id;

  console.log('[seed] 写入活动 ...');
  const activities = [];

  async function createActivity(opts) {
    const r = await query(
      `INSERT INTO activities (title, type, description, organizer_id, organization_name, college, location,
              start_time, end_time, recruit_count, unit_hours, enroll_start, enroll_end, checkin_open, checkin_close,
              checkin_password, checkin_secret, status, review_comment, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [opts.title, opts.type, opts.description, opts.organizerId, opts.organizationName, opts.college,
        opts.location, toSqlTime(opts.start), toSqlTime(opts.end), opts.recruit,
        opts.unitHours || 1, toSqlTime(opts.enrollStart), toSqlTime(opts.enrollEnd),
        toSqlTime(opts.checkinOpen), toSqlTime(opts.checkinClose),
        randomCheckinPassword(), crypto.randomBytes(16).toString('hex'), opts.status,
        opts.reviewComment || null, opts.reviewedBy || null,
        opts.status === 'pending' || opts.status === 'draft' ? null : toSqlTime(shift(-3))],
    );
    const activity = { id: r.insertId, ...opts };
    activities.push(activity);
    return activity;
  }

  // 1. 已结束：图书馆整理（用于工时明细、统计）
  const a1 = await createActivity({
    title: '图书馆书架整理志愿服务',
    type: '图书馆服务',
    description: '协助图书馆工作人员完成三楼社科类书架的图书归位、除尘与标签核对，服务时长 3 小时。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '智慧教育学院',
    location: '敬文图书馆三楼',
    start: at(-14, 14), end: at(-14, 17),
    recruit: 30, unitHours: 1,
    enrollStart: at(-21, 8), enrollEnd: at(-16, 20),
    checkinOpen: at(-14, 13, 40), checkinClose: at(-14, 17, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 0-1. 更早的 11 月活动：用于月度趋势与学期维度统计
  const a0a = await createActivity({
    title: '新生入学迎新志愿服务',
    type: '赛会服务',
    description: '在高铁站与校门口迎接 2026 级新生，协助行李搬运、报到引导与路线咨询。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '智慧教育学院',
    location: '徐州东站 / 校南门',
    start: at(-41, 7), end: at(-41, 12),
    recruit: 40, unitHours: 1,
    enrollStart: at(-48, 8), enrollEnd: at(-43, 20),
    checkinOpen: at(-41, 6, 30), checkinClose: at(-41, 12, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  const a0b = await createActivity({
    title: '社区反诈宣传进楼栋',
    type: '社区服务',
    description: '走进仙林新村开展反电信诈骗宣传，发放手册并协助居民安装国家反诈中心 App。',
    organizerId: userMap.organizer2,
    organizationName: '教育科学学院志愿服务队',
    college: '教育科学学院',
    location: '仙林新村社区',
    start: at(-29, 14), end: at(-29, 17),
    recruit: 24, unitHours: 1,
    enrollStart: at(-36, 8), enrollEnd: at(-31, 20),
    checkinOpen: at(-29, 13, 30), checkinClose: at(-29, 17, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 2. 已结束：敬老院陪伴
  const a2 = await createActivity({
    title: '雨花敬老院陪伴服务',
    type: '敬老助残',
    description: '前往雨花台区敬老院开展陪伴聊天、读书读报与文艺表演，为老人送去温暖。',
    organizerId: userMap.organizer2,
    organizationName: '教育科学学院志愿服务队',
    college: '教育科学学院',
    location: '雨花台区雨花敬老院',
    start: at(-9, 9), end: at(-9, 12),
    recruit: 20, unitHours: 1,
    enrollStart: at(-16, 8), enrollEnd: at(-11, 20),
    checkinOpen: at(-9, 8, 40), checkinClose: at(-9, 12, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 3. 已结束：环保捡拾
  const a3 = await createActivity({
    title: '紫金山环保捡拾行动',
    type: '环保宣传',
    description: '沿紫金山登山道捡拾垃圾并开展环保宣传，倡导绿色出行。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '计算机与信息工程学院',
    location: '紫金山登山道',
    start: at(-5, 8), end: at(-5, 11),
    recruit: 40, unitHours: 1,
    enrollStart: at(-12, 8), enrollEnd: at(-7, 20),
    checkinOpen: at(-5, 7, 40), checkinClose: at(-5, 11, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 4. 进行中：签到窗口开放（演示扫码签到）
  const a4 = await createActivity({
    title: '校运会赛会志愿服务',
    type: '赛会服务',
    description: '校第 62 届运动会赛会服务，负责检录、器材搬运与看台引导。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '体育学院',
    location: '仙林校区田径场',
    start: shift(0, -1),
    end: shift(0, 4),
    recruit: 50, unitHours: 1,
    enrollStart: at(-10, 8), enrollEnd: at(-1, 20),
    checkinOpen: shift(0, -2), checkinClose: shift(0, 5),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 5. 报名中：社区课业辅导
  const a5 = await createActivity({
    title: '云谷社区课业辅导',
    type: '支教助学',
    description: '为社区外来务工人员子女提供课后作业辅导，每周一次，每次 2 小时。',
    organizerId: userMap.organizer2,
    organizationName: '教育科学学院志愿服务队',
    college: '教育科学学院',
    location: '云谷社区党群服务中心',
    start: at(6, 15), end: at(6, 17),
    recruit: 15, unitHours: 1,
    enrollStart: at(-2, 8), enrollEnd: at(4, 20),
    checkinOpen: at(6, 14, 30), checkinClose: at(6, 17, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 6. 报名中：迎新晚会
  const a6 = await createActivity({
    title: '元旦晚会场务志愿岗',
    type: '赛会服务',
    description: '负责晚会入场引导、道具搬运与后台秩序维护。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '文学院',
    location: '大学生活动中心剧场',
    start: at(10, 18), end: at(10, 22),
    recruit: 25, unitHours: 1,
    enrollStart: at(-1, 8), enrollEnd: at(8, 20),
    checkinOpen: at(10, 17, 30), checkinClose: at(10, 22, 30),
    status: 'approved',
    reviewedBy: userMap.admin,
  });

  // 7. 待审核（演示 S08 审核）
  await createActivity({
    title: '社区无偿献血宣传',
    type: '社区服务',
    description: '配合市中心血站在社区开展无偿献血知识宣传与登记引导。',
    organizerId: userMap.organizer2,
    organizationName: '教育科学学院志愿服务队',
    college: '教育科学学院',
    location: '仙林新村广场',
    start: at(12, 9), end: at(12, 12),
    recruit: 20, unitHours: 1,
    enrollStart: at(1, 8), enrollEnd: at(10, 20),
    checkinOpen: at(12, 8, 30), checkinClose: at(12, 12, 30),
    status: 'pending',
  });

  // 8. 已驳回
  await createActivity({
    title: '校外商业街促销协助',
    type: '其他',
    description: '协助商业街商户开展促销活动。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '商学院',
    location: '仙林商业街',
    start: at(8, 10), end: at(8, 16),
    recruit: 30, unitHours: 1,
    enrollStart: at(0, 8), enrollEnd: at(6, 20),
    checkinOpen: at(8, 9, 30), checkinClose: at(8, 16, 30),
    status: 'rejected',
    reviewComment: '活动属于商业行为，不符合志愿服务认定范围，请调整为公益类活动后重新提交。',
    reviewedBy: userMap.admin,
  });

  // 9. 草稿
  await createActivity({
    title: '寒假返乡志愿服务招募',
    type: '其他',
    description: '寒假期间返乡开展志愿服务，具体安排待定。',
    organizerId: userMap.organizer,
    organizationName: '青年志愿者协会',
    college: '智慧教育学院',
    location: '各生源地',
    start: at(30, 9), end: at(30, 17),
    recruit: 100, unitHours: 1,
    enrollStart: at(15, 8), enrollEnd: at(28, 20),
    checkinOpen: at(30, 8, 30), checkinClose: at(30, 17, 30),
    status: 'draft',
  });

  console.log('[seed] 写入报名、签到与工时 ...');
  const finished = [a0a, a0b, a1, a2, a3];

  for (const activity of finished) {
    const count = Math.min(18, userMap.students.length);
    for (let i = 0; i < count; i += 1) {
      const userId = stu(i);
      const status = i < count - 2 ? 'approved' : 'rejected';
      const appliedAt = toSqlTime(shift(-Math.min(20, 15 - i), 0, i));
      const enrollRes = await query(
        `INSERT INTO enrollments (activity_id, user_id, status, applied_at, reviewed_by, reviewed_at, reject_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [activity.id, userId, status, appliedAt,
          status === 'approved' ? activity.organizerId : activity.organizerId,
          status === 'approved' ? toSqlTime(shift(-13)) : toSqlTime(shift(-13)),
          status === 'rejected' ? '本学期已参加同类活动，名额让给其他同学' : null],
      );
      if (status !== 'approved') continue;

      // 95% 签到；签到里 92% 签退，制造"未签退不发工时"的样本
      const checkedIn = i % 20 !== 7;
      if (!checkedIn) continue;
      const checkinDelay = (i % 5) - 2; // -2..2 分钟
      const checkinAt = new Date(activity.start.getTime() + checkinDelay * 60000);
      const checkedOut = i % 13 !== 5;
      const checkoutDelay = checkedOut ? (i % 17 === 3 ? 75 : (i % 4) * 10 - 5) : 0;
      const checkoutAt = checkedOut ? new Date(activity.end.getTime() + checkoutDelay * 60000) : null;

      await query(
        `INSERT INTO checkins (activity_id, user_id, enroll_id, checkin_at, checkin_device, checkin_ip,
                checkout_at, checkout_device, checkout_ip, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [activity.id, userId, enrollRes.insertId, toSqlTime(checkinAt),
          `DEMO-${String(userId).padStart(3, '0')}`, '10.20.30.' + (userId % 200),
          checkoutAt ? toSqlTime(checkoutAt) : null,
          checkoutAt ? `DEMO-${String(userId).padStart(3, '0')}` : null,
          checkoutAt ? '10.20.30.' + (userId % 200) : null,
          i === 4 ? 'supplement' : 'qrcode'],
      );
      await query(
        `INSERT INTO scan_logs (activity_id, user_id, device, action, ok, message, created_at)
         VALUES (?, ?, ?, 'checkin', 1, '签到成功', ?)`,
        [activity.id, userId, `DEMO-${String(userId).padStart(3, '0')}`, toSqlTime(checkinAt)],
      );
    }
  }

  // 进行中的活动：报名（部分待确认，演示 S12）
  for (let i = 0; i < 18; i += 1) {
    const userId = stu(i);
    const status = i < 11 ? 'approved' : i < 15 ? 'pending' : 'approved';
    await query(
      `INSERT INTO enrollments (activity_id, user_id, status, applied_at, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [a4.id, userId, status, toSqlTime(shift(-2, 0, i)),
        status === 'pending' ? null : a4.organizerId,
        status === 'pending' ? null : toSqlTime(shift(-1))],
    );
  }
  // 已签到 7 人（现场正在签到）
  for (let i = 0; i < 7; i += 1) {
    const userId = stu(i);
    await query(
      `INSERT INTO checkins (activity_id, user_id, enroll_id, checkin_at, checkin_device, checkin_ip, source)
       SELECT ?, ?, id, ?, ?, ?, 'qrcode' FROM enrollments WHERE activity_id = ? AND user_id = ?`,
      [a4.id, userId, toSqlTime(shift(0, -1, i * 3)), `DEMO-${userId}`, '10.20.30.88', a4.id, userId],
    );
  }
  // 另外 5 人签退（其中一位超时触发异常，演示 S20）
  for (let i = 0; i < 5; i += 1) {
    const userId = stu(i);
    const checkout = new Date(a4.start.getTime() + (i === 2 ? 65 : 30) * 60000);
    await query('UPDATE checkins SET checkout_at = ?, checkout_device = ? WHERE activity_id = ? AND user_id = ?',
      [toSqlTime(checkout), `DEMO-${userId}`, a4.id, userId]);
  }

  // 报名中的活动
  for (let i = 0; i < 12; i += 1) {
    const userId = stu(i);
    const status = i < 8 ? 'approved' : 'pending';
    await query(
      `INSERT INTO enrollments (activity_id, user_id, status, applied_at, reviewed_by, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [a5.id, userId, status, toSqlTime(shift(-1, 0, i)),
        status === 'pending' ? null : a5.organizerId,
        status === 'pending' ? null : toSqlTime(shift(0, 0, i))],
    );
  }
  for (let i = 0; i < 6; i += 1) {
    await query(
      `INSERT INTO enrollments (activity_id, user_id, status, applied_at)
       VALUES (?, ?, 'approved', ?)`,
      [a6.id, stu(i + 5), toSqlTime(shift(0, 0, -i))],
    );
  }

  // 工时结算（覆盖已结束活动）
  for (const activity of finished) {
    const result = await settleActivity(activity.id);
    console.log(`[seed] 《${activity.title}》结算: 报名 ${result.total} 人, 发工时 ${result.granted}, 未发 ${result.withheld}, 异常 ${result.anomaly}`);
    await query("UPDATE activities SET status = 'finished' WHERE id = ?", [activity.id]);
  }
  // 进行中的活动也先结算一次（签退者可见工时）
  await settleActivity(a4.id);

  console.log('[seed] 写入申诉 ...');
  const whRow = await queryOne(
    `SELECT w.id, w.user_id, w.activity_id FROM work_hours w
      WHERE w.status = 'withheld' AND w.activity_id = ? LIMIT 1`,
    [a1.id],
  );
  if (whRow) {
    const dayCount = await queryOne('SELECT COUNT(*) AS n FROM appeals WHERE DATE(created_at) = CURDATE()');
    const no = appealNo(Number(dayCount.n) + 1);
    await query(
      `INSERT INTO appeals (appeal_no, user_id, work_hour_id, activity_id, reason, status, deadline, created_at)
       VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`,
      [no, whRow.user_id, whRow.id, whRow.activity_id,
        '活动当天我提前十分钟到现场并完成了签到，但因为手机没电没能签退，现场负责人可以证明我全程参与，请核实。',
        toSqlTime(addWorkdays(new Date(), 3)), toSqlTime(shift(-1, 0, 0))],
    );
  }

  const whGranted = await queryOne(
    `SELECT w.id, w.user_id, w.activity_id, w.hours FROM work_hours w
      WHERE w.status = 'granted' AND w.activity_id = ? LIMIT 1`, [a2.id],
  );
  if (whGranted) {
    const dayCount = await queryOne('SELECT COUNT(*) AS n FROM appeals WHERE DATE(created_at) = CURDATE()');
    await query(
      `INSERT INTO appeals (appeal_no, user_id, work_hour_id, activity_id, reason, status,
              handler_id, handle_comment, adjust_hours, created_at, handled_at, deadline)
       VALUES (?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?)`,
      [appealNo(Number(dayCount.n) + 2), whGranted.user_id, whGranted.id, whGranted.activity_id,
        '当天活动实际延长了 40 分钟，我们协助整理场地，希望补记这部分工时。',
        userMap.admin, '经核实活动确实延长，已按实际服务时长补记 0.5 小时。',
        Number(whGranted.hours) + 0.5,
        toSqlTime(shift(-4)), toSqlTime(shift(-3)), toSqlTime(addWorkdays(shift(-4), 3))],
    );
    await query("UPDATE work_hours SET hours = ?, status = 'adjusted' WHERE id = ?",
      [Number(whGranted.hours) + 0.5, whGranted.id]);
  }

  console.log('[seed] 写入通知与日志 ...');
  const notices = [
    [userMap.admin, '待审核活动提醒', '有 1 场活动等待审核，请前往「活动审核」处理。', 'activity_review'],
    [userMap.organizer, '活动审核通过', '《元旦晚会场务志愿岗》已通过审核，现已在学生端上架。', 'activity_review'],
    [userMap.students[0].id, '工时已到账', '你参与的《图书馆书架整理志愿服务》工时已核定并发放，可在「我的工时」查看。', 'workhours'],
    [userMap.students[1].id, '报名已确认', '你报名的《云谷社区课业辅导》已确认，请按时参加并扫码签到。', 'enrollment'],
    [userMap.students[2].id, '申诉已受理', '申诉单已被校团委受理，正在核实中。', 'appeal'],
  ];
  for (const [uid, t, c, type] of notices) {
    await query('INSERT INTO notifications (user_id, title, content, type) VALUES (?, ?, ?, ?)',
      [uid, t, c, type]);
  }

  const logs = [
    [userMap.admin, '周岚', 'activity.approve', 'activity', a6.id, '通过《元旦晚会场务志愿岗》审核'],
    [userMap.organizer, '苏明远', 'activity.create', 'activity', a4.id, '创建《校运会赛会志愿服务》'],
    [userMap.admin, '周岚', 'config.update', 'config', null, '调整工时取整方式'],
    [userMap.organizer, '苏明远', 'enrollment.export', 'activity', a1.id, '导出报名名单（脱敏）'],
    [null, '匿名', 'security.forbidden', 'path', null, '学生访问 /api/admin/users 被拒绝'],
  ];
  for (const [uid, name, action, tt, tid, after] of logs) {
    await query(
      `INSERT INTO audit_logs (user_id, user_name, action, target_type, target_id, after_value, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, '127.0.0.1', ?)`,
      [uid, name, action, tt, tid, JSON.stringify({ note: after }), toSqlTime(shift(-1, 0, 0))],
    );
  }

  const counts = await queryOne(
    `SELECT (SELECT COUNT(*) FROM users) AS users,
            (SELECT COUNT(*) FROM activities) AS activities,
            (SELECT COUNT(*) FROM enrollments) AS enrollments,
            (SELECT COUNT(*) FROM checkins) AS checkins,
            (SELECT COUNT(*) FROM work_hours) AS work_hours,
            (SELECT COUNT(*) FROM appeals) AS appeals`,
  );
  console.log('[seed] 完成：', counts);
  console.log('');
  console.log('  ┌────────────── 演示账号（密码均为 123456）──────────────┐');
  console.log('  │ 校团委管理员  90000001 / 123456                       │');
  console.log('  │ 活动组织者    202600042 / 123456                      │');
  console.log('  │ 学生志愿者    202600041 / 123456                      │');
  console.log('  └───────────────────────────────────────────────────────┘');
}

main()
  .then(() => pool.end())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('[seed] 失败：', err);
    try { await pool.end(); } catch (_) { /* ignore */ }
    process.exit(1);
  });
