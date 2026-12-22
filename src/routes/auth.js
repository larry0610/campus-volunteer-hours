'use strict';

const config = require('../../config');
const { query, queryOne, getRules } = require('../db');
const {
  hashPassword, verifyPassword, createToken, buildCookie, clearCookie,
  assertNotLocked, lockRemainingSeconds, lockedUntilFromNow, MAX_LOGIN_FAIL,
} = require('../auth');
const { HttpError, assert, ok, randomCode, toSqlTime, parseTime } = require('../utils');
const { logAction } = require('../services/audit');
const { notify } = require('../services/notify');

const EMAIL_DOMAINS = (process.env.ALLOWED_EMAIL_DOMAINS || 'njnu.edu.cn,email.njnu.edu.cn')
  .split(',').map((s) => s.trim()).filter(Boolean);

function validStudentNo(no) {
  return /^\d{6,14}$/.test(String(no || ''));
}

function validEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return false;
  if (config.demoMode && process.env.STRICT_EMAIL !== '1') return true;
  return EMAIL_DOMAINS.some((d) => value.endsWith(`@${d}`) || value.endsWith(`.${d}`));
}

function validPassword(pwd) {
  return typeof pwd === 'string' && pwd.length >= 6 && pwd.length <= 32;
}

async function issueCode(email, purpose) {
  const code = randomCode(6);
  const expires = new Date(Date.now() + 10 * 60 * 1000);
  await query(
    'INSERT INTO email_codes (email, code, purpose, expires_at) VALUES (?, ?, ?, ?)',
    [String(email).toLowerCase(), code, purpose, toSqlTime(expires)],
  );
  return code;
}

async function consumeCode(email, purpose, code) {
  const row = await queryOne(
    `SELECT * FROM email_codes
      WHERE email = ? AND purpose = ? AND code = ? AND used = 0 AND expires_at > NOW()
      ORDER BY id DESC LIMIT 1`,
    [String(email).toLowerCase(), purpose, String(code || '')],
  );
  if (!row) return false;
  await query('UPDATE email_codes SET used = 1 WHERE id = ?', [row.id]);
  return true;
}

function publicUser(user) {
  return {
    id: user.id,
    studentNo: user.student_no,
    name: user.name,
    email: user.email,
    role: user.role,
    college: user.college,
    grade: user.grade,
    phone: user.phone,
    status: user.status,
    mustChangePassword: !!user.must_change_password,
    lastLoginAt: user.last_login_at,
  };
}

function setLoginCookie(ctx, user) {
  const token = createToken({ uid: user.id, role: user.role });
  ctx.res.setHeader('Set-Cookie', buildCookie('cv_token', token, config.sessionTtlSeconds));
  return token;
}

