/* 学生端视图 */
(function () {
  const {
    esc, icon, fmtDate, fmtDateTime, fmtRange, relative, hours, duration,
    tag, statusTag, activityStatusTag, enrollStatusTag, appealStatusTag, hoursStatusTag,
    toast, modal, confirm, emptyState, pager, bindPager,
  } = UI;

  const TYPE_COLOR = {
    '图书馆服务': 'linear-gradient(135deg,#1e40af,#3b82f6)',
    '支教助学': 'linear-gradient(135deg,#065f46,#10b981)',
    '社区服务': 'linear-gradient(135deg,#7c2d12,#f97316)',
    '赛会服务': 'linear-gradient(135deg,#4c1d95,#8b5cf6)',
    '环保宣传': 'linear-gradient(135deg,#14532d,#22c55e)',
    '敬老助残': 'linear-gradient(135deg,#831843,#ec4899)',
    '其他': 'linear-gradient(135deg,#1e293b,#64748b)',
  };

  function activityCard(a) {
    const percent = Math.min(100, Math.round((a.approvedCount / Math.max(1, a.recruitCount)) * 100));
    const stateText = a.state.enrollOpen ? '报名中'
      : a.status === 'finished' ? '已结束'
        : a.state.ended ? '已结束' : '报名未开始';
    return `<a class="activity-card" href="#/activity/${a.id}">
      <div class="activity-cover" style="background:${TYPE_COLOR[a.type] || TYPE_COLOR['其他']}">
        <span class="type-chip">${esc(a.type)}</span>
        <div class="cover-title">${esc(a.title)}</div>
      </div>
      <div class="activity-body">
        <div class="activity-meta">${icon('calendar', 15)}${esc(fmtRange(a.startTime, a.endTime))}</div>
        <div class="activity-meta">${icon('pin', 15)}${esc(a.location)}</div>
        <div class="activity-meta">${icon('users', 15)}已报名 ${a.approvedCount}/${a.recruitCount} · 剩余 ${a.remaining} 个名额</div>
        <div class="activity-foot">
          <div class="progress"><i style="width:${percent}%"></i></div>
          <span class="small muted nowrap">${esc(stateText)}</span>
          ${a.myEnrollmentStatus ? tag(
    a.myEnrollmentStatus === 'approved' ? '已报名' : a.myEnrollmentStatus === 'pending' ? '待确认' : '已报名',
    a.myEnrollmentStatus === 'approved' ? 'tag-green' : 'tag-amber',
  ) : ''}
        </div>
      </div>
    </a>`;
  }

  // ============================================================
  // 首页
  // ============================================================
  const Home = {
    async render() {
      const [wh, activities] = await Promise.all([
        API.get('/api/work-hours/mine?pageSize=5'),
        API.get('/api/activities?pageSize=6&sort=latest&active=1'),
      ]);
      const me = window.App.user;
      const greeting = (() => {
        const h = new Date().getHours();
        if (h < 6) return '夜深了';
        if (h < 11) return '早上好';
        if (h < 14) return '中午好';
        if (h < 18) return '下午好';
        return '晚上好';
      })();
      const s = wh.summary;

      return `<div class="detail-hero" style="margin-bottom:18px">
        <h1>${greeting}，${esc(me.name)}</h1>
        <div class="meta-row">
          <span>${icon('award', 15)} 累计志愿工时 ${hours(s.totalHours)} 小时</span>
          <span>${icon('clock', 15)} 本学期 ${hours(s.semesterHours)} 小时</span>
          <span>${icon('book', 15)} ${esc(me.college || '未填写学院')}</span>
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:18px">
        <div class="card stat-card">
          <div class="stat-ico">${icon('clock', 18)}</div>
          <div class="label">本学期工时</div>
          <div class="value">${hours(s.semesterHours)}<small>小时</small></div>
          <div class="foot">${esc(wh.semester ? wh.semester.display_name : '')}</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:var(--accent-soft);color:#059669">${icon('award', 18)}</div>
          <div class="label">累计志愿工时</div>
          <div class="value">${hours(s.totalHours)}<small>小时</small></div>
          <div class="foot">含全部学期</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:#f3eeff;color:#7c3aed">${icon('activity', 18)}</div>
          <div class="label">参与活动</div>
          <div class="value">${s.recordCount}<small>场</small></div>
          <div class="foot">已完成核算的记录</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:var(--warning-soft);color:#b45309">${icon('alert', 18)}</div>
          <div class="label">待发放 / 异常</div>
          <div class="value">${s.withheldCount}<small>条</small></div>
          <div class="foot">未签到或未签退不发放工时</div>
        </div>
      </div>

      <div class="grid" style="grid-template-columns:1.6fr 1fr;align-items:start">
        <div class="card">
          <div class="card-head">
            <h3>近期可报名的活动</h3>
            <div class="right"><a class="btn btn-sm" href="#/activities">全部活动 ${icon('arrowRight', 13)}</a></div>
          </div>
          <div class="card-body">
            ${activities.items.length
    ? `<div class="grid grid-2">${activities.items.slice(0, 4).map(activityCard).join('')}</div>`
    : emptyState('暂时没有可报名的活动', '', 'calendar')}
          </div>
        </div>

        <div class="grid" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>最近工时</h3>
              <div class="right"><a class="btn btn-sm btn-ghost" href="#/my-hours">查看全部</a></div>
            </div>
            <div class="card-body">
              ${wh.items.length ? wh.items.slice(0, 4).map((r) => `
                <div class="list-item">
                  <div class="avatar-lg" style="width:40px;height:40px;border-radius:11px;font-size:14px">
                    ${icon('clock', 18)}
                  </div>
                  <div class="body">
                    <div class="title">${esc(r.title)}</div>
                    <div class="desc">${esc(fmtDate(r.startTime))} · ${esc(r.location)}</div>
                  </div>
                  <div class="text-right">
                    <div class="mono" style="font-weight:600">${hours(r.hours)}h</div>
                    <div>${hoursStatusTag(r.status)}</div>
                  </div>
                </div>`).join('') : emptyState('还没有工时记录', '参加活动并完成签到签退后自动生成')}
            </div>
          </div>

          ${me.role === 'student' ? `<div class="card">
            <div class="card-head"><h3>想发布志愿活动？</h3></div>
            <div class="card-body">
              <p class="muted small">社团或学院活动负责人可申请开通活动发布权限，经校团委审核后即可发布活动、管理报名与现场签到。</p>
              <a class="btn btn-primary btn-block mt-16" href="#/profile">申请活动发布权限</a>
            </div>
          </div>` : ''}
        </div>
      </div>`;
    },
  };

  // ============================================================
  // 活动广场
  // ============================================================
  const Activities = {
    async render(ctx) {
      const q = ctx.query;
      const params = new URLSearchParams();
      ['college', 'type', 'keyword', 'sort', 'page'].forEach((k) => {
        if (q.get(k)) params.set(k, q.get(k));
      });
      params.set('pageSize', '9');
      const data = await API.get(`/api/activities?${params.toString()}`);
      const meta = window.App.meta;

      return `<div class="page-head">
        <div>
          <h1>活动广场</h1>
          <p>共 ${data.total} 场志愿活动 · 按学院、类型与时间筛选</p>
        </div>
      </div>

      <div class="card card-pad" style="margin-bottom:16px">
        <form id="filter-form" class="toolbar" style="margin-bottom:0">
          <div class="search-box grow">
            ${icon('search', 16)}
            <input class="input" name="keyword" placeholder="搜索活动名称、地点或简介" value="${esc(q.get('keyword') || '')}" />
          </div>
          <select class="select" name="college" style="width:190px">
            <option value="">全部学院</option>
            ${(meta.colleges || []).map((c) => `<option ${q.get('college') === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <select class="select" name="type" style="width:150px">
            <option value="">全部类型</option>
            ${(meta.activityTypes || []).map((t) => `<option ${q.get('type') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
          </select>
          <select class="select" name="sort" style="width:140px">
            <option value="time" ${q.get('sort') !== 'latest' ? 'selected' : ''}>按开始时间</option>
            <option value="latest" ${q.get('sort') === 'latest' ? 'selected' : ''}>最新发布</option>
          </select>
          <button class="btn btn-primary" type="submit">${icon('filter', 15)} 筛选</button>
          <a class="btn" href="#/activities">重置</a>
        </form>
      </div>

      ${data.items.length
    ? `<div class="grid grid-3">${data.items.map(activityCard).join('')}</div>
         <div class="card mt-16">${pager(data)}</div>`
    : `<div class="card">${emptyState('没有找到符合条件的活动', '试试调整筛选条件', 'calendar')}</div>`}`;
    },

    mount(root, ctx) {
      const form = root.querySelector('#filter-form');
      if (form) {
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = new FormData(form);
          const params = new URLSearchParams();
          ['keyword', 'college', 'type', 'sort'].forEach((k) => {
            if (v.get(k)) params.set(k, v.get(k));
          });
          window.App.navigate(`/activities${params.toString() ? `?${params}` : ''}`);
        };
      }
      const p = root.querySelector('.pagination');
      if (p) {
        bindPager(root, (page) => {
          const params = new URLSearchParams(ctx.query.toString());
          params.set('page', page);
          window.App.navigate(`/activities?${params.toString()}`);
        });
      }
    },
  };

  // ============================================================
  // 活动详情
  // ============================================================
  const ActivityDetail = {
    async render(ctx) {
      const a = await API.get(`/api/activities/${ctx.id}`);
      const me = window.App.user;
      const isOwner = me.id === a.organizerId;
      const isAdmin = me.role === 'admin';
      const enroll = a.myEnrollment;
      const percent = Math.min(100, Math.round((a.approvedCount / Math.max(1, a.recruitCount)) * 100));

      const steps = [
        { key: 'enroll', title: '提交报名', desc: `${fmtDateTime(a.enrollStart)} 起`, done: !!enroll, current: !enroll && a.state.enrollOpen },
        { key: 'confirm', title: '组织者确认', desc: enroll ? (enroll.status === 'approved' ? '已确认' : enroll.status === 'pending' ? '等待确认' : '未通过') : '待提交报名', done: enroll && enroll.status === 'approved', current: enroll && enroll.status === 'pending' },
        { key: 'checkin', title: '现场扫码签到', desc: a.myCheckin && a.myCheckin.checkinAt ? `已签到 ${fmtDateTime(a.myCheckin.checkinAt, false)}` : `签到时间 ${fmtRange(a.checkinOpen, a.checkinClose, false)}`, done: !!(a.myCheckin && a.myCheckin.checkinAt), current: !!(a.myCheckin && a.myCheckin.checkinAt && !a.myCheckin.checkoutAt) },
        { key: 'checkout', title: '扫码签退', desc: a.myCheckin && a.myCheckin.checkoutAt ? `已签退 ${fmtDateTime(a.myCheckin.checkoutAt, false)}` : '服务结束后扫码签退', done: !!(a.myCheckin && a.myCheckin.checkoutAt) },
        { key: 'hours', title: '工时核定', desc: a.myWorkHour ? `${hours(a.myWorkHour.hours)} 小时` : '活动结束后自动核算', done: !!(a.myWorkHour && a.myWorkHour.status !== 'withheld') },
      ];

      let actionHtml = '';
      if (me.role === 'admin') {
        actionHtml = `<p class="muted small">管理员账号不参与报名，可在「活动审核」中处理该活动。</p>`;
      } else if (enroll && ['pending', 'approved'].includes(enroll.status)) {
        actionHtml = `<div class="flex gap-8" style="justify-content:center">
            ${enroll.status === 'approved' ? tag('报名已确认', 'tag-green') : tag('等待组织者确认', 'tag-amber')}
          </div>
          <button class="btn btn-danger btn-block mt-16" data-cancel>撤销报名</button>`;
      } else if (enroll && enroll.status === 'rejected') {
        actionHtml = `<div class="tag tag-red" style="display:block;text-align:center;padding:8px">报名未通过</div>
          <p class="small muted mt-8">${esc(enroll.reject_reason || '')}</p>`;
      } else if (!a.state.enrollOpen) {
        actionHtml = `<button class="btn btn-block" disabled>${a.state.enrollStatus === 'not_started' ? '报名尚未开始' : '报名已截止'}</button>
          <p class="small muted mt-8 text-center">报名时间：${esc(fmtDateTime(a.enrollStart))} — ${esc(fmtDateTime(a.enrollEnd))}</p>`;
      } else if (a.remaining <= 0) {
        actionHtml = `<button class="btn btn-block" disabled>名额已满</button>`;
      } else {
        actionHtml = `<button class="btn btn-primary btn-lg btn-block" data-enroll>立即报名</button>
          <p class="small muted mt-8 text-center">剩余 ${a.remaining} 个名额</p>`;
      }

      return `<div class="detail-hero">
        <div class="flex gap-8" style="margin-bottom:10px">
          ${tag(a.type, 'tag-blue')} ${activityStatusTag(a.status)}
          ${a.state.enrollOpen ? tag('报名中', 'tag-green') : ''}
        </div>
        <h1>${esc(a.title)}</h1>
        <div class="meta-row">
          <span>${icon('calendar', 15)}${esc(fmtRange(a.startTime, a.endTime))}</span>
          <span>${icon('pin', 15)}${esc(a.location)}</span>
          <span>${icon('users', 15)}${esc(a.organizationName || '')}</span>
          <span>${icon('clock', 15)}计划 ${hours(a.plannedHours)} 小时</span>
        </div>
      </div>

      <div class="grid mt-16" style="grid-template-columns:1.7fr 1fr;align-items:start">
        <div class="grid" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>活动简介</h3></div>
            <div class="card-body">
              <p style="white-space:pre-wrap;line-height:1.9">${esc(a.description || '暂无简介')}</p>
              <div class="divider"></div>
              <dl class="kv">
                <dt>主办方</dt><dd>${esc(a.organizationName || '—')}</dd>
                <dt>服务地点</dt><dd>${esc(a.location)}</dd>
                <dt>招募人数</dt><dd>${a.recruitCount} 人（已确认 ${a.approvedCount} 人）</dd>
                <dt>报名时间</dt><dd>${esc(fmtDateTime(a.enrollStart))} — ${esc(fmtDateTime(a.enrollEnd))}</dd>
                <dt>签到时间</dt><dd>${esc(fmtDateTime(a.checkinOpen))} — ${esc(fmtDateTime(a.checkinClose))}</dd>
                <dt>工时规则</dt><dd>按签退减签到实际时长核算，${esc('每 30 分钟计 0.5 小时')}，封顶 ${hours(a.plannedHours)} 小时</dd>
              </dl>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>我的参与进度</h3></div>
            <div class="card-body">
              <div class="timeline">
                ${steps.map((s) => `<div class="timeline-item ${s.done ? 'done' : s.current ? 'current' : ''}">
                  <div class="dot-col"><div class="dot"></div><div class="line"></div></div>
                  <div class="txt"><strong>${esc(s.title)}</strong><span>${esc(s.desc)}</span></div>
                </div>`).join('')}
              </div>
              ${a.myWorkHour && a.myWorkHour.remark ? `<div class="tag tag-amber mt-8" style="padding:8px 12px;white-space:normal">${esc(a.myWorkHour.remark)}</div>` : ''}
            </div>
          </div>
        </div>

        <div class="grid" style="gap:16px">
          <div class="card card-pad">
            <div class="flex between">
              <div><div class="muted small">剩余名额</div>
                <div style="font-size:30px;font-weight:650">${a.remaining}<span class="small muted"> / ${a.recruitCount}</span></div>
              </div>
              <div style="text-align:right"><div class="muted small">已报名</div>
                <div style="font-size:20px;font-weight:600">${a.approvedCount}</div></div>
            </div>
            <div class="progress mt-12"><i style="width:${percent}%"></i></div>
            <div class="mt-16">${actionHtml}</div>
          </div>

          ${isOwner || isAdmin ? `<div class="card">
            <div class="card-head"><h3>现场签到</h3><div class="right">${tag('60 秒轮换', 'tag-blue')}</div></div>
            <div class="card-body">
              <div class="checkin-qr">
                <img id="detail-qr" src="/api/activities/${a.id}/qrcode" alt="签到二维码" />
                <div class="qr-countdown" id="detail-qr-count">${icon('refresh', 13)} <span>二维码将在 60 秒后轮换</span></div>
                <div class="flex gap-8 wrap" style="justify-content:center">
                  <a class="btn btn-sm" id="open-checkin" target="_blank" href="${esc(a.qr ? a.qr.url : '#')}">${icon('eye', 14)} 打开签到页</a>
                  <button class="btn btn-sm" data-refresh-qr>${icon('refresh', 14)} 刷新</button>
                </div>
                <p class="small muted text-center">现场口令：<b class="mono">${esc(a.checkinPassword || '—')}</b></p>
              </div>
            </div>
          </div>` : ''}

          <div class="card">
            <div class="card-head"><h3>活动规则</h3></div>
            <div class="card-body small muted" style="line-height:1.9">
              <p>· 报名后由组织者确认，确认后才可现场签到。</p>
              <p>· 签到需扫描现场二维码并输入活动口令，二维码每 60 秒更换。</p>
              <p>· 未签到或未签退的记录默认不发放工时。</p>
              <p>· 工时以「签退时间 − 签到时间」核算，满 30 分钟计 0.5 小时，封顶为活动计划时长。</p>
              <p>· 如对工时认定有异议，可在「我的工时」中发起申诉，团委将在 3 个工作日内办结。</p>
            </div>
          </div>
        </div>
      </div>`;
    },

    mount(root, ctx) {
      const enrollBtn = root.querySelector('[data-enroll]');
      if (enrollBtn) {
        enrollBtn.onclick = async () => {
          enrollBtn.disabled = true;
          try {
            await API.post(`/api/activities/${ctx.id}/enroll`);
            toast('报名已提交，等待组织者确认', 'success');
            window.App.render();
          } catch (err) {
            toast(err.message, 'error', 3200);
            enrollBtn.disabled = false;
          }
        };
      }

      const cancelBtn = root.querySelector('[data-cancel]');
      if (cancelBtn) {
        cancelBtn.onclick = async () => {
          const ok = await confirm('撤销报名', '撤销后将释放名额，确定要撤销吗？', '撤销报名');
          if (!ok) return;
          try {
            await API.del(`/api/activities/${ctx.id}/enroll`);
            toast('已撤销报名', 'success');
            window.App.render();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      }

      const refreshBtn = root.querySelector('[data-refresh-qr]');
      const img = root.querySelector('#detail-qr');
      const openLink = root.querySelector('#open-checkin');
      const countEl = root.querySelector('#detail-qr-count span');
      let timer = null;

      async function refreshQr() {
        try {
          const t = await API.get(`/api/activities/${ctx.id}/qr-token`);
          if (img) img.src = `/api/activities/${ctx.id}/qrcode?slice=${t.slice}&t=${Date.now()}`;
          if (openLink) openLink.href = t.url;
          let left = t.expiresInSeconds;
          if (countEl) countEl.textContent = `二维码将在 ${left} 秒后轮换`;
          clearInterval(timer);
          timer = setInterval(() => {
            left -= 1;
            if (countEl) countEl.textContent = left > 0 ? `二维码将在 ${left} 秒后轮换` : '正在刷新…';
            if (left <= 0) { clearInterval(timer); refreshQr(); }
          }, 1000);
        } catch (_) { /* ignore */ }
      }
      if (img) {
        refreshQr();
        if (refreshBtn) refreshBtn.onclick = refreshQr;
      }
    },
  };

  // ============================================================
  // 我的工时
  // ============================================================
  const MyHours = {
    async render(ctx) {
      const semesterId = ctx.query.get('semester') || '';
      const qs = new URLSearchParams({ pageSize: '20' });
      if (semesterId) qs.set('semesterId', semesterId);
      if (ctx.query.get('page')) qs.set('page', ctx.query.get('page'));
      const [data, bySemester] = await Promise.all([
        API.get(`/api/work-hours/mine?${qs}`),
        API.get('/api/work-hours/by-semester'),
      ]);

      return `<div class="page-head">
        <div>
          <h1>我的工时</h1>
          <p>每条记录都与签到签退一一对应，可按学期切换查看</p>
        </div>
        <div class="actions">
          <select class="select" id="semester-select" style="width:300px">
            <option value="">当前学期（${esc(data.semester ? data.semester.display_name : '')}）</option>
            <option value="all" ${semesterId === 'all' ? 'selected' : ''}>全部学期</option>
            ${bySemester.items.map((s) => `<option value="${s.id}" ${String(s.id) === semesterId ? 'selected' : ''}>${esc(s.displayName)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card stat-card">
          <div class="label">本学期工时</div>
          <div class="value">${hours(data.summary.semesterHours)}<small>小时</small></div>
          <div class="foot">${esc(data.semester ? data.semester.display_name : '')}</div>
        </div>
        <div class="card stat-card">
          <div class="label">累计工时</div>
          <div class="value">${hours(data.summary.totalHours)}<small>小时</small></div>
          <div class="foot">各学期之和</div>
        </div>
        <div class="card stat-card">
          <div class="label">工时记录</div>
          <div class="value">${data.summary.recordCount}<small>条</small></div>
          <div class="foot">含未发放记录</div>
        </div>
        <div class="card stat-card">
          <div class="label">未发放</div>
          <div class="value">${data.summary.withheldCount}<small>条</small></div>
          <div class="foot">未签到/未签退</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>工时明细</h3>
          <div class="right"><span class="sub">共 ${data.total} 条</span></div>
        </div>
        <div class="table-wrap">
          ${data.items.length ? `<table class="data">
            <thead><tr>
              <th>活动</th><th>服务时间</th><th>签到 / 签退</th><th>实际时长</th>
              <th>核定工时</th><th>状态</th><th>操作</th>
            </tr></thead>
            <tbody>${data.items.map((r) => `<tr>
              <td>
                <div style="font-weight:500">${esc(r.title)}</div>
                <div class="small muted">${esc(r.type)} · ${esc(r.location || '')}</div>
              </td>
              <td class="nowrap">${esc(fmtDate(r.startTime))}<div class="small muted">${esc(fmtRange(r.startTime, r.endTime, false))}</div></td>
              <td class="nowrap small">${r.checkinAt ? esc(fmtDateTime(r.checkinAt, false)) : '<span class="muted">未签到</span>'}
                <div class="muted">${r.checkoutAt ? esc(fmtDateTime(r.checkoutAt, false)) : '未签退'}</div>
                ${r.source === 'supplement' ? tag('补签', 'tag-amber') : ''}
              </td>
              <td class="mono nowrap">${r.rawMinutes ? duration(r.rawMinutes) : '—'}</td>
              <td class="mono" style="font-weight:600">${hours(r.hours)} h</td>
              <td>
                ${hoursStatusTag(r.status)}
                ${r.anomaly ? `<div>${tag('异常', 'tag-red')}</div>` : ''}
                ${r.appealStatus ? `<div class="small muted mt-8">申诉：${appealStatusTag(r.appealStatus)}</div>` : ''}
              </td>
              <td class="nowrap">
                ${r.status === 'withheld' || r.anomaly ? `<button class="btn btn-sm" data-appeal="${r.id}" data-title="${esc(r.title)}">申诉</button>` : ''}
                ${r.appealStatus ? `<span class="small muted">${esc(r.appealNo || '')}</span>` : ''}
              </td>
            </tr>`).join('')}</tbody>
          </table>` : emptyState('当前学期还没有工时记录', '完成一次「报名—签到—签退」后自动生成', 'clock')}
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      const sel = root.querySelector('#semester-select');
      if (sel) {
        sel.onchange = () => {
          const v = sel.value;
          window.App.navigate(`/my-hours${v ? `?semester=${v}` : ''}`);
        };
      }
      bindPager(root, (page) => {
        const params = new URLSearchParams(ctx.query.toString());
        params.set('page', page);
        window.App.navigate(`/my-hours?${params.toString()}`);
      });

      root.querySelectorAll('[data-appeal]').forEach((btn) => {
        btn.onclick = () => openAppealModal(btn.dataset.appeal, btn.dataset.title);
      });
    },
  };

  function openAppealModal(workHourId, title) {
    modal({
      title: '提交工时申诉',
      body: `<div class="form-row">
          <label>申诉活动</label>
          <input class="input" value="${esc(title)}" disabled />
        </div>
        <div class="form-row">
          <label>申诉理由 <span class="req">*</span></label>
          <textarea class="textarea" id="appeal-reason" placeholder="请说明当天实际情况，如：签到成功但手机没电未能签退，现场负责人可证明…"></textarea>
          <div class="hint">不少于 6 个字，团委将在 3 个工作日内办结并回写工时</div>
        </div>
        <div class="form-row">
          <label>签到截图（可选）</label>
          <input class="input" type="file" id="appeal-file" accept="image/png,image/jpeg,image/webp,application/pdf" />
          <div class="hint">支持 JPG / PNG / WEBP / PDF，不超过 5MB</div>
        </div>`,
      okText: '提交申诉',
      onOk: async () => {
        const reason = document.getElementById('appeal-reason').value.trim();
        if (reason.length < 6) { toast('请填写不少于 6 个字的原因', 'warn'); return false; }
        const fileInput = document.getElementById('appeal-file');
        const file = fileInput.files && fileInput.files[0];
        let result;
        if (file) {
          if (file.size > 5 * 1024 * 1024) { toast('附件超过 5MB，请压缩后再上传', 'warn'); return false; }
          const fd = new FormData();
          fd.append('workHourId', workHourId);
          fd.append('reason', reason);
          fd.append('attachment', file);
          result = await API.upload('/api/appeals', fd);
        } else {
          result = await API.post('/api/appeals', { workHourId, reason });
        }
        toast(`申诉已提交，单号 ${result.appealNo}`, 'success', 3600);
        window.App.render();
        return true;
      },
    });
  }

  // ============================================================
  // 我的申诉
  // ============================================================
  const Appeals = {
    async render() {
      const items = await API.get('/api/appeals/mine');
      const STEP = [
        { key: 'submitted', label: '提交申诉' },
        { key: 'processing', label: '团委受理' },
        { key: 'done', label: '办结回写' },
      ];
      return `<div class="page-head">
        <div><h1>我的申诉</h1><p>工时记录有误时可在线申诉，办结结果会自动回写工时</p></div>
      </div>

      ${items.length ? `<div class="grid" style="gap:14px">${items.map((ap) => {
        const done = !!ap.handledAt;
        const processing = ap.status === 'processing';
        const stage = done ? 3 : processing ? 2 : 1;
        return `<div class="card card-pad">
          <div class="flex between wrap gap-10">
            <div>
              <div class="flex gap-8">
                <b style="font-size:15px">${esc(ap.title || '工时记录')}</b>
                ${appealStatusTag(ap.status)}
                ${ap.overdue ? tag('已超时', 'tag-red') : ''}
              </div>
              <div class="small muted mt-8">单号 ${esc(ap.appealNo)} · 提交于 ${esc(fmtDateTime(ap.createdAt))}
                · 原工时 ${hours(ap.currentHours)} 小时
                ${ap.adjustHours !== null ? ` · 调整后 ${hours(ap.adjustHours)} 小时` : ''}</div>
            </div>
            <div class="small muted">办结时限 ${esc(fmtDateTime(ap.deadline))}</div>
          </div>
          <div class="divider"></div>
          <div class="small"><span class="muted">申诉理由：</span>${esc(ap.reason)}</div>
          ${ap.handleComment ? `<div class="tag ${ap.status === 'approved' ? 'tag-green' : 'tag-gray'} mt-12" style="padding:10px 12px;white-space:normal">
            处理结果：${esc(ap.handleComment)}</div>` : ''}
          ${ap.attachment ? `<div class="mt-12"><a class="small" href="${esc(ap.attachment)}" target="_blank">${icon('eye', 13)} 查看上传的签到截图</a></div>` : ''}
          <div class="timeline mt-16">
            ${STEP.map((s, i) => `<div class="timeline-item ${i + 1 <= stage ? 'done' : ''}">
              <div class="dot-col"><div class="dot"></div><div class="line"></div></div>
              <div class="txt"><strong>${esc(s.label)}</strong>
                <span>${i === 0 ? esc(fmtDateTime(ap.createdAt)) : i === 2 && ap.handledAt ? esc(fmtDateTime(ap.handledAt)) : i + 1 <= stage ? '已完成' : '待处理'}</span></div>
            </div>`).join('')}
          </div>
        </div>`;
      }).join('')}</div>`
    : `<div class="card">${emptyState('还没有申诉记录', '在「我的工时」中，对未发放或异常的记录发起申诉', 'file')}</div>`}`;
    },
  };

  // ============================================================
  // 通知
  // ============================================================
  const Notifications = {
    async render(ctx) {
      const unread = ctx.query.get('unread') === '1';
      const data = await API.get(`/api/notifications?pageSize=30${unread ? '&unread=1' : ''}`);
      return `<div class="page-head">
        <div><h1>消息通知</h1><p>报名结果、审核结论、工时与申诉进度都会在这里提醒</p></div>
        <div class="actions">
          <a class="btn" href="#/notifications${unread ? '' : '?unread=1'}">${unread ? '查看全部' : '只看未读'}</a>
          <button class="btn" data-read-all>${icon('check', 15)} 全部标为已读</button>
        </div>
      </div>
      <div class="card">
        ${data.items.length ? `<div class="card-body" style="padding:6px 22px">
          ${data.items.map((n) => `<div class="list-item ${n.isRead ? '' : 'unread'}">
            ${n.isRead ? '<div style="width:7px"></div>' : '<div class="unread-dot"></div>'}
            <div class="body">
              <div class="title">${esc(n.title)}</div>
              <div class="desc">${esc(n.content)}</div>
            </div>
            <div class="time">${esc(relative(n.createdAt))}</div>
            ${n.isRead ? '' : `<button class="btn btn-sm btn-ghost" data-read="${n.id}">标为已读</button>`}
          </div>`).join('')}
        </div>` : emptyState('暂无通知', '', 'bell')}
      </div>`;
    },
    mount(root) {
      const readAll = root.querySelector('[data-read-all]');
      if (readAll) {
        readAll.onclick = async () => {
          await API.post('/api/notifications/read-all');
          toast('已全部标为已读', 'success');
          window.App.render();
        };
      }
      root.querySelectorAll('[data-read]').forEach((b) => {
        b.onclick = async () => {
          await API.post(`/api/notifications/${b.dataset.read}/read`);
          window.App.render();
        };
      });
    },
  };

  // ============================================================
  // 个人中心
  // ============================================================
  const Profile = {
    async render() {
      const me = window.App.user;
      const [app, bySemester] = await Promise.all([
        API.get('/api/organizer/application', { silent: true }).catch(() => null),
        API.get('/api/work-hours/by-semester'),
      ]);
      const meta = window.App.meta;

      return `<div class="page-head"><div><h1>个人中心</h1><p>维护个人资料，资料中的学院将决定工时统计的归集口径</p></div></div>

      <div class="grid" style="grid-template-columns:1fr 1.4fr;align-items:start">
        <div class="grid" style="gap:16px">
          <div class="card card-pad" style="text-align:center">
            <div class="avatar-lg" style="margin:6px auto 12px;width:64px;height:64px;border-radius:20px;font-size:22px">
              ${esc(me.name.slice(-2))}</div>
            <h3>${esc(me.name)}</h3>
            <div class="muted small mt-8">${esc(me.studentNo)} · ${esc(ROLE_LABEL(me.role))}</div>
            <div class="mt-12 flex gap-6" style="justify-content:center;flex-wrap:wrap">
              ${tag(me.college || '未填写学院', 'tag-blue')}
              ${me.grade ? tag(me.grade, 'tag-gray') : ''}
            </div>
            <div class="divider"></div>
            <div class="flex between small">
              <span class="muted">累计工时</span><b>${hours(bySemester.total)} 小时</b>
            </div>
            <div class="flex between small mt-8">
              <span class="muted">最近登录</span><span>${esc(fmtDateTime(me.lastLoginAt))}</span>
            </div>
          </div>

          ${me.role === 'student' ? `<div class="card">
            <div class="card-head"><h3>活动发布权限</h3></div>
            <div class="card-body">
              ${renderApplyBlock(app)}
            </div>
          </div>` : `<div class="card card-pad">
            <div class="tag tag-green" style="padding:8px 12px">已开通活动发布权限</div>
            <p class="small muted mt-12">你可以发布志愿活动、审核报名、管理现场签到与补签。前往 <a href="#/org/activities">我的活动</a> 开始。</p>
          </div>`}
        </div>

        <div class="grid" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>基本资料</h3></div>
            <div class="card-body">
              <form id="profile-form">
                <div class="form-grid">
                  <div class="form-row"><label>姓名</label>
                    <input class="input" name="name" value="${esc(me.name)}" /></div>
                  <div class="form-row"><label>学号</label>
                    <input class="input" value="${esc(me.studentNo)}" disabled /></div>
                  <div class="form-row"><label>校园邮箱</label>
                    <input class="input" value="${esc(me.email)}" disabled /></div>
                  <div class="form-row"><label>手机号</label>
                    <input class="input" name="phone" value="${esc(me.phone || '')}" placeholder="11 位手机号" /></div>
                  <div class="form-row"><label>学院</label>
                    <select class="select" name="college">
                      <option value="">未填写</option>
                      ${(meta.colleges || []).map((c) => `<option ${me.college === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                    </select>
                    <div class="hint">修改学院后工时统计口径随之变化</div></div>
                  <div class="form-row"><label>年级</label>
                    <select class="select" name="grade">
                      <option value="">未填写</option>
                      ${['2022级', '2023级', '2024级', '2025级', '2026级'].map((g) => `<option ${me.grade === g ? 'selected' : ''}>${g}</option>`).join('')}
                    </select></div>
                </div>
                <button class="btn btn-primary" type="submit">保存资料</button>
              </form>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>修改密码</h3></div>
            <div class="card-body">
              <form id="pwd-form">
                <div class="form-grid">
                  <div class="form-row"><label>原密码</label>
                    <input class="input" type="password" name="oldPassword" autocomplete="current-password" /></div>
                  <div class="form-row"><label>新密码</label>
                    <input class="input" type="password" name="newPassword" placeholder="6—32 位" /></div>
                </div>
                <button class="btn" type="submit">更新密码</button>
              </form>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>按学期工时</h3></div>
            <div class="card-body">
              ${bySemester.items.map((s) => `<div class="flex between" style="padding:8px 0;border-bottom:1px solid #f1f5fa">
                <span>${esc(s.displayName)} ${s.isCurrent ? tag('当前', 'tag-blue') : ''}</span>
                <b class="mono">${hours(s.hours)} h</b>
              </div>`).join('')}
              <div class="flex between mt-12"><b>累计</b><b class="mono">${hours(bySemester.total)} h</b></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>账号与登录</h3></div>
            <div class="card-body">
              <div class="flex gap-10" style="align-items:center">
                <div class="avatar-lg" style="width:44px;height:44px;border-radius:13px;font-size:15px">
                  ${esc(me.name.slice(-2))}
                </div>
                <div style="min-width:0">
                  <div style="font-weight:600">${esc(me.name)}</div>
                  <div class="small muted">${esc(me.studentNo)} · ${esc(ROLE_LABEL(me.role))}</div>
                </div>
                <span class="tag tag-green" style="margin-left:auto">已登录</span>
              </div>
              <div class="divider"></div>
              <div class="flex between small">
                <span class="muted">登录账号</span><span class="mono">${esc(me.studentNo)}</span>
              </div>
              <div class="flex between small mt-8">
                <span class="muted">最近登录</span><span>${esc(fmtDateTime(me.lastLoginAt))}</span>
              </div>
              <button class="btn btn-danger btn-block mt-16" data-switch-account>
                ${icon('logout', 15)} 退出登录 / 切换账号
              </button>
              <p class="small muted mt-8">退出后将返回登录页，可用其他学号重新登录；未提交的表单内容不会保留。</p>
            </div>
          </div>
        </div>
      </div>`;
    },

    mount(root) {
      const pf = root.querySelector('#profile-form');
      if (pf) {
        pf.onsubmit = async (e) => {
          e.preventDefault();
          const v = new FormData(pf);
          try {
            const res = await API.put('/api/profile', {
              name: v.get('name'), phone: v.get('phone'),
              college: v.get('college'), grade: v.get('grade'),
            });
            window.App.user = { ...window.App.user, ...res.user };
            toast('资料已保存', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      }

      const pw = root.querySelector('#pwd-form');
      if (pw) {
        pw.onsubmit = async (e) => {
          e.preventDefault();
          const v = new FormData(pw);
          try {
            await API.post('/api/auth/change-password', {
              oldPassword: v.get('oldPassword'), newPassword: v.get('newPassword'),
            });
            toast('密码已更新', 'success');
            pw.reset();
          } catch (err) { toast(err.message, 'error'); }
        };
      }

      const applyForm = root.querySelector('#apply-form');

      const switchBtn = root.querySelector('[data-switch-account]');
      if (switchBtn) switchBtn.onclick = () => window.App.logout();

      if (applyForm) {
        applyForm.onsubmit = async (e) => {
          e.preventDefault();
          const v = new FormData(applyForm);
          try {
            await API.post('/api/organizer/apply', {
              organizationName: v.get('organizationName'),
              college: v.get('college'),
              reason: v.get('reason'),
            });
            toast('申请已提交，请等待校团委审核', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      }
    },
  };

  function ROLE_LABEL(role) {
    return { student: '学生志愿者', organizer: '活动组织者', admin: '校团委管理员' }[role] || role;
  }

  function renderApplyBlock(app) {
    if (!app) {
      return `<p class="small muted">社团或学院活动负责人可申请开通活动发布权限。</p>
        <form id="apply-form" class="mt-16">
          <div class="form-row"><label>社团 / 组织名称 <span class="req">*</span></label>
            <input class="input" name="organizationName" placeholder="如：青年志愿者协会" /></div>
          <div class="form-row"><label>所属学院</label>
            <select class="select" name="college">
              <option value="">请选择</option>
              ${(window.App.meta.colleges || []).map((c) => `<option>${esc(c)}</option>`).join('')}
            </select></div>
          <div class="form-row"><label>申请理由</label>
            <textarea class="textarea" name="reason" style="min-height:72px" placeholder="简要说明你负责的活动类型与发布需求"></textarea></div>
          <button class="btn btn-primary btn-block" type="submit">提交申请</button>
        </form>`;
    }
    if (app.status === 'pending') {
      return `<div class="tag tag-amber" style="padding:8px 12px">申请审核中</div>
        <p class="small muted mt-12">你申请的「${esc(app.organization_name)}」正在等待校团委审核，审核结果会通过站内通知告知。</p>`;
    }
    if (app.status === 'approved') {
      return `<div class="tag tag-green" style="padding:8px 12px">申请已通过</div>
        <p class="small muted mt-12">刷新页面后即可在左侧看到「组织者工作台」。</p>`;
    }
    return `<div class="tag tag-red" style="padding:8px 12px">申请未通过</div>
      <p class="small muted mt-12">原因：${esc(app.review_comment || '未说明')}</p>
      <a class="btn btn-block mt-12" href="#/profile">重新申请</a>`;
  }

  window.Views = window.Views || {};
  window.Views.student = {
    home: Home,
    activities: Activities,
    activityDetail: ActivityDetail,
    myHours: MyHours,
    appeals: Appeals,
    notifications: Notifications,
    profile: Profile,
  };
  window.Views.activityCard = activityCard;
  window.Views.openAppealModal = openAppealModal;
})();
