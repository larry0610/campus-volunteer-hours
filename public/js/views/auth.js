/* 登录 / 注册 / 找回密码 */
(function () {
  const { esc, icon, toast, modal } = UI;

  function demoAccountsHtml() {
    const rows = [
      ['校团委管理员', '90000001'],
      ['活动组织者', '202600042'],
      ['学生志愿者', '202600041'],
    ];
    return `<div class="demo-accounts">
      <b>演示账号</b>（密码统一为 123456，点击自动填充）
      ${rows.map(([label, no]) => `<div class="row" data-account="${no}">
        <span class="tag tag-blue">${esc(label)}</span><span class="mono">${no}</span>
      </div>`).join('')}
    </div>`;
  }

  const AuthView = {
    layout: 'bare',

    render() {
      return `<div class="auth-wrap">
        <div class="auth-hero">
          <div class="brand">
            <svg viewBox="0 0 64 64" width="34" height="34"><rect width="64" height="64" rx="16" fill="#2563eb"/><path d="M20 34l8 8 16-18" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
            校团委 · 志愿工时平台
          </div>
          <h1>让每一次志愿服务<br/>都<em>被准确记录</em></h1>
          <p class="sub">活动发布、在线报名、扫码签到签退、工时自动核算、在线申诉与统计报表——一条链路解决志愿工时的“记录难、核对难、申诉难”。</p>
          <div class="auth-features">
            <div class="auth-feature">
              <div class="ico">${icon('qr', 18)}</div>
              <div><strong>二维码 + 口令 + 时间窗三重校验</strong><span>从机制上压缩代签空间，签到数据可追溯</span></div>
            </div>
            <div class="auth-feature">
              <div class="ico">${icon('clock', 18)}</div>
              <div><strong>工时自动核算</strong><span>按签退减签到计时，规则可配置、口径可追溯</span></div>
            </div>
            <div class="auth-feature">
              <div class="ico">${icon('chart', 18)}</div>
              <div><strong>学院 / 学期 / 类型多维统计</strong><span>报表一键导出 Excel，直接用于评优与综测</span></div>
            </div>
          </div>
        </div>

        <div class="auth-panel">
          <div class="auth-box">
            <div id="auth-body"></div>
            <div class="auth-foot">© 2026 校园活动志愿工时管理系统 · 软件项目管理课程项目</div>
          </div>
        </div>
      </div>`;
    },

    mount(root, params) {
      const body = root.querySelector('#auth-body');
      let tab = params && params.mode === 'register' ? 'register' : 'login';
      renderTab();

      function renderTab() {
        if (tab === 'login') renderLogin();
        else if (tab === 'register') renderRegister();
        else renderForgot();
      }

      function tabs() {
        return `<div class="auth-tabs">
          <button class="auth-tab ${tab === 'login' ? 'active' : ''}" data-tab="login">登录</button>
          <button class="auth-tab ${tab === 'register' ? 'active' : ''}" data-tab="register">注册</button>
          <button class="auth-tab ${tab === 'forgot' ? 'active' : ''}" data-tab="forgot">找回密码</button>
        </div>`;
      }

      function bindTabs() {
        body.querySelectorAll('.auth-tab').forEach((b) => {
          b.onclick = () => { tab = b.dataset.tab; renderTab(); };
        });
      }

      function renderLogin() {
        body.innerHTML = `${tabs()}
          <h2>欢迎回来</h2>
          <p class="lead">使用学号或校园邮箱登录，继续你的志愿服务。</p>
          <form id="login-form">
            <div class="form-row">
              <label>学号 / 校园邮箱</label>
              <input class="input" name="account" placeholder="如 202600041" autocomplete="username" required />
            </div>
            <div class="form-row">
              <label>密码</label>
              <input class="input" type="password" name="password" placeholder="请输入密码" autocomplete="current-password" required />
            </div>
            <button class="btn btn-primary btn-lg btn-block" type="submit">登录</button>
          </form>
          ${demoAccountsHtml()}`;
        bindTabs();

        body.querySelectorAll('.demo-accounts .row').forEach((row) => {
          row.onclick = () => {
            const form = body.querySelector('#login-form');
            form.account.value = row.dataset.account;
            form.password.value = '123456';
            toast('已填入演示账号，点击登录即可', 'success', 1600);
          };
        });

        body.querySelector('#login-form').onsubmit = async (e) => {
          e.preventDefault();
          const form = e.target;
          const btn = form.querySelector('button[type=submit]');
          btn.disabled = true;
          btn.textContent = '登录中…';
          try {
            const data = await API.post('/api/auth/login', {
              account: form.account.value.trim(),
              password: form.password.value,
            });
            API.setToken(data.token);
            toast(`欢迎回来，${data.user.name}`, 'success');
            window.App.onLoggedIn(data.user);
          } catch (err) {
            const extra = err.payload && err.payload.lockSeconds;
            toast(extra ? `${err.message}` : err.message, 'error', 3200);
            btn.disabled = false;
            btn.textContent = '登录';
          }
        };
      }

      function renderRegister() {
        body.innerHTML = `${tabs()}
          <h2>注册账号</h2>
          <p class="lead">使用学号与校园邮箱注册，验证通过即可参与志愿活动。</p>
          <form id="register-form">
            <div class="form-grid">
              <div class="form-row"><label>学号 <span class="req">*</span></label>
                <input class="input" name="studentNo" placeholder="6—14 位数字" required /></div>
              <div class="form-row"><label>姓名 <span class="req">*</span></label>
                <input class="input" name="name" placeholder="真实姓名" required /></div>
              <div class="form-row full"><label>校园邮箱 <span class="req">*</span></label>
                <input class="input" name="email" type="email" placeholder="如 202600041@njnu.edu.cn" required /></div>
              <div class="form-row full"><label>邮箱验证码 <span class="req">*</span></label>
                <div class="code-row">
                  <input class="input" name="code" placeholder="6 位验证码" maxlength="6" required />
                  <button class="btn" type="button" id="send-code">获取验证码</button>
                </div>
                <div class="hint" id="code-hint"></div>
              </div>
              <div class="form-row"><label>学院</label>
                <select class="select" name="college" id="college-select"><option value="">请选择</option></select></div>
              <div class="form-row"><label>年级</label>
                <select class="select" name="grade">
                  <option value="">请选择</option><option>2022级</option><option>2023级</option>
                  <option>2024级</option><option>2025级</option><option>2026级</option>
                </select></div>
              <div class="form-row full"><label>密码 <span class="req">*</span></label>
                <input class="input" type="password" name="password" placeholder="6—32 位" required />
                <div class="hint">建议使用字母 + 数字组合</div></div>
            </div>
            <button class="btn btn-primary btn-lg btn-block" type="submit">注册并登录</button>
          </form>`;
        bindTabs();

        API.get('/api/meta').then((meta) => {
          const sel = body.querySelector('#college-select');
          (meta.colleges || []).forEach((c) => {
            const opt = document.createElement('option');
            opt.value = c; opt.textContent = c;
            sel.appendChild(opt);
          });
        }).catch(() => {});

        const hint = body.querySelector('#code-hint');
        const sendBtn = body.querySelector('#send-code');
        let cooldown = 0;
        sendBtn.onclick = async () => {
          const email = body.querySelector('[name=email]').value.trim();
          if (!email) { toast('请先填写校园邮箱', 'warn'); return; }
          sendBtn.disabled = true;
          try {
            const res = await API.post('/api/auth/send-code', { email, purpose: 'register' });
            hint.innerHTML = res.demoCode
              ? `演示环境验证码：<b class="mono">${esc(res.demoCode)}</b>（10 分钟内有效）`
              : '验证码已发送，请查收校园邮箱';
            cooldown = 60;
            const timer = setInterval(() => {
              cooldown -= 1;
              if (cooldown <= 0) { clearInterval(timer); sendBtn.disabled = false; sendBtn.textContent = '重新获取'; }
              else sendBtn.textContent = `${cooldown}s`;
            }, 1000);
          } catch (err) {
            toast(err.message, 'error');
            sendBtn.disabled = false;
          }
        };

        body.querySelector('#register-form').onsubmit = async (e) => {
          e.preventDefault();
          const form = e.target;
          const btn = form.querySelector('button[type=submit]');
          btn.disabled = true;
          btn.textContent = '注册中…';
          try {
            const data = await API.post('/api/auth/register', {
              studentNo: form.studentNo.value.trim(),
              name: form.name.value.trim(),
              email: form.email.value.trim(),
              code: form.code.value.trim(),
              password: form.password.value,
              college: form.college.value,
              grade: form.grade.value,
            });
            API.setToken(data.token);
            toast('注册成功，已为你自动登录', 'success');
            window.App.onLoggedIn(data.user);
          } catch (err) {
            toast(err.message, 'error', 3200);
            btn.disabled = false;
            btn.textContent = '注册并登录';
          }
        };
      }

      function renderForgot() {
        body.innerHTML = `${tabs()}
          <h2>找回密码</h2>
          <p class="lead">通过注册邮箱验证身份，验证后可设置新密码。</p>
          <form id="forgot-form">
            <div class="form-row"><label>校园邮箱</label>
              <input class="input" name="email" type="email" placeholder="注册时使用的邮箱" required /></div>
            <div class="form-row"><label>验证码</label>
              <div class="code-row">
                <input class="input" name="code" maxlength="6" placeholder="6 位验证码" required />
                <button class="btn" type="button" id="send-reset">发送验证码</button>
              </div>
              <div class="hint" id="reset-hint"></div>
            </div>
            <div class="form-row"><label>新密码</label>
              <input class="input" type="password" name="newPassword" placeholder="6—32 位" required /></div>
            <button class="btn btn-primary btn-lg btn-block" type="submit">重置密码</button>
          </form>`;
        bindTabs();

        const hint = body.querySelector('#reset-hint');
        const sendBtn = body.querySelector('#send-reset');
        sendBtn.onclick = async () => {
          const email = body.querySelector('[name=email]').value.trim();
          if (!email) { toast('请先填写邮箱', 'warn'); return; }
          sendBtn.disabled = true;
          try {
            const res = await API.post('/api/auth/forgot', { email });
            hint.innerHTML = res.demoCode
              ? `演示环境验证码：<b class="mono">${esc(res.demoCode)}</b>`
              : '验证码已发送';
            setTimeout(() => { sendBtn.disabled = false; sendBtn.textContent = '重新获取'; }, 3000);
          } catch (err) {
            toast(err.message, 'error');
            sendBtn.disabled = false;
          }
        };

        body.querySelector('#forgot-form').onsubmit = async (e) => {
          e.preventDefault();
          const form = e.target;
          const btn = form.querySelector('button[type=submit]');
          btn.disabled = true;
          try {
            await API.post('/api/auth/reset', {
              email: form.email.value.trim(),
              code: form.code.value.trim(),
              newPassword: form.newPassword.value,
            });
            toast('密码已重置，请使用新密码登录', 'success');
            tab = 'login';
            renderTab();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        };
      }
    },
  };

  window.Views = window.Views || {};
  window.Views.auth = AuthView;
})();