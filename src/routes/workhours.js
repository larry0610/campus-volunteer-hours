'use strict';

const { query, queryOne } = require('../db');
const { parsePaging, assert } = require('../utils');

const GRANTED_STATUS = "('granted','adjusted')";

async function resolveSemester(semesterId) {
  if (semesterId) {
    const s = await queryOne('SELECT * FROM semesters WHERE id = ?', [Number(semesterId)]);
    if (s) return s;
  }
  const current = await queryOne('SELECT * FROM semesters WHERE is_current = 1 LIMIT 1');
  if (current) return current;
  return queryOne('SELECT * FROM semesters ORDER BY start_date DESC LIMIT 1');
}

module.exports = function registerWorkHourRoutes(router) {
  // 个人工时明细 + 累计（S21 / S22）
  router.get('/api/work-hours/mine', async (ctx) => {
    const { page, pageSize, offset } = parsePaging(ctx.query);
    const semester = await resolveSemester(ctx.query.get('semesterId'));
    const semesterFilter = ctx.query.get('semesterId') === 'all' ? null : semester;

    const where = ['w.user_id = ?'];
    const params = [ctx.user.id];
    if (semesterFilter) {
      where.push('a.start_time BETWEEN ? AND ?');
      params.push(`${semesterFilter.start_date} 00:00:00`, `${semesterFilter.end_date} 23:59:59`);
    }
    const whereSql = `WHERE ${where.join(' AND ')}`;

    const totalRow = await queryOne(
      `SELECT COUNT(*) AS total FROM work_hours w JOIN activities a ON a.id = w.activity_id ${whereSql}`,
      params,
    );
    const rows = await query(
      `SELECT w.*, a.title, a.type, a.start_time, a.end_time, a.location, a.organization_name,
              c.checkin_at, c.checkout_at, c.source,
              (SELECT ap.status FROM appeals ap WHERE ap.work_hour_id = w.id ORDER BY ap.id DESC LIMIT 1) AS appeal_status,
              (SELECT ap.appeal_no FROM appeals ap WHERE ap.work_hour_id = w.id ORDER BY ap.id DESC LIMIT 1) AS appeal_no
         FROM work_hours w
         JOIN activities a ON a.id = w.activity_id
         LEFT JOIN checkins c ON c.id = w.checkin_id
         ${whereSql}
         ORDER BY a.start_time DESC
         LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );

    const summaryRow = await queryOne(
      `SELECT COALESCE(SUM(CASE WHEN w.status IN ${GRANTED_STATUS} THEN w.hours ELSE 0 END), 0) AS granted_hours,
              SUM(CASE WHEN w.status = 'withheld' THEN 1 ELSE 0 END) AS withheld_count,
              COUNT(*) AS record_count
         FROM work_hours w JOIN activities a ON a.id = w.activity_id ${whereSql}`,
      params,
    );

    const totalAll = await queryOne(
      `SELECT COALESCE(SUM(hours),0) AS total FROM work_hours
        WHERE user_id = ? AND status IN ${GRANTED_STATUS}`,
      [ctx.user.id],
    );

    return {
      semester,
      page,
      pageSize,
      total: totalRow ? Number(totalRow.total) : 0,
      summary: {
        semesterHours: Number(summaryRow ? summaryRow.granted_hours : 0),
        totalHours: Number(totalAll ? totalAll.total : 0),
        withheldCount: Number(summaryRow ? summaryRow.withheld_count : 0),
        recordCount: Number(summaryRow ? summaryRow.record_count : 0),
      },
      items: rows.map((r) => ({
        id: r.id,
        activityId: r.activity_id,
        title: r.title,
        type: r.type,
        organizationName: r.organization_name,
        location: r.location,
        startTime: r.start_time,
        endTime: r.end_time,
        checkinAt: r.checkin_at,
        checkoutAt: r.checkout_at,
        source: r.source,
        rawMinutes: r.raw_minutes,
        plannedMinutes: r.planned_minutes,
        hours: Number(r.hours),
        status: r.status,
        anomaly: !!r.anomaly_flag,
        anomalyReason: r.anomaly_reason,
        remark: r.remark,
        ruleSnapshot: r.rule_snapshot,
        appealStatus: r.appeal_status,
        appealNo: r.appeal_no,
      })),
    };
  });

  // 按学期汇总（S22：切换学期后汇总值随之变化）
  router.get('/api/work-hours/by-semester', async (ctx) => {
    const semesters = await query('SELECT * FROM semesters ORDER BY start_date DESC');
    const rows = await query(
      `SELECT a.start_time, w.hours, w.status FROM work_hours w
         JOIN activities a ON a.id = w.activity_id
        WHERE w.user_id = ? AND w.status IN ${GRANTED_STATUS}`,
      [ctx.user.id],
    );
    const list = semesters.map((s) => {
      const start = `${s.start_date} 00:00:00`;
      const end = `${s.end_date} 23:59:59`;
      const hours = rows
        .filter((r) => String(r.start_time) >= start && String(r.start_time) <= end)
        .reduce((sum, r) => sum + Number(r.hours), 0);
      return {
        id: s.id,
        name: s.name,
        displayName: s.display_name,
        startDate: s.start_date,
        endDate: s.end_date,
        isCurrent: !!s.is_current,
        hours: Math.round(hours * 10) / 10,
      };
    });
    const total = Math.round(list.reduce((s, x) => s + x.hours, 0) * 10) / 10;
    return { items: list, total };
  });

  // 单条工时详情（申诉页引用）
  router.get('/api/work-hours/:id', async (ctx) => {
    const row = await queryOne(
      `SELECT w.*, a.title, a.start_time, a.end_time, a.location, a.unit_hours
         FROM work_hours w JOIN activities a ON a.id = w.activity_id
        WHERE w.id = ? AND w.user_id = ?`,
      [Number(ctx.params.id), ctx.user.id],
    );
    assert(row, 404, '工时记录不存在');
    return row;
  });
};