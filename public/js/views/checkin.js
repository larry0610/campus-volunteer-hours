/* 扫码签到页（移动端优先） */
(function () {
  const { esc, icon, fmtDateTime, fmtRange, duration, hours, tag, toast } = UI;

  const Checkin = {
    layout: 'bare',

    async render(ctx) {
      const activityId = ctx.query.get('activityId');
      const slice = ctx.query.get('slice');
      const sig = ctx.query.get('sig');

      if (!activityId || !slice || !sig) {
        return renderFrame(`<div class="checkin-status">
          <div class="checkin-icon err">${icon('alert', 32)}</div>
          <div class="big">无效的签到链接</div>
          <div class="desc">请扫描活动现场展示的二维码进入签到页</div>
        </div>
        <a class="btn btn-lg btn-block mt-20" href="#/home">返回首页</a>`);
      }

      if (!window.App.user) {
        sessionStorage.setItem('cv_after_login', location.hash);
        return renderFrame(`<div class="checkin-status">
          <div class="checkin-icon warn">${icon('user', 30)}</div>
          <div class="big">请先登录</div>
          <div class="desc">登录后会自动回到签到页面</div>
        </div>
        <a class="btn btn-primary btn-lg btn-block mt-20" href="#/login">去登录</a>`);
      }

      let state;
      try {
        state = await API.get(`/api/checkin/context?activityId=${encodeURIComponent(activityId)}&slice=${encodeURIComponent(slice)}&sig=${encodeURIComponent(sig)}`);
      } catch (err) {
        const expired = err.status === 410;
        return renderFrame(`<div class="checkin-status">
          <div class="checkin-icon ${expired ? 'warn' : 'err'}">${icon(expired ? 'refresh' : 'alert', 32)}</div>
          <div class="big">${esc(expired ? '二维码已失效' : '无法进入签到页')}</div>
          <div class="desc">${esc(err.message)}</div>
        </div>
        ${expired ? `<p class="small muted text-center mt-16">二维码每 60 秒轮换一次，请扫描屏幕上最新的二维码</p>` : ''}
        <a class="btn btn-lg btn-block mt-20" href="#/activity/${esc(activityId)}">查看活动详情</a>`);
      }

      Checkin._state = state;
      Checkin._params = { activityId, slice, sig };

      const a = state.activity;
      const phase = state.phase;
      const phaseText = {
        ready: ['签到', '请向现场负责人确认活动口令后输入'],
        checkout: ['签退', '服务已开始，结束后请再次输入口令完成签退'],
        done: ['已完成', '你已完成本场活动的签到与签退'],
        not_enrolled: ['未报名', '你还没有报名该活动，或报名尚未被确认'],
        not_started: ['未开始', '签到时间还未到'],
        closed: ['已结束', '本场活动签到已截止'],
      }[phase] || ['签到', ''];

      const inputable = phase === 'ready' || phase === 'checkout';

      return renderFrame(`
        <div class="flex between" style="align-items:flex-start">
          <div style="min-width:0">
            <div style="font-size:20px;font-weight:650;line-height:1.35">${esc(a.title)}</div>
            <div class="small muted mt-8">${esc(fmtRange(a.startTime, a.endTime))}</div>
            <div class="small muted">${esc(a.location)} · ${esc(a.organizationName || '')}</div>
          </div>
          <div style="flex:0 0 auto">${tag(phaseText[0], phase === 'ready' || phase === 'checkout' ? 'tag-green' : phase === 'done' ? 'tag-blue' : 'tag-gray')}</div>
        </div>

        <div class="divider"></div>

        ${phase === 'done' ? `<div class="checkin-status">
          <div class="checkin-icon">${icon('check', 36)}</div>
          <div class="big">本次服务已完成</div>
          <div class="desc">
            签到 ${esc(fmtDateTime(state.checkin.checkinAt, false))}<br/>
            签退 ${esc(fmtDateTime(state.checkin.checkoutAt, false))}
          </div>
        </div>` : ''}

        ${phase === 'not_enrolled' ? `<div class="checkin-status">
          <div class="checkin-icon warn">${icon('alert', 30)}</div>
          <div class="big">暂不能签到</div>
          <div class="desc">${state.enrollmentStatus === 'pending'
    ? '你的报名还在等待组织者确认，请稍后再试或联系现场负责人'
    : '你还没有报名该活动'}</div>
        </div>
        <a class="btn btn-lg btn-block mt-20" href="#/activity/${a.id}">查看活动详情</a>` : ''}

        ${phase === 'not_started' || phase === 'closed' ? `<div class="checkin-status">
          <div class="checkin-icon warn">${icon('clock', 30)}</div>
          <div class="big">${phase === 'not_started' ? '签到尚未开始' : '签到已截止'}</div>
          <div class="desc">签到时间：${esc(fmtDateTime(a.checkinOpen))}<br/>至 ${esc(fmtDateTime(a.checkinClose))}</div>
        </div>
        <a class="btn btn-lg btn-block mt-20" href="#/activity/${a.id}">查看活动详情</a>` : ''}

        ${inputable ? `<div class="mt-8">
          <label class="small muted">活动口令（6 位数字）</label>
          <input class="pin-input mt-8" id="pin" inputmode="numeric" maxlength="6" placeholder="••••••" autocomplete="one-time-code" />
          <div class="small" id="pin-hint" style="color:var(--danger);min-height:20px;margin-top:8px"></div>
          <button class="btn btn-primary btn-lg btn-block mt-8" id="submit-checkin">
            ${icon('qr', 18)} ${phase === 'checkout' ? '确认签退' : '确认签到'}
          </button>
          <p class="small muted text-center mt-12">${esc(phaseText[1])}</p>
          <div class="flex between small muted mt-16" style="border-top:1px solid var(--line);padding-top:12px">
            <span>签到窗口剩余</span><span id="window-left" class="mono">计算中…</span>
          </div>
        </div>` : ''}

        ${phase === 'done' ? `<a class="btn btn-lg btn-block mt-20" href="#/my-hours">查看我的工时</a>` : ''}
      `);
    },

    mount(root) {
      const state = Checkin._state;
      if (!state) return;
      const inputable = state.phase === 'ready' || state.phase === 'checkout';

      if (state.window && state.window.open) {
        const el = root.querySelector('#window-left');
        if (el) {
          let remain = state.window.remainingSeconds;
          const render = () => {
            el.textContent = remain > 0 ? `${Math.floor(remain / 60)} 分 ${remain % 60} 秒` : '已结束';
            if (remain <= 0) clearInterval(timer);
            remain -= 1;
          };
          render();
          const timer = setInterval(render, 1000);
          window.addEventListener('hashchange', () => clearInterval(timer), { once: true });
        }
      }

      if (!inputable) return;
      const pin = root.querySelector('#pin');
      const hint = root.querySelector('#pin-hint');
      const btn = root.querySelector('#submit-checkin');

      pin.addEventListener('input', () => {
        pin.value = pin.value.replace(/\D/g, '').slice(0, 6);
        pin.classList.remove('is-error');
        hint.textContent = '';
      });

      const submit = async () => {
        const password = pin.value;
        if (password.length !== 6) {
          pin.classList.add('is-error');
          hint.textContent = '请输入 6 位活动口令';
          return;
        }
        btn.disabled = true;
        btn.innerHTML = '提交中…';
        try {
          const { activityId, slice, sig } = Checkin._params;
          const res = await API.post('/api/checkin/scan', { activityId, slice, sig, password });
          if (res.action === 'checkin') {
            toast('签到成功，祝你服务顺利', 'success');
          } else {
            toast('签退成功，工时已更新', 'success');
          }
          window.App.render();
        } catch (err) {
          btn.disabled = false;
          btn.innerHTML = `${icon('qr', 18)} ${state.phase === 'checkout' ? '确认签退' : '确认签到'}`;
          pin.classList.add('is-error');
          if (err.status === 410) {
            hint.innerHTML = '二维码已过期，请重新扫描现场屏幕上的最新二维码';
          } else if (err.payload && err.payload.lockSeconds) {
            hint.textContent = `口令错误次数过多，请 ${err.payload.lockSeconds} 秒后重试`;
          } else {
            hint.textContent = err.message;
          }
          toast(err.message, 'error', 3200);
        }
      };

      btn.onclick = submit;
      pin.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
      setTimeout(() => pin.focus(), 200);
    },
  };

  function renderFrame(inner) {
    return `<div class="checkin-page">
      <div class="checkin-brand" style="color:#fff">
        <svg viewBox="0 0 64 64" width="32" height="32"><rect width="64" height="64" rx="16" fill="#2563eb"/><path d="M20 34l8 8 16-18" stroke="#fff" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <div><strong>志愿工时 · 现场签到</strong><span style="color:#9fb6d6">VOLUNTEER CHECK-IN</span></div>
      </div>
      <div class="checkin-card">${inner}</div>
      <p class="small mt-16" style="color:#8fa9cc">如遇问题请联系现场负责人或校团委</p>
    </div>`;
  }

  window.Views = window.Views || {};
  window.Views.checkin = Checkin;
})();