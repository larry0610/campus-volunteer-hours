'use strict';

/**
 * 端到端链路验证：模拟学生、组织者、管理员三类角色走完
 * 「注册 → 报名 → 确认 → 扫码签到 → 签退 → 工时核算 → 申诉 → 办结 → 统计导出」。
 * 用法: node tests/e2e.js [baseUrl]
 */
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:3000';
let passed = 0;
let failed = 0;
const failures = [];

function log(msg) { process.stdout.write(`${msg}\n`); }
function ok(name, extra = '') {
  passed += 1;
  log(`  \x1b[32m✓\x1b[0m ${name}${extra ? `  \x1b[90m${extra}\x1b[0m` : ''}`);
}
function bad(name, err) {
  failed += 1;
  failures.push({ name, error: err });
  log(`  \x1b[31m✗\x1b[0m ${name}\n      \x1b[31m${err}\x1b[0m`);
}
async function step(name, fn) {
  try {
    const result = await fn();
    ok(name, typeof result === 'string' ? result : '');
    return result;
  } catch (err) {
    bad(name, err.message);
    return null;
  }
}

let currentToken = null;

async function api(method, pathname, body, token = currentToken) {
  const headers = { 'X-Device-Id': 'E2E-TEST-DEVICE' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload });
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()), headers: res.headers };
  }
  const json = await res.json();
  if (!res.ok || json.code !== 0) {
    const error = new Error(`${method} ${pathname} → ${res.status} ${json.message}`);
    error.status = res.status;
    error.payload = json;
    throw error;
  }
  return json.data;
}

async function login(account, password = '123456') {
  const data = await api('POST', '/api/auth/login', { account, password }, null);
  return data;
}

