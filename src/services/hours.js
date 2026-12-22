'use strict';

const { query, queryOne, getRules } = require('../db');
const { minutesBetween, toSqlTime } = require('../utils');
const { notify } = require('./notify');

/** S15 T3：未签退提醒（同一活动同一天只提醒一次） */
async function remindNotCheckedOut(userId, activity) {
  try {
    const exists = await queryOne(
      `SELECT id FROM notifications
        WHERE user_id = ? AND type = 'checkout_reminder' AND content LIKE ?
          AND DATE(created_at) = CURDATE() LIMIT 1`,
      [userId, `%${activity.title}%`],
    );
    if (exists) return;
    await notify(userId, '你有一场活动未签退',
      `《${activity.title}》未检测到签退记录，本次工时暂不发放。如确已参加，可联系组织者补签或在「我的工时」发起申诉。`,
      'checkout_reminder');
  } catch (err) {
    console.error('[remind] 发送未签退提醒失败', err.message);
  }
}

const ROUND_MODE_LABEL = {
  round_up_half: '满 30 分钟计 0.5 小时',
  round_half: '四舍五入到 0.5 小时',
  round_down_half: '不足 30 分钟不计',
  round_hour: '按整小时向下取整',
};

/** 按规则把"实际服务分钟数"折算为工时（S18） */
function roundHours(minutes, mode = 'round_up_half') {
  const m = Math.max(0, Number(minutes) || 0);
  switch (mode) {
    case 'round_half':
      return Math.round((m / 30)) * 0.5;
    case 'round_down_half':
      return Math.floor(m / 30) * 0.5;
    case 'round_hour':
      return Math.floor(m / 60);
    case 'round_up_half':
    default:
      return Math.ceil(m / 30) * 0.5;
  }
}

function plannedMinutesOf(activity) {
  return Math.max(0, minutesBetween(activity.start_time, activity.end_time));
}

/**
 * 工时核算核心：给定活动 + 签到记录 + 规则，输出一条工时记录的完整判定。
 * 判定顺序：未签到 -> 未签退 -> 正常核算（取整 + 封顶 + 异常打标）。
 */
function evaluate(activity, checkin, rules) {
  const plannedMinutes = plannedMinutesOf(activity);
  const mode = rules.round_mode || 'round_up_half';
  const factor = Number(activity.unit_hours || 1);
  const overRatio = Number(rules.max_over_ratio || 0.2);
  const plannedHours = Math.round((plannedMinutes / 60) * factor * 10) / 10;

  const base = {
    planned_minutes: plannedMinutes,
    raw_minutes: 0,
    hours: 0,
    status: 'withheld',
    anomaly_flag: 0,
    anomaly_reason: null,
    remark: null,
    rule_snapshot: `取整=${ROUND_MODE_LABEL[mode] || mode}; 封顶=${plannedHours}h; 折算系数=${factor}`,
  };

  if (!checkin || !checkin.checkin_at) {
    return { ...base, remark: '未签到，不发放工时（S19）' };
  }

  const rawMinutes = minutesBetween(checkin.checkin_at, checkin.checkout_at);
  if (!checkin.checkout_at) {
    return { ...base, raw_minutes: 0, remark: '未签退，不发放工时（S19）' };
  }

  let hours = roundHours(rawMinutes, mode) * factor;
  let capped = false;
  if (plannedHours > 0 && hours > plannedHours) {
    hours = plannedHours;
    capped = true;
  }
  hours = Math.round(hours * 10) / 10;

  // 签到后立即签退等极端情形：实际时长不足一个计费单位，不发放工时
  if (hours <= 0) {
    return {
      ...base,
      raw_minutes: rawMinutes,
      status: 'withheld',
      remark: `实际服务 ${rawMinutes} 分钟，不足一个计费单位（当前规则：${ROUND_MODE_LABEL[mode] || mode}），本次不计工时`,
    };
  }

  const result = {
    ...base,
    raw_minutes: rawMinutes,
    hours,
    status: 'granted',
    remark: capped ? `超出活动规定时长，按封顶值 ${plannedHours}h 计` : null,
  };

  // S20 异常工时识别：实际服务时长超过活动规定时长一定比例
  if (plannedMinutes > 0 && rawMinutes > plannedMinutes * (1 + overRatio)) {
    result.anomaly_flag = 1;
    result.anomaly_reason = `实际服务 ${rawMinutes} 分钟，超出规定 ${plannedMinutes} 分钟的 ${Math.round(overRatio * 100)}%（触发线）`;
  }
  // 补签来源需要留痕
  if (checkin.source === 'supplement') {
    result.remark = [result.remark, '含补签记录'].filter(Boolean).join('；');
  }
  return result;
}

/**
 * 结算单个活动：为每条已通过的报名生成/更新工时记录。
 * 已被管理员"调整"过的记录、或存在未处理申诉的记录不覆盖。
 */