module.exports = function registerAuthRoutes(router) {
  // 发送邮箱验证码（S01 / S02）
  router.post('/api/auth/send-code', async (ctx) => {
    const { email, purpose = 'register' } = ctx.body;
    assert(validEmail(email), 400, '请填写有效的校园邮箱（如 xxx@njnu.edu.cn）');
    assert(['register', 'reset'].includes(purpose), 400, '验证码用途不合法');

    if (purpose === 'register') {
      const exists = await queryOne('SELECT id FROM users WHERE email = ?', [String(email).toLowerCase()]);
      assert(!exists, 409, '该邮箱已被注册，请直接登录');
    } else {
      const exists = await queryOne('SELECT id FROM users WHERE email = ?', [String(email).toLowerCase()]);
      assert(exists, 404, '该邮箱未注册');
    }

    const code = await issueCode(email, purpose);
    return {
      sent: true,
      email,
      purpose,
      // 演示环境直接回显验证码，生产环境接入邮件服务后不再返回
      demoCode: config.demoMode ? code : undefined,
      expiresIn: 600,
    };
  }, { auth: false });

  // 注册（S01：学号 + 校园邮箱）
  router.post('/api/auth/register', async (ctx) => {
    const body = ctx.body || {};
    const studentNo = String(body.studentNo || '').trim();
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    assert(validStudentNo(studentNo), 400, '学号格式不正确（应为 6—14 位数字）');
    assert(name.length >= 2 && name.length <= 20, 400, '请填写真实姓名（2—20 个字符）');
    assert(validEmail(email), 400, '请使用校园邮箱注册');
    assert(validPassword(password), 400, '密码长度需为 6—32 位');

    const byNo = await queryOne('SELECT id FROM users WHERE student_no = ?', [studentNo]);
    assert(!byNo, 409, '该学号已注册');
    const byEmail = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
    assert(!byEmail, 409, '该邮箱已注册');

    const codeOk = await consumeCode(email, 'register', body.code);
    assert(codeOk, 400, '验证码错误或已过期');

    const result = await query(
      `INSERT INTO users (student_no, name, email, password_hash, role, college, grade, phone, email_verified)
       VALUES (?, ?, ?, ?, 'student', ?, ?, ?, 1)`,
      [studentNo, name, email, hashPassword(password),
        body.college || null, body.grade || null, body.phone || null],
    );
    const userId = result.insertId;
    const user = await queryOne('SELECT * FROM users WHERE id = ?', [userId]);
    ctx.user = user;
    await logAction(ctx, 'user.register', 'user', userId, null, { studentNo, email });
    await notify(userId, '欢迎加入志愿工时平台', '账号注册成功。完成一次活动报名与签到后，工时将自动计入个人档案。', 'system');

    const token = setLoginCookie(ctx, user);
    return { token, user: publicUser(user) };
  }, { auth: false });

  // 登录（S02）
  router.post('/api/auth/login', async (ctx) => {
    const account = String((ctx.body && (ctx.body.account || ctx.body.studentNo)) || '').trim();
    const password = String((ctx.body && ctx.body.password) || '');
    assert(account && password, 400, '请输入账号与密码');

    const user = await queryOne(
      'SELECT * FROM users WHERE student_no = ? OR email = ? LIMIT 1',
      [account, account.toLowerCase()],
    );

    if (!user) {
      await logAction(ctx, 'auth.login_failed', 'user', null, null, { account, reason: '账号不存在' });
      throw new HttpError(401, '账号或密码错误');
    }

    assertNotLocked(user);

    if (user.status === 'disabled') {
      throw new HttpError(403, '账号已停用，请联系校团委管理员');
    }

    if (!verifyPassword(password, user.password_hash)) {
      const failCount = Number(user.fail_count || 0) + 1;
      if (failCount >= MAX_LOGIN_FAIL) {
        await query('UPDATE users SET fail_count = 0, locked_until = ? WHERE id = ?',
          [lockedUntilFromNow(), user.id]);
        await logAction(ctx, 'auth.account_locked', 'user', user.id, null, { failCount });
        throw new HttpError(423, `密码连续错误 ${MAX_LOGIN_FAIL} 次，账号已锁定 15 分钟`);
      }
      await query('UPDATE users SET fail_count = ? WHERE id = ?', [failCount, user.id]);
      const remain = MAX_LOGIN_FAIL - failCount;
      await logAction(ctx, 'auth.login_failed', 'user', user.id, null, { failCount });
      throw new HttpError(401, `账号或密码错误，还可尝试 ${remain} 次`);
    }

    await query('UPDATE users SET fail_count = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?',
      [user.id]);
    const fresh = await queryOne('SELECT * FROM users WHERE id = ?', [user.id]);
    ctx.user = fresh;
    await logAction(ctx, 'auth.login', 'user', user.id, null, { account });
    const token = setLoginCookie(ctx, fresh);
    return { token, user: publicUser(fresh) };
  }, { auth: false });

  // 退出登录
  router.post('/api/auth/logout', async (ctx) => {
    await logAction(ctx, 'auth.logout', 'user', ctx.user.id);
    ctx.res.setHeader('Set-Cookie', clearCookie('cv_token'));
    return { ok: true };
  }, { auth: 'optional' });

  // 当前用户
  router.get('/api/auth/me', async (ctx) => {
    if (!ctx.user) {
      // 未登录时返回空用户，便于前端在启动时判断登录态（不返回 401）
      return { user: null, unreadNotifications: 0, organizerApplication: null };
    }
    const unread = await queryOne(
      'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0', [ctx.user.id],
    );
    const organizerApplication = await queryOne(
      `SELECT status, organization_name, review_comment, created_at
         FROM organizer_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [ctx.user.id],
    );
    return {
      user: publicUser(ctx.user),
      unreadNotifications: unread ? unread.n : 0,
      organizerApplication,
    };
  }, { auth: 'optional' });

  // 修改密码
  router.post('/api/auth/change-password', async (ctx) => {
    const { oldPassword, newPassword } = ctx.body || {};
    assert(validPassword(newPassword), 400, '新密码长度需为 6—32 位');
    const user = await queryOne('SELECT * FROM users WHERE id = ?', [ctx.user.id]);
    if (!user.must_change_password) {
      assert(verifyPassword(String(oldPassword || ''), user.password_hash), 400, '原密码不正确');
    }
    await query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
      [hashPassword(newPassword), user.id]);
    await logAction(ctx, 'user.change_password', 'user', user.id);
    return { ok: true };
  });

  // 忘记密码：发送重置码（S02）
  router.post('/api/auth/forgot', async (ctx) => {
    const email = String((ctx.body && ctx.body.email) || '').trim().toLowerCase();
    assert(validEmail(email), 400, '请填写注册时使用的校园邮箱');
    const user = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
    assert(user, 404, '该邮箱未注册');
    const code = await issueCode(email, 'reset');
    await logAction(ctx, 'auth.forgot_password', 'user', user.id);
    return { sent: true, demoCode: config.demoMode ? code : undefined, expiresIn: 600 };
  }, { auth: false });

  // 重置密码
  router.post('/api/auth/reset', async (ctx) => {
    const { email, code, newPassword } = ctx.body || {};
    assert(validEmail(email), 400, '邮箱格式不正确');
    assert(validPassword(newPassword), 400, '密码长度需为 6—32 位');
    const okCode = await consumeCode(email, 'reset', code);
    assert(okCode, 400, '验证码错误或已过期');
    const user = await queryOne('SELECT * FROM users WHERE email = ?', [String(email).toLowerCase()]);
    assert(user, 404, '该邮箱未注册');
    await query('UPDATE users SET password_hash = ?, fail_count = 0, locked_until = NULL WHERE id = ?',
      [hashPassword(newPassword), user.id]);
    await logAction(ctx, 'auth.reset_password', 'user', user.id);
    return { ok: true };
  }, { auth: false });

  // 个人资料维护（S05）
  router.put('/api/profile', async (ctx) => {
    const { college, grade, phone, name } = ctx.body || {};
    const user = ctx.user;
    const before = { college: user.college, grade: user.grade, phone: user.phone, name: user.name };
    const nextCollege = college !== undefined ? college : user.college;
    const nextGrade = grade !== undefined ? grade : user.grade;
    const nextPhone = phone !== undefined ? phone : user.phone;
    const nextName = name !== undefined && name !== '' ? name : user.name;

    assert(String(nextName).length >= 2, 400, '姓名至少 2 个字符');
    if (nextPhone) assert(/^1\d{10}$/.test(String(nextPhone)), 400, '手机号格式不正确');

    await query(
      'UPDATE users SET name = ?, college = ?, grade = ?, phone = ? WHERE id = ?',
      [nextName, nextCollege || null, nextGrade || null, nextPhone || null, user.id],
    );
    await logAction(ctx, 'user.update_profile', 'user', user.id, before,
      { college: nextCollege, grade: nextGrade, phone: nextPhone, name: nextName });
    const fresh = await queryOne('SELECT * FROM users WHERE id = ?', [user.id]);
    return { user: publicUser(fresh) };
  });

  // 申请活动发布权限（S03）
  router.post('/api/organizer/apply', async (ctx) => {
    const { organizationName, college, reason } = ctx.body || {};
    assert(organizationName && String(organizationName).trim().length >= 2, 400, '请填写社团或组织名称');
    if (ctx.user.role !== 'student') throw new HttpError(400, '当前角色无需申请发布权限');

    const pending = await queryOne(
      "SELECT id FROM organizer_applications WHERE user_id = ? AND status = 'pending'", [ctx.user.id],
    );
    assert(!pending, 409, '已有待审核的申请，请耐心等待校团委审核');

    await query(
      `INSERT INTO organizer_applications (user_id, organization_name, college, reason)
       VALUES (?, ?, ?, ?)`,
      [ctx.user.id, String(organizationName).trim(), college || ctx.user.college,
        String(reason || '').slice(0, 500)],
    );
    await logAction(ctx, 'organizer.apply', 'user', ctx.user.id, null, { organizationName });
    const admins = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
    for (const a of admins) {
      await notify(a.id, '新的活动发布权限申请',
        `${ctx.user.name}（${ctx.user.student_no}）申请开通活动发布权限，请及时审核。`, 'organizer_apply');
    }
    return { ok: true };
  });

  router.get('/api/organizer/application', async (ctx) => {
    const row = await queryOne(
      `SELECT * FROM organizer_applications WHERE user_id = ? ORDER BY id DESC LIMIT 1`,
      [ctx.user.id],
    );
    return row;
  });
};