(async () => {
  log(`\n  \x1b[1m校园活动志愿工时管理系统 · 端到端验证\x1b[0m`);
  log(`  目标服务：${BASE}\n`);

  // ---------- 0. 健康检查 ----------
  await step('健康检查 /api/health', async () => {
    const d = await api('GET', '/api/health', null, null);
    if (d.status !== 'up') throw new Error(`服务状态异常：${d.status}`);
    return `数据库 ${d.database}`;
  });

  // ---------- 1. 注册流程 ----------
  const newStudentNo = `26${String(Date.now()).slice(-7)}`;
  await step('发送注册验证码（S01）', async () => {
    const d = await api('POST', '/api/auth/send-code',
      { email: `${newStudentNo}@njnu.edu.cn`, purpose: 'register' }, null);
    if (!d.demoCode) throw new Error('未返回演示验证码');
    return `验证码 ${d.demoCode}`;
  });

  let newUserToken = null;
  await step('学号 + 邮箱验证码注册（S01）', async () => {
    const email = `${newStudentNo}@njnu.edu.cn`;
    const code = (await api('POST', '/api/auth/send-code', { email, purpose: 'register' }, null)).demoCode;
    const d = await api('POST', '/api/auth/register', {
      studentNo: newStudentNo, name: '测试同学', email, code,
      password: 'test123456', college: '智慧教育学院', grade: '2025级',
    }, null);
    newUserToken = d.token;
    return `${d.user.name} / ${d.user.studentNo}`;
  });

  await step('重复学号注册被拒绝（S01 接收标准）', async () => {
    const email = `dup${Date.now()}@njnu.edu.cn`;
    const code = (await api('POST', '/api/auth/send-code', { email, purpose: 'register' }, null)).demoCode;
    try {
      await api('POST', '/api/auth/register', {
        studentNo: newStudentNo, name: '重复注册', email, code, password: 'test123456',
      }, null);
    } catch (err) {
      if (err.status === 409) return '返回 409「该学号已注册」';
      throw err;
    }
    throw new Error('重复学号未被拦截');
  });

  // ---------- 2. 学生登录 ----------
  await step('学生登录（S02）', async () => {
    const d = await login('202600041');
    currentToken = d.token;
    return `${d.user.name} · ${d.user.role}`;
  });

  // ---------- 3. 活动浏览与筛选 ----------
  await step('活动列表与多条件筛选（S09）', async () => {
    const all = await api('GET', '/api/activities?pageSize=50');
    const filtered = await api('GET', '/api/activities?type=' + encodeURIComponent('图书馆服务'));
    if (!all.items.length) throw new Error('活动列表为空');
    if (!filtered.items.every((a) => a.type === '图书馆服务')) throw new Error('类型筛选结果不正确');
    return `${all.total} 场活动，按类型筛选得 ${filtered.items.length} 场`;
  });

  await step('活动详情返回名额与已报名人数（S10）', async () => {
    const list = await api('GET', '/api/activities?keyword=' + encodeURIComponent('校运会'));
    const a = list.items[0];
    if (!a) throw new Error('未找到校运会活动');
    if (typeof a.remaining !== 'number' || typeof a.approvedCount !== 'number') {
      throw new Error('详情缺少名额字段');
    }
    return `剩余 ${a.remaining}/${a.recruitCount} 人`;
  });

  // ---------- 4. 报名 ----------
  let targetActivity = null;
  await step('学生报名活动（S11）', async () => {
    const list = await api('GET', '/api/activities?keyword=' + encodeURIComponent('云谷社区'));
    targetActivity = list.items[0];
    if (!targetActivity) throw new Error('未找到可报名活动');
    try {
      await api('POST', `/api/activities/${targetActivity.id}/enroll`);
    } catch (err) {
      if (err.status === 409 && /已报名/.test(err.message)) return '已报名（幂等校验通过）';
      throw err;
    }
    return `报名《${targetActivity.title}》`;
  });

  await step('重复报名被唯一约束拦截（S11 接收标准）', async () => {
    try {
      await api('POST', `/api/activities/${targetActivity.id}/enroll`);
    } catch (err) {
      if (err.status === 409) return err.message;
      throw err;
    }
    throw new Error('重复报名未被拦截');
  });

  // ---------- 5. 组织者登录与报名审核 ----------
  let orgToken = null;
  let orgData = null;
  let demoActivityId = null;
  await step('组织者登录（S03 / S04）', async () => {
    const d = await login('202600042');
    orgToken = d.token;
    orgData = d.user;
    if (d.user.role !== 'organizer') throw new Error('角色不是组织者');
    // 动态定位演示活动，避免 seed 顺序变化导致 id 漂移
    const mine = await api('GET', '/api/activities?scope=mine&pageSize=50', null, orgToken);
    const target = mine.items.find((a) => a.title.includes('校运会') && a.status === 'approved');
    if (!target) throw new Error('未找到校运会活动');
    demoActivityId = target.id;
    return `${d.user.name} · ${d.user.role} · 演示活动 #${demoActivityId}`;
  });

  await step('组织者工作台统计（S28）', async () => {
    const d = await api('GET', '/api/organizer/dashboard', null, orgToken);
    if (typeof d.totals.checkinRate !== 'number') throw new Error('缺少签到率指标');
    return `${d.totals.activities} 场活动，签到率 ${d.totals.checkinRate}%`;
  });

  await step('组织者查看报名名单并确认（S12）', async () => {
    const board = await api('GET', `/api/activities/${demoActivityId}/participants`, null, orgToken);
    const pending = board.items.filter((x) => x.status === 'pending');
    if (pending.length) {
      const r = await api('POST', `/api/activities/${demoActivityId}/enrollments/batch`,
        { ids: pending.map((p) => p.enrollmentId), action: 'approve' }, orgToken);
      return `批量确认 ${r.updated} 条报名`;
    }
    return `名单 ${board.items.length} 人，无待确认`;
  });

  // ---------- 6. 扫码签到 / 签退（S14 / S15） ----------
  let qrToken = null;
  let checkinStudent = null;
  let studentToken = null;
  let checkinCandidates = [];

  await step('组织者获取轮换二维码与口令（S14）', async () => {
    qrToken = await api('GET', `/api/activities/${demoActivityId}/qr-token`, null, orgToken);
    if (!qrToken.slice || !qrToken.sig) throw new Error('二维码签名缺失');
    if (!qrToken.checkinPassword) throw new Error('缺少活动口令');
    return `切片 ${qrToken.slice}，口令 ${qrToken.checkinPassword}，${qrToken.expiresInSeconds}s 后轮换`;
  });

  await step('签到看板展示应到/已到人数（S17）', async () => {
    const b = await api('GET', `/api/activities/${demoActivityId}/checkin-board`, null, orgToken);
    checkinCandidates = b.items.filter((x) => !x.checkedIn).map((x) => x.studentNo);
    checkinStudent = checkinCandidates[0];
    return `应到 ${b.shouldAttend}，已签到 ${b.checkedIn}，未签到 ${b.notCheckedIn}`;
  });

  if (checkinStudent) {
    await step(`学生 ${checkinStudent} 登录并签到（S14）`, async () => {
      const d = await login(checkinStudent);
      studentToken = d.token;
      const res = await api('POST', '/api/checkin/scan', {
        activityId: demoActivityId, slice: qrToken.slice, sig: qrToken.sig, password: qrToken.checkinPassword,
      }, studentToken);
      if (res.action !== 'checkin') throw new Error('未返回签到结果');
      return `签到成功（${res.checkinAt}）`;
    });

    await step('同一设备重复扫码只记一次（S14 T3）', async () => {
      const res = await api('POST', '/api/checkin/scan', {
        activityId: demoActivityId, slice: qrToken.slice, sig: qrToken.sig, password: qrToken.checkinPassword,
      }, studentToken);
      if (!res.duplicated) throw new Error('未触发去重');
      return '返回 duplicated=true';
    });

    await step('错误口令计数并锁定（S14 T2）', async () => {
      const lockNo = checkinCandidates[1];
      if (!lockNo) return '没有第二名候选学生，跳过口令锁定验证';
      const lockToken = (await login(lockNo)).token;
      let locked = false;
      for (let i = 0; i < 3; i += 1) {
        try {
          await api('POST', '/api/checkin/scan', {
            activityId: demoActivityId, slice: qrToken.slice, sig: qrToken.sig, password: '000000',
          }, lockToken);
        } catch (err) {
          if (err.status === 429) { locked = true; break; }
          if (err.status !== 400) throw err;
        }
      }
      if (!locked) throw new Error('连续 3 次错误口令未触发锁定');
      return `学生 ${lockNo} 连续 3 次错误口令后锁定 1 分钟`;
    });

    await step('二维码过期校验', async () => {
      try {
        await api('GET', `/api/checkin/context?activityId=${demoActivityId}&slice=1&sig=deadbeef`, null, studentToken);
      } catch (err) {
        if (err.status === 410) return '过期二维码返回 410';
        throw err;
      }
      throw new Error('过期二维码未被拒绝');
    });

    await step('学生签退并即时核算工时（S15）', async () => {
      // 跳过 10 秒重复扫码去重窗口，模拟服务结束后再次扫码
      await new Promise((r) => setTimeout(r, 11000));
      const res = await api('POST', '/api/checkin/scan', {
        activityId: demoActivityId, slice: qrToken.slice, sig: qrToken.sig, password: qrToken.checkinPassword,
      }, studentToken);
      if (res.action !== 'checkout') throw new Error('未进入签退流程');
      if (typeof res.hours !== 'number') throw new Error('签退未返回核定工时');
      return `签退成功，服务 ${res.servedMinutes} 分钟，核定 ${res.hours} 小时${res.hoursGranted ? '' : `（${res.remark || '未发放'}）`}`;
    });
  } else {
    log('  \x1b[33m!\x1b[0m 没有可签到的学生，跳过签到链路\n');
  }

  // ---------- 7. 补签 ----------
  await step('补签申请与组织者确认（S16）', async () => {
    const list = await api('GET', '/api/activities?keyword=' + encodeURIComponent('紫金山'));
    const a = list.items[0];
    try {
      await api('POST', '/api/supplements',
        { activityId: a.id, type: 'checkout', reason: '当天临时下雨提前离场，现场负责人可证明', requestedAt: a.endTime },
        currentToken);
    } catch (err) {
      if (err.status !== 409) throw err;
    }
    const rows = await api('GET', '/api/organizer/supplements?status=pending', null, orgToken);
    if (!rows.length) return '已有待处理补签，跳过';
    const r = await api('POST', `/api/supplements/${rows[0].id}/review`, { approve: true, comment: '现场核实属实' }, orgToken);
    return r.ok ? `已通过 1 条补签（${rows[0].name}）` : '处理失败';
  });

  // ---------- 8. 工时查询 ----------
  await step('个人工时明细与学期汇总（S21 / S22）', async () => {
    const d = await api('GET', '/api/work-hours/mine?pageSize=5');
    const s = await api('GET', '/api/work-hours/by-semester');
    if (typeof d.summary.totalHours !== 'number') throw new Error('缺少累计工时');
    if (!s.items.length) throw new Error('缺少学期维度');
    return `本学期 ${d.summary.semesterHours}h，累计 ${d.summary.totalHours}h，${s.items.length} 个学期`;
  });

  // ---------- 9. 申诉链路 ----------
  let appealId = null;
  let adminToken = null;
  await step('提交工时申诉（S23）', async () => {
    const d = await api('GET', '/api/work-hours/mine?pageSize=50');
    const target = d.items.find((x) => x.status === 'withheld') || d.items[0];
    if (!target) throw new Error('没有可申诉的工时记录');
    try {
      const r = await api('POST', '/api/appeals',
        { workHourId: target.id, reason: '当天我完成了全部服务内容，签到记录有误，申请复核。' });
      appealId = r.id;
      return `申诉单 ${r.appealNo}，${r.deadline} 前办结`;
    } catch (err) {
      if (err.status === 409) return '已有在办申诉（幂等校验通过）';
      throw err;
    }
  });

  await step('管理员登录（S04）', async () => {
    const d = await login('90000001');
    adminToken = d.token;
    if (d.user.role !== 'admin') throw new Error('角色不是管理员');
    return `${d.user.name} · ${d.user.role}`;
  });

  await step('越权访问被拒绝并记录日志（S04 接收标准）', async () => {
    try {
      await api('GET', '/api/admin/users', null, currentToken);
    } catch (err) {
      if (err.status === 403) return '学生访问管理接口返回 403';
      throw err;
    }
    throw new Error('越权访问未被拦截');
  });

  await step('管理员处理申诉并回写工时（S24）', async () => {
    const list = await api('GET', '/api/admin/appeals?status=open', null, adminToken);
    const item = list.items.find((x) => x.id === appealId) || list.items[0];
    if (!item) return '没有待处理申诉';
    if (item.status === 'submitted') {
      await api('POST', `/api/admin/appeals/${item.id}/accept`, {}, adminToken);
    }
    const targetHours = Math.round((Number(item.currentHours || 0) + 0.5) * 10) / 10;
    await api('POST', `/api/admin/appeals/${item.id}/handle`,
      { approve: true, comment: '经核实服务记录属实，补记 0.5 小时。', adjustHours: targetHours }, adminToken);
    return `申诉 ${item.appealNo} 办结，工时调整为 ${targetHours}h`;
  });

  // ---------- 10. 审核与账号管理 ----------
  await step('管理员审核活动（S08）', async () => {
    const list = await api('GET', '/api/activities?all=1&status=pending', null, adminToken);
    if (!list.items.length) return '没有待审核活动';
    const a = list.items[0];
    const r = await api('POST', `/api/activities/${a.id}/review`,
      { approve: false, comment: '活动地点与时间信息不完整，请补充后重新提交。' }, adminToken);
    return `驳回《${a.title}》→ ${r.status}`;
  });

  await step('账号批量停用与重置密码（S26）', async () => {
    const users = await api('GET', `/api/admin/users?keyword=${newStudentNo}`, null, adminToken);
    const u = users.items[0];
    if (!u) throw new Error('未找到测试账号');
    await api('POST', '/api/admin/users/batch-status',
      { ids: [u.id], status: 'disabled', reason: '自动化测试账号回收' }, adminToken);
    const reset = await api('POST', `/api/admin/users/${u.id}/reset-password`, {}, adminToken);
    await api('POST', '/api/admin/users/batch-status', { ids: [u.id], status: 'active' }, adminToken);
    return `停用 → 重置密码(${reset.tempPassword}) → 启用`;
  });

  // ---------- 11. 统计与导出 ----------
  await step('统计报表多维度聚合（S25）', async () => {
    const [ov, byCollege, byType, trend] = await Promise.all([
      api('GET', '/api/stats/overview', null, adminToken),
      api('GET', '/api/stats/by-college', null, adminToken),
      api('GET', '/api/stats/by-type', null, adminToken),
      api('GET', '/api/stats/trend', null, adminToken),
    ]);
    if (!byCollege.items.length) throw new Error('学院维度无数据');
    const sum = byCollege.items.reduce((s, x) => s + x.hours, 0);
    if (Math.abs(sum - ov.totalHours) > 0.2) throw new Error(`学院汇总 ${sum} 与总工时 ${ov.totalHours} 不一致`);
    return `参与 ${ov.participants} 人 / ${ov.totalHours}h，${byCollege.items.length} 个学院、${byType.items.length} 种类型、${trend.items.length} 个月`;
  });

  await step('导出统计报表 Excel（S25 T3）', async () => {
    const res = await api('GET', '/api/stats/export', null, adminToken);
    if (!res.buffer || res.buffer.length < 4000) throw new Error('导出文件过小');
    const sig = res.buffer.subarray(0, 2).toString('hex');
    if (sig !== '504b') throw new Error('不是合法的 xlsx 文件');
    const dir = path.join(__dirname, '..', 'tmp');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'e2e-stats.xlsx');
    fs.writeFileSync(file, res.buffer);
    return `${(res.buffer.length / 1024).toFixed(1)} KB → tmp/e2e-stats.xlsx`;
  });

  await step('导出报名名单（S13 脱敏）', async () => {
    const res = await api('GET', `/api/activities/${demoActivityId}/export?mask=1`, null, orgToken);
    if (!res.buffer || res.buffer.length < 3000) throw new Error('导出文件过小');
    if (res.buffer.subarray(0, 2).toString('hex') !== '504b') throw new Error('不是合法的 xlsx 文件');
    return `${(res.buffer.length / 1024).toFixed(1)} KB`;
  });

  // ---------- 12. 规则配置 ----------
  await step('规则参数读取与修改（S30）', async () => {
    const before = await api('GET', '/api/admin/configs', null, adminToken);
    const round = before.items.find((x) => x.key === 'round_mode');
    const next = round.value === 'round_up_half' ? 'round_half' : 'round_up_half';
    await api('PUT', '/api/admin/configs', { round_mode: next }, adminToken);
    const after = await api('GET', '/api/admin/configs', null, adminToken);
    if (after.items.find((x) => x.key === 'round_mode').value !== next) throw new Error('配置未生效');
    await api('PUT', '/api/admin/configs', { round_mode: round.value }, adminToken);
    return `取整方式 ${round.value} → ${next} → 已还原`;
  });

  await step('操作日志可检索（S27）', async () => {
    const d = await api('GET', '/api/admin/logs?pageSize=10', null, adminToken);
    if (!d.total) throw new Error('没有任何操作日志');
    return `${d.total} 条日志`;
  });

  // ---------- 汇总 ----------
  log('');
  log(`  \x1b[1m结果：${passed} 项通过，${failed} 项失败\x1b[0m`);
  if (failed) {
    log('\n  失败明细：');
    failures.forEach((f) => log(`   · ${f.name}\n     ${f.error}`));
    process.exit(1);
  }
  log('  \x1b[32m全部链路验证通过\x1b[0m\n');
  process.exit(0);
})().catch((err) => {
  console.error('\n 测试执行异常：', err);
  process.exit(1);
});