async function settleActivity(activityId, options = {}) {
  const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [activityId]);
  if (!activity) return { activityId, total: 0, granted: 0, withheld: 0, anomaly: 0 };

  const rules = await getRules(true);
  const enrollments = await query(
    `SELECT e.user_id, e.id AS enroll_id, c.id AS checkin_id, c.checkin_at, c.checkout_at, c.source
       FROM enrollments e
       LEFT JOIN checkins c ON c.activity_id = e.activity_id AND c.user_id = e.user_id
      WHERE e.activity_id = ? AND e.status = 'approved'`,
    [activityId],
  );

  let granted = 0;
  let withheld = 0;
  let anomaly = 0;

  for (const row of enrollments) {
    const evaluation = evaluate(activity, row.checkin_id ? row : null, rules);
    const existing = await queryOne(
      'SELECT * FROM work_hours WHERE user_id = ? AND activity_id = ?',
      [row.user_id, activityId],
    );

    const pendingAppeal = await queryOne(
      `SELECT id FROM appeals WHERE work_hour_id = ? AND status IN ('submitted','processing') LIMIT 1`,
      existing ? [existing.id] : [0],
    );
    if (existing && (existing.status === 'adjusted' || pendingAppeal)) continue;

    const payload = {
      user_id: row.user_id,
      activity_id: activityId,
      checkin_id: row.checkin_id || null,
      planned_minutes: evaluation.planned_minutes,
      raw_minutes: evaluation.raw_minutes,
      hours: evaluation.hours,
      rule_snapshot: evaluation.rule_snapshot,
      status: evaluation.status,
      anomaly_flag: evaluation.anomaly_flag,
      anomaly_reason: evaluation.anomaly_reason,
      remark: evaluation.remark,
      granted_at: evaluation.status === 'granted' ? toSqlTime() : null,
    };

    if (evaluation.status === 'granted') granted += 1; else withheld += 1;
    if (evaluation.anomaly_flag) anomaly += 1;

    // 已签到但未签退：结算后提醒学生补签或申诉
    if (evaluation.status === 'withheld' && row.checkin_id && !row.checkout_at) {
      await remindNotCheckedOut(row.user_id, activity);
    }

    if (existing) {
      await query(
        `UPDATE work_hours SET checkin_id=?, planned_minutes=?, raw_minutes=?, hours=?, rule_snapshot=?,
                status=?, anomaly_flag=?, anomaly_reason=?, remark=?, granted_at=?, updated_at=NOW()
          WHERE id = ?`,
        [payload.checkin_id, payload.planned_minutes, payload.raw_minutes, payload.hours,
          payload.rule_snapshot, payload.status, payload.anomaly_flag, payload.anomaly_reason,
          payload.remark, payload.granted_at, existing.id],
      );
    } else {
      await query(
        `INSERT INTO work_hours (user_id, activity_id, checkin_id, planned_minutes, raw_minutes, hours,
                rule_snapshot, status, anomaly_flag, anomaly_reason, remark, granted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [payload.user_id, payload.activity_id, payload.checkin_id, payload.planned_minutes,
          payload.raw_minutes, payload.hours, payload.rule_snapshot, payload.status,
          payload.anomaly_flag, payload.anomaly_reason, payload.remark, payload.granted_at],
      );
    }
  }

  return { activityId, total: enrollments.length, granted, withheld, anomaly };
}

/** 单条重算（补签通过、申诉回写后调用） */
async function recalcOne(userId, activityId) {
  const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [activityId]);
  if (!activity) return null;
  const checkin = await queryOne(
    'SELECT * FROM checkins WHERE activity_id = ? AND user_id = ?',
    [activityId, userId],
  );
  const rules = await getRules(true);
  const evaluation = evaluate(activity, checkin, rules);

  const existing = await queryOne(
    'SELECT id FROM work_hours WHERE user_id = ? AND activity_id = ?',
    [userId, activityId],
  );
  if (existing) {
    await query(
      `UPDATE work_hours SET checkin_id=?, planned_minutes=?, raw_minutes=?, hours=?, rule_snapshot=?,
              status=?, anomaly_flag=?, anomaly_reason=?, remark=?, granted_at=?, updated_at=NOW()
        WHERE id = ?`,
      [checkin ? checkin.id : null, evaluation.planned_minutes, evaluation.raw_minutes,
        evaluation.hours, evaluation.rule_snapshot, evaluation.status, evaluation.anomaly_flag,
        evaluation.anomaly_reason, evaluation.remark,
        evaluation.status === 'granted' ? toSqlTime() : null, existing.id],
    );
  } else {
    await query(
      `INSERT INTO work_hours (user_id, activity_id, checkin_id, planned_minutes, raw_minutes, hours,
              rule_snapshot, status, anomaly_flag, anomaly_reason, remark, granted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, activityId, checkin ? checkin.id : null, evaluation.planned_minutes,
        evaluation.raw_minutes, evaluation.hours, evaluation.rule_snapshot, evaluation.status,
        evaluation.anomaly_flag, evaluation.anomaly_reason, evaluation.remark,
        evaluation.status === 'granted' ? toSqlTime() : null],
    );
  }
  return evaluation;
}

/** 半小时取整的展示帮助 */
function formatHours(h) {
  const n = Number(h || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

module.exports = {
  roundHours,
  evaluate,
  settleActivity,
  recalcOne,
  plannedMinutesOf,
  formatHours,
  ROUND_MODE_LABEL,
};
