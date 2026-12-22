'use strict';

const crypto = require('crypto');
const { query, queryOne } = require('../db');
const { parseTime, toSqlTime } = require('../utils');

const ROTATE_SECONDS = 60;

/** 当前二维码时间片；每 60 秒轮换一次（S14） */
function currentSlice(seconds = ROTATE_SECONDS, now = Date.now()) {
  return Math.floor(now / 1000 / seconds);
}

function signSlice(activity, slice) {
  return crypto
    .createHmac('sha256', activity.checkin_secret)
    .update(`${activity.id}:${slice}`)
    .digest('hex')
    .slice(0, 16);
}

function verifySlice(activity, slice, sig) {
  if (!slice || !sig) return false;
  // 允许当前与上一时间片，容忍扫码到提交之间的网络延迟
  const now = currentSlice();
  return [now, now - 1].some((s) => String(s) === String(slice) && signSlice(activity, s) === String(sig));
}

function buildCheckinUrl(baseUrl, activity, slice, sig) {
  // 使用 hash 路由，静态服务回退到 SPA 后仍能正确解析参数
  return `${baseUrl}/#/checkin?activityId=${activity.id}&slice=${slice}&sig=${sig}`;
}

/** 计算活动对外的"可感知状态"（不回写数据库） */
function deriveActivityState(activity, now = new Date()) {
  const enrollStart = parseTime(activity.enroll_start);
  const enrollEnd = parseTime(activity.enroll_end);
  const start = parseTime(activity.start_time);
  const end = parseTime(activity.end_time);
  const checkinOpen = parseTime(activity.checkin_open);
  const checkinClose = parseTime(activity.checkin_close);

  return {
    enrollOpen: !!(enrollStart && enrollEnd && now >= enrollStart && now <= enrollEnd),
    serviceOngoing: !!(start && end && now >= start && now <= end),
    checkinOpen: !!(checkinOpen && checkinClose && now >= checkinOpen && now <= checkinClose),
    ended: !!(end && now > end),
    enrollStatus: (() => {
      if (!enrollStart || !enrollEnd) return 'closed';
      if (now < enrollStart) return 'not_started';
      if (now > enrollEnd) return 'closed';
      return 'open';
    })(),
    checkinStatus: (() => {
      if (!checkinOpen || !checkinClose) return 'closed';
      if (now < checkinOpen) return 'not_started';
      if (now > checkinClose) return 'closed';
      return 'open';
    })(),
  };
}

/** 活动结束后推进为 finished 并触发工时结算（定时任务每 30 秒一次） */
async function tickActivityStatuses() {
  const rows = await query(
    `SELECT id FROM activities
      WHERE status = 'approved' AND end_time < DATE_ADD(NOW(), INTERVAL 10 MINUTE)`,
  );
  for (const r of rows) {
    // 只有在签到截止后才结算，避免签到/签退过程中反复重算
    const activity = await queryOne('SELECT * FROM activities WHERE id = ?', [r.id]);
    if (!activity) continue;
    const close = parseTime(activity.checkin_close);
    const end = parseTime(activity.end_time);
    const settleAt = close && end ? new Date(Math.max(close, end)) : end;
    if (settleAt && settleAt <= new Date()) {
      const { settleActivity } = require('./hours');
      await settleActivity(activity.id);
      if (activity.status !== 'finished') {
        await query("UPDATE activities SET status='finished', updated_at=NOW() WHERE id=?", [activity.id]);
      }
    }
  }
}

/** 报名是否允许（用于报名接口与前端按钮态双重校验） */
function assertEnrollable(activity) {
  const state = deriveActivityState(activity);
  if (activity.status !== 'approved') return { ok: false, msg: '活动尚未通过审核或已下架' };
  if (state.ended) return { ok: false, msg: '活动已结束' };
  if (!state.enrollOpen) {
    return { ok: false, msg: state.enrollStatus === 'not_started' ? '报名尚未开始' : '报名已截止' };
  }
  return { ok: true, msg: '' };
}

function randomCheckinPassword() {
  let s = '';
  for (let i = 0; i < 6; i += 1) s += crypto.randomInt(0, 10);
  return s;
}

module.exports = {
  ROTATE_SECONDS,
  currentSlice,
  signSlice,
  verifySlice,
  buildCheckinUrl,
  deriveActivityState,
  tickActivityStatuses,
  assertEnrollable,
  randomCheckinPassword,
  toSqlTime,
};
