'use strict';

const ExcelJS = require('exceljs');
const config = require('../../config');
const QRCode = require('qrcode');
const { query, queryOne } = require('../db');
const { assert, parsePaging, toSqlTime } = require('../utils');
const { logAction } = require('../services/audit');
const { currentSlice, signSlice, buildCheckinUrl } = require('../services/activities');

const GRANTED = "('granted','adjusted')";

async function resolveSemester(id) {
  if (id && id !== 'all') {
    const s = await queryOne('SELECT * FROM semesters WHERE id = ?', [Number(id)]);
    if (s) return s;
  }
  return queryOne('SELECT * FROM semesters WHERE is_current = 1 LIMIT 1')
    || queryOne('SELECT * FROM semesters ORDER BY start_date DESC LIMIT 1');
}

function semesterRange(semester) {
  if (!semester) return { sql: '', params: [] };
  return {
    sql: ' AND a.start_time BETWEEN ? AND ?',
    params: [`${semester.start_date} 00:00:00`, `${semester.end_date} 23:59:59`],
  };
}

module.exports = function registerReportRoutes(router) {
  // 全校统计概览（S25）
  router.get('/api/stats/overview', async (ctx) => {
    const id = ctx.query.get('semesterId');
    // 未指定时按当前学期统计，与 /api/stats/by-college 等接口保持同一口径
    const semester = id === 'all' ? null : await resolveSemester(id);
    const range = semester ? semesterRange(semester) : { sql: '', params: [] };
    const collegeScope = ctx.user && ctx.user.role === 'admin' ? null : null;

    const base = await queryOne(
      `SELECT COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS total_hours,
              COUNT(*) AS records,
              SUM(CASE WHEN w.status = 'withheld' THEN 1 ELSE 0 END) AS withheld,
              SUM(CASE WHEN w.anomaly_flag = 1 THEN 1 ELSE 0 END) AS anomalies
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}`,
      range.params,
    );
    const activities = await queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'finished' THEN 1 ELSE 0 END) AS finished,
              SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS ongoing,
              SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending
         FROM activities a WHERE 1=1 ${range.sql}`,
      range.params,
    );
    const enrollments = await queryOne(
      `SELECT COUNT(*) AS applies,
              SUM(CASE WHEN e.status = 'approved' THEN 1 ELSE 0 END) AS approved
         FROM enrollments e JOIN activities a ON a.id = e.activity_id
        WHERE 1=1 ${range.sql}`,
      range.params,
    );
    const checkins = await queryOne(
      `SELECT COUNT(*) AS checked_in,
              SUM(CASE WHEN c.checkout_at IS NOT NULL THEN 1 ELSE 0 END) AS checked_out
         FROM checkins c JOIN activities a ON a.id = c.activity_id
        WHERE 1=1 ${range.sql}`,
      range.params,
    );
    const appeals = await queryOne(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status IN ('submitted','processing') THEN 1 ELSE 0 END) AS open,
              SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved
         FROM appeals`,
    );

    const applies = Number(enrollments ? enrollments.applies : 0);
    const checkedIn = Number(checkins ? checkins.checked_in : 0);
    const checkedOut = Number(checkins ? checkins.checked_out : 0);

    return {
      semester,
      participants: Number(base ? base.participants : 0),
      totalHours: Number(base ? base.total_hours : 0),
      records: Number(base ? base.records : 0),
      withheld: Number(base ? base.withheld : 0),
      anomalies: Number(base ? base.anomalies : 0),
      activityTotal: Number(activities ? activities.total : 0),
      activityFinished: Number(activities ? activities.finished : 0),
      activityOngoing: Number(activities ? activities.ongoing : 0),
      activityPending: Number(activities ? activities.pending : 0),
      applies,
      enrolledApproved: Number(enrollments ? enrollments.approved : 0),
      checkedIn,
      checkedOut,
      checkinRate: applies ? Math.round((checkedIn / applies) * 100) : 0,
      completionRate: checkedIn ? Math.round((checkedOut / checkedIn) * 100) : 0,
      appealsTotal: Number(appeals ? appeals.total : 0),
      appealsOpen: Number(appeals ? appeals.open : 0),
      appealsApproved: Number(appeals ? appeals.approved : 0),
      collegeScope,
    };
  }, { roles: ['admin', 'organizer'] });

  // 按学院统计（S25 / S29）
  router.get('/api/stats/by-college', async (ctx) => {
    const id = ctx.query.get('semesterId');
    const semester = id && id !== 'all' ? await resolveSemester(id) : await resolveSemester(null);
    const range = semesterRange(semester);
    const rows = await query(
      `SELECT COALESCE(u.college,'未填写学院') AS college,
              COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS hours,
              COUNT(DISTINCT w.activity_id) AS activities
         FROM work_hours w
         JOIN users u ON u.id = w.user_id
         JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        GROUP BY COALESCE(u.college,'未填写学院')
        ORDER BY hours DESC`,
      range.params,
    );
    const distinct = await queryOne(
      `SELECT COUNT(DISTINCT w.activity_id) AS n
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}`,
      range.params,
    );

    return {
      semester,
      totalActivities: Number(distinct ? distinct.n : 0),
      items: rows.map((r) => ({
        college: r.college,
        participants: Number(r.participants),
        hours: Number(r.hours),
        activities: Number(r.activities),
      })),
    };
  }, { roles: ['admin', 'organizer'] });

  // 按活动类型统计
  router.get('/api/stats/by-type', async (ctx) => {
    const id = ctx.query.get('semesterId');
    const semester = id && id !== 'all' ? await resolveSemester(id) : await resolveSemester(null);
    const range = semesterRange(semester);
    const rows = await query(
      `SELECT a.type,
              COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS hours
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        GROUP BY a.type ORDER BY hours DESC`,
      range.params,
    );
    return {
      semester,
      items: rows.map((r) => ({
        type: r.type,
        participants: Number(r.participants),
        hours: Number(r.hours),
      })),
    };
  }, { roles: ['admin', 'organizer'] });

  // 按月趋势
  router.get('/api/stats/trend', async (ctx) => {
    const id = ctx.query.get('semesterId');
    const semester = id && id !== 'all' ? await resolveSemester(id) : await resolveSemester(null);
    const range = semesterRange(semester);
    const rows = await query(
      `SELECT DATE_FORMAT(a.start_time, '%Y-%m') AS ym,
              COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS hours
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        GROUP BY ym ORDER BY ym ASC`,
      range.params,
    );
    return {
      semester,
      items: rows.map((r) => ({
        month: r.ym,
        participants: Number(r.participants),
        hours: Number(r.hours),
      })),
    };
  }, { roles: ['admin', 'organizer'] });

  // 统计报表导出（S25 T3）
  router.get('/api/stats/export', async (ctx) => {
    assert(ctx.user.role === 'admin', 403, '仅校团委管理员可导出全校报表');
    const semester = await resolveSemester(ctx.query.get('semesterId'));
    const range = semesterRange(semester);

    const collegeRows = await query(
      `SELECT COALESCE(u.college,'未填写学院') AS college,
              COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS hours,
              COUNT(DISTINCT w.activity_id) AS activities
         FROM work_hours w JOIN users u ON u.id = w.user_id
         JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        GROUP BY college ORDER BY hours DESC`,
      range.params,
    );
    const typeRows = await query(
      `SELECT a.type, COUNT(DISTINCT w.user_id) AS participants,
              COALESCE(SUM(CASE WHEN w.status IN ${GRANTED} THEN w.hours ELSE 0 END),0) AS hours
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        GROUP BY a.type ORDER BY hours DESC`,
      range.params,
    );
    const detailRows = await query(
      `SELECT u.student_no, u.name, u.college, u.grade, a.title, a.type, a.start_time,
              w.raw_minutes, w.hours, w.status, w.anomaly_flag
         FROM work_hours w
         JOIN users u ON u.id = w.user_id
         JOIN activities a ON a.id = w.activity_id
        WHERE 1=1 ${range.sql}
        ORDER BY u.college, u.student_no, a.start_time`,
      range.params,
    );

    const wb = new ExcelJS.Workbook();
    wb.creator = '校园活动志愿工时管理系统';

    const summary = wb.addWorksheet('统计汇总');
    summary.columns = [
      { header: '学院', key: 'college', width: 22 },
      { header: '参与人数', key: 'participants', width: 12 },
      { header: '总工时', key: 'hours', width: 12 },
      { header: '活动场次', key: 'activities', width: 12 },
    ];
    collegeRows.forEach((r) => summary.addRow({
      college: r.college, participants: Number(r.participants),
      hours: Number(r.hours), activities: Number(r.activities),
    }));
    summary.addRow({});
    summary.addRow({ college: '合计', participants: collegeRows.reduce((s, r) => s + Number(r.participants), 0),
      hours: Math.round(collegeRows.reduce((s, r) => s + Number(r.hours), 0) * 10) / 10 });

    const byType = wb.addWorksheet('按活动类型');
    byType.columns = [
      { header: '活动类型', key: 'type', width: 20 },
      { header: '参与人数', key: 'participants', width: 12 },
      { header: '总工时', key: 'hours', width: 12 },
    ];
    typeRows.forEach((r) => byType.addRow({
      type: r.type, participants: Number(r.participants), hours: Number(r.hours),
    }));

    const detail = wb.addWorksheet('工时明细');
    detail.columns = [
      { header: '学号', key: 'studentNo', width: 16 },
      { header: '姓名', key: 'name', width: 12 },
      { header: '学院', key: 'college', width: 20 },
      { header: '年级', key: 'grade', width: 10 },
      { header: '活动名称', key: 'title', width: 32 },
      { header: '活动类型', key: 'type', width: 16 },
      { header: '服务时间', key: 'startTime', width: 20 },
      { header: '实际时长(分钟)', key: 'rawMinutes', width: 16 },
      { header: '核定工时', key: 'hours', width: 12 },
      { header: '状态', key: 'status', width: 12 },
      { header: '异常', key: 'anomaly', width: 10 },
    ];
    const STATUS = { granted: '已发放', withheld: '未发放', adjusted: '已调整' };
    detailRows.forEach((r) => detail.addRow({
      studentNo: r.student_no,
      name: r.name,
      college: r.college || '',
      grade: r.grade || '',
      title: r.title,
      type: r.type,
      startTime: r.start_time,
      rawMinutes: r.raw_minutes,
      hours: Number(r.hours),
      status: STATUS[r.status] || r.status,
      anomaly: r.anomaly_flag ? '异常' : '',
    }));

    for (const sheet of [summary, byType, detail]) {
      sheet.getRow(1).font = { bold: true };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FE' } };
    }

    await logAction(ctx, 'stats.export', 'semester', semester ? semester.id : null, null,
      { rows: detailRows.length });

    const buffer = await wb.xlsx.writeBuffer();
    const name = encodeURIComponent(`志愿工时统计-${semester ? semester.display_name : '全部'}.xlsx`);
    ctx.res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="volunteer-stats.xlsx"; filename*=UTF-8''${name}`,
    });
    ctx.res.end(Buffer.from(buffer));
    return { __raw: true };
  }, { roles: ['admin'] });

  // 组织者看板（S28：报名率、签到率、工时发放）
  router.get('/api/organizer/dashboard', async (ctx) => {
    const rows = await query(
      `SELECT a.id, a.title, a.status, a.recruit_count, a.start_time, a.end_time,
              (SELECT COUNT(*) FROM enrollments e WHERE e.activity_id = a.id AND e.status IN ('pending','approved')) AS applies,
              (SELECT COUNT(*) FROM enrollments e WHERE e.activity_id = a.id AND e.status = 'approved') AS approved,
              (SELECT COUNT(*) FROM checkins c WHERE c.activity_id = a.id) AS checked_in,
              (SELECT COUNT(*) FROM checkins c WHERE c.activity_id = a.id AND c.checkout_at IS NOT NULL) AS checked_out,
              (SELECT COALESCE(SUM(w.hours),0) FROM work_hours w WHERE w.activity_id = a.id AND w.status IN ('granted','adjusted')) AS hours,
              (SELECT COUNT(*) FROM work_hours w WHERE w.activity_id = a.id AND w.anomaly_flag = 1) AS anomalies
         FROM activities a
        WHERE a.organizer_id = ?
        ORDER BY a.start_time DESC`,
      [ctx.user.id],
    );

    const totals = rows.reduce((acc, r) => ({
      activities: acc.activities + 1,
      applies: acc.applies + Number(r.applies),
      approved: acc.approved + Number(r.approved),
      checkedIn: acc.checkedIn + Number(r.checked_in),
      checkedOut: acc.checkedOut + Number(r.checked_out),
      hours: acc.hours + Number(r.hours),
      anomalies: acc.anomalies + Number(r.anomalies),
    }), { activities: 0, applies: 0, approved: 0, checkedIn: 0, checkedOut: 0, hours: 0, anomalies: 0 });

    const pendingApplies = await queryOne(
      `SELECT COUNT(*) AS n FROM enrollments e JOIN activities a ON a.id = e.activity_id
        WHERE a.organizer_id = ? AND e.status = 'pending'`, [ctx.user.id],
    );
    const pendingSupplements = await queryOne(
      `SELECT COUNT(*) AS n FROM supplements s JOIN activities a ON a.id = s.activity_id
        WHERE a.organizer_id = ? AND s.status = 'pending'`, [ctx.user.id],
    );

    return {
      totals: {
        ...totals,
        hours: Math.round(totals.hours * 10) / 10,
        enrollRate: totals.activities ? Math.round((totals.approved / Math.max(1, totals.applies)) * 100) : 0,
        checkinRate: totals.approved ? Math.round((totals.checkedIn / totals.approved) * 100) : 0,
      },
      pendingApplies: Number(pendingApplies ? pendingApplies.n : 0),
      pendingSupplements: Number(pendingSupplements ? pendingSupplements.n : 0),
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        recruitCount: r.recruit_count,
        startTime: r.start_time,
        endTime: r.end_time,
        applies: Number(r.applies),
        approved: Number(r.approved),
        checkedIn: Number(r.checked_in),
        checkedOut: Number(r.checked_out),
        hours: Number(r.hours),
        anomalies: Number(r.anomalies),
        enrollRate: Math.round((Number(r.applies) / Math.max(1, r.recruit_count)) * 100),
        checkinRate: Number(r.approved) ? Math.round((Number(r.checked_in) / Number(r.approved)) * 100) : 0,
      })),
    };
  }, { roles: ['organizer', 'admin'] });

  // 管理端仪表盘
  router.get('/api/admin/dashboard', async (ctx) => {
    const pendingActivities = await queryOne("SELECT COUNT(*) AS n FROM activities WHERE status='pending'");
    const pendingApps = await queryOne("SELECT COUNT(*) AS n FROM organizer_applications WHERE status='pending'");
    const openAppeals = await queryOne("SELECT COUNT(*) AS n FROM appeals WHERE status IN ('submitted','processing')");
    const anomalies = await queryOne('SELECT COUNT(*) AS n FROM work_hours WHERE anomaly_flag = 1');
    const users = await queryOne("SELECT COUNT(*) AS n FROM users WHERE status='active'");
    const recent = await query(
      `SELECT l.action, l.user_name, l.created_at, l.target_type, l.target_id
         FROM audit_logs l ORDER BY l.id DESC LIMIT 8`,
    );
    return {
      pendingActivities: Number(pendingActivities.n),
      pendingOrganizerApplications: Number(pendingApps.n),
      openAppeals: Number(openAppeals.n),
      anomalies: Number(anomalies.n),
      activeUsers: Number(users.n),
      recentActions: recent,
    };
  }, { roles: ['admin'] });

  // 活动签到二维码（S14：60 秒轮换）
  router.get('/api/activities/:id/qrcode', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权获取签到二维码');

    const slice = ctx.query.get('slice') ? Number(ctx.query.get('slice')) : currentSlice();
    const sig = signSlice(activity, slice);
    const base = config.publicBaseUrl || ctx.origin;
    const url = buildCheckinUrl(base, activity, slice, sig);
    const svg = await QRCode.toString(url, {
      type: 'svg', margin: 1, width: 320, errorCorrectionLevel: 'M',
      color: { dark: '#0f2a4a', light: '#ffffff' },
    });
    ctx.res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
    ctx.res.end(svg);
    return { __raw: true };
  });

  // 签到二维码的 URL 与过期倒计时（供前端轮询刷新）
  router.get('/api/activities/:id/qr-token', async (ctx) => {
    const id = Number(ctx.params.id);
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [id]);
    assert(activity, 404, '活动不存在');
    assert(activity.organizer_id === ctx.user.id || ctx.user.role === 'admin', 403, '无权获取签到二维码');
    const slice = currentSlice();
    const sig = signSlice(activity, slice);
    const base = config.publicBaseUrl || ctx.origin;
    return {
      slice,
      sig,
      url: buildCheckinUrl(base, activity, slice, sig),
      svgUrl: `/api/activities/${id}/qrcode?slice=${slice}`,
      expiresInSeconds: 60 - (Math.floor(Date.now() / 1000) % 60),
      checkinPassword: activity.checkin_password,
    };
  });
};
