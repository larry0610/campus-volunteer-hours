/* 组织者端视图 */
(function () {
  const {
    esc, icon, fmtDate, fmtDateTime, fmtRange, relative, hours, duration,
    tag, statusTag, activityStatusTag, enrollStatusTag, appealStatusTag, hoursStatusTag,
    toast, modal, confirm, emptyState, pager, bindPager,
  } = UI;

  const STATUS_TABS = [
    ['', '全部'],
    ['pending', '待审核'],
    ['approved', '已上架'],
    ['draft', '草稿'],
    ['rejected', '已驳回'],
    ['finished', '已结束'],
    ['offline', '已下架'],
  ];

  // ============================================================
  // 组织者工作台
  // ============================================================
  const Dashboard = {
    async render() {
      const d = await API.get('/api/organizer/dashboard');
      const t = d.totals;
      const me = window.App.user;

      return `<div class="page-head">
        <div><h1>组织者工作台</h1>
          <p>${esc(me.name)} · 管理你发布的志愿活动、报名与现场签到</p></div>
        <div class="actions"><a class="btn btn-primary" href="#/org/activity/new">${icon('plus', 15)} 发布活动</a></div>
      </div>

      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card stat-card">
          <div class="stat-ico">${icon('calendar', 18)}</div>
          <div class="label">我的活动</div>
          <div class="value">${t.activities}<small>场</small></div>
          <div class="foot">待审核 0</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:var(--accent-soft);color:#059669">${icon('users', 18)}</div>
          <div class="label">累计报名</div>
          <div class="value">${t.applies}<small>人次</small></div>
          <div class="foot">已确认 ${t.approved} 人次</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:#fff7e6;color:#b45309">${icon('checkCircle', 18)}</div>
          <div class="label">签到率</div>
          <div class="value">${t.checkinRate}<small>%</small></div>
          <div class="foot">签到 ${t.checkedIn} · 签退 ${t.checkedOut}</div>
        </div>
        <div class="card stat-card">
          <div class="stat-ico" style="background:#f3eeff;color:#7c3aed">${icon('clock', 18)}</div>
          <div class="label">累计发放工时</div>
          <div class="value">${hours(t.hours)}<small>小时</small></div>
          <div class="foot">异常记录 ${t.anomalies} 条</div>
        </div>
      </div>

      ${d.pendingApplies || d.pendingSupplements ? `<div class="card card-pad" style="margin-bottom:16px;border-color:#fde68a;background:#fffdf5">
        <div class="flex wrap gap-10">
          <span style="color:var(--warning)">${icon('alert', 18)}</span>
          <b>待办提醒：</b>
          ${d.pendingApplies ? `<span>${d.pendingApplies} 条报名待确认</span>` : ''}
          ${d.pendingSupplements ? `<a href="#/org/supplements">${d.pendingSupplements} 条补签待处理</a>` : ''}
          <a class="btn btn-sm ml-auto" href="#/org/activities">去处理</a>
        </div>
      </div>` : ''}

      <div class="card">
        <div class="card-head"><h3>活动概览</h3>
          <div class="right"><span class="sub">报名率 = 报名人数 / 招募人数；签到率 = 签到人数 / 已确认人数</span></div>
        </div>
        <div class="table-wrap">
          ${d.items.length ? `<table class="data">
            <thead><tr>
              <th>活动</th><th>服务时间</th><th>状态</th><th>报名 / 招募</th>
              <th>报名率</th><th>签到率</th><th>工时</th><th>操作</th>
            </tr></thead>
            <tbody>${d.items.map((a) => `<tr>
              <td><div style="font-weight:500">${esc(a.title)}</div>
                <div class="small muted">${esc(fmtDateTime(a.startTime))}</div></td>
              <td class="nowrap small">${esc(fmtRange(a.startTime, a.endTime, false))}</td>
              <td>${activityStatusTag(a.status)}</td>
              <td class="mono">${a.applies} / ${a.recruitCount}</td>
              <td><div class="flex gap-6"><div class="progress" style="width:56px"><i style="width:${Math.min(100, a.enrollRate)}%"></i></div>
                <span class="small mono">${a.enrollRate}%</span></div></td>
              <td><div class="flex gap-6"><div class="progress" style="width:56px"><i style="width:${Math.min(100, a.checkinRate)}%;background:linear-gradient(90deg,#60a5fa,#2563eb)"></i></div>
                <span class="small mono">${a.checkinRate}%</span></div></td>
              <td class="mono">${hours(a.hours)} h</td>
              <td class="nowrap"><a class="btn btn-sm" href="#/org/activity/${a.id}/manage">管理</a></td>
            </tr>`).join('')}</tbody>
          </table>` : emptyState('还没有发布活动', '点击右上角「发布活动」创建第一场志愿活动', 'calendar')}
        </div>
      </div>`;
    },
  };

  // ============================================================
  // 我的活动
  // ============================================================
  const Activities = {
    async render(ctx) {
      const status = ctx.query.get('status') || '';
      const page = ctx.query.get('page') || 1;
      const params = new URLSearchParams({ scope: 'mine', pageSize: '12', page });
      if (status) params.set('status', status);
      const data = await API.get(`/api/activities?${params}`);

      return `<div class="page-head">
        <div><h1>我的活动</h1><p>共 ${data.total} 场活动</p></div>
        <div class="actions">
          <a class="btn" href="#/org">${icon('chart', 15)} 工作台</a>
          <a class="btn btn-primary" href="#/org/activity/new">${icon('plus', 15)} 发布活动</a>
        </div>
      </div>

      <div class="tabs">
        ${STATUS_TABS.map(([k, label]) => `<a class="tab ${status === k ? 'active' : ''}" href="#/org/activities${k ? `?status=${k}` : ''}">${label}</a>`).join('')}
      </div>

      <div class="card">
        <div class="table-wrap">
          ${data.items.length ? `<table class="data">
            <thead><tr><th>活动</th><th>类型</th><th>服务时间</th><th>报名</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${data.items.map((a) => `<tr>
              <td><a href="#/activity/${a.id}" style="font-weight:500">${esc(a.title)}</a>
                <div class="small muted">${esc(a.location)}</div></td>
              <td>${tag(a.type, 'tag-blue')}</td>
              <td class="small nowrap">${esc(fmtDateTime(a.startTime))}<div class="muted">${esc(fmtRange(a.startTime, a.endTime, false))}</div></td>
              <td class="mono">${a.approvedCount}/${a.recruitCount}</td>
              <td>${activityStatusTag(a.status)}
                ${a.status === 'rejected' && a.reviewComment ? `<div class="small muted" style="max-width:220px">${esc(a.reviewComment)}</div>` : ''}</td>
              <td class="nowrap">
                <a class="btn btn-sm" href="#/org/activity/${a.id}/manage">管理</a>
                ${['draft', 'rejected'].includes(a.status) ? `
                  <a class="btn btn-sm" href="#/org/activity/${a.id}/edit">编辑</a>
                  <button class="btn btn-sm btn-primary" data-submit-review="${a.id}">提交审核</button>` : ''}
                ${['approved', 'pending'].includes(a.status) ? `<button class="btn btn-sm btn-danger" data-offline="${a.id}">下架</button>` : ''}
              </td>
            </tr>`).join('')}</tbody>
          </table>` : emptyState('该状态下暂无活动', '', 'calendar')}
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/org/activities?${p}`);
      });
      root.querySelectorAll('[data-offline]').forEach((b) => {
        b.onclick = async () => {
          const ok = await confirm('下架活动', '下架后学生端不再展示该活动，已产生的报名与工时记录不受影响。', '确认下架');
          if (!ok) return;
          try {
            await API.post(`/api/activities/${b.dataset.offline}/offline`);
            toast('活动已下架', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      root.querySelectorAll('[data-submit-review]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          try {
            await API.post(`/api/activities/${b.dataset.submitReview}/submit`);
            toast('已提交审核，请等待团委审核', 'success');
            window.App.render();
          } catch (err) {
            b.disabled = false;
            if (err.payload && err.payload.needEdit) {
              toast(err.message, 'error', 4200);
            } else {
              toast(err.message, 'error');
            }
          }
        };
      });
    },
  };

  // ============================================================
  // 发布 / 编辑活动
  // ============================================================
  const Editor = {
    async render(ctx) {
      const editing = !!ctx.id;
      let a = null;
      if (editing) a = await API.get(`/api/activities/${ctx.id}`);
      const meta = window.App.meta;
      const v = (key, fallback = '') => (a ? (a[key] !== undefined && a[key] !== null ? a[key] : fallback) : fallback);
      const dt = (key) => (a && a[key] ? String(a[key]).replace(' ', 'T').slice(0, 16) : '');

      return `<div class="page-head">
        <div><h1>${editing ? '编辑活动' : '发布志愿活动'}</h1>
          <p>填写活动信息后提交校团委审核，审核通过即可在学生端展示</p></div>
        <div class="actions"><a class="btn" href="#/org/activities">返回列表</a></div>
      </div>

      <form id="activity-form" class="grid" style="grid-template-columns:1.6fr 1fr;align-items:start">
        <div class="grid" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>基本信息</h3></div>
            <div class="card-body">
              <div class="form-row"><label>活动名称 <span class="req">*</span></label>
                <input class="input" name="title" value="${esc(v('title'))}" placeholder="如：图书馆书架整理志愿服务" maxlength="100" required /></div>
              <div class="form-grid">
                <div class="form-row"><label>活动类型 <span class="req">*</span></label>
                  <select class="select" name="type">
                    ${(meta.activityTypes || []).map((t) => `<option ${v('type') === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
                  </select></div>
                <div class="form-row"><label>所属 / 面向学院</label>
                  <select class="select" name="college">
                    <option value="">不限学院</option>
                    ${(meta.colleges || []).map((c) => `<option ${v('college') === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                  </select></div>
                <div class="form-row full"><label>服务地点 <span class="req">*</span></label>
                  <input class="input" name="location" value="${esc(v('location'))}" placeholder="如：敬文图书馆三楼" required /></div>
                <div class="form-row"><label>主办社团 / 组织</label>
                  <input class="input" name="organizationName" value="${esc(v('organizationName'))}" placeholder="如：青年志愿者协会" /></div>
                <div class="form-row"><label>招募人数 <span class="req">*</span></label>
                  <input class="input" name="recruitCount" type="number" min="1" max="2000" value="${v('recruitCount', 20)}" required /></div>
              </div>
              <div class="form-row"><label>活动简介</label>
                <textarea class="textarea" name="description" placeholder="说明服务内容、注意事项等">${esc(v('description'))}</textarea></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><h3>时间设置</h3><div class="right sub">签到窗口需覆盖服务时间</div></div>
            <div class="card-body">
              <div class="form-grid">
                <div class="form-row"><label>服务开始时间 <span class="req">*</span></label>
                  <input class="input" name="startTime" type="datetime-local" value="${dt('startTime')}" required /></div>
                <div class="form-row"><label>服务结束时间 <span class="req">*</span></label>
                  <input class="input" name="endTime" type="datetime-local" value="${dt('endTime')}" required /></div>
                <div class="form-row"><label>报名开始时间 <span class="req">*</span></label>
                  <input class="input" name="enrollStart" type="datetime-local" value="${dt('enrollStart')}" required /></div>
                <div class="form-row"><label>报名截止时间 <span class="req">*</span></label>
                  <input class="input" name="enrollEnd" type="datetime-local" value="${dt('enrollEnd')}" required /></div>
                <div class="form-row"><label>签到开放时间 <span class="req">*</span></label>
                  <input class="input" name="checkinOpen" type="datetime-local" value="${dt('checkinOpen')}" required /></div>
                <div class="form-row"><label>签到截止时间 <span class="req">*</span></label>
                  <input class="input" name="checkinClose" type="datetime-local" value="${dt('checkinClose')}" required /></div>
              </div>
            </div>
          </div>
        </div>

        <div class="grid" style="gap:16px">
          <div class="card card-pad">
            <h3>提交</h3>
            <p class="small muted mt-8">提交后活动进入「待审核」，校团委审核通过前不会在学生端展示。</p>
            <div class="divider"></div>
            <button class="btn btn-primary btn-block" type="submit" data-submit="1">${editing ? '保存并提交审核' : '提交审核'}</button>
            <button class="btn btn-block mt-8" type="submit" data-submit="0">保存为草稿</button>
            <div id="form-errors" class="mt-12"></div>
          </div>
          <div class="card">
            <div class="card-head"><h3>发布须知</h3></div>
            <div class="card-body small muted" style="line-height:1.9">
              <p>· 活动须为公益性志愿服务，商业推广类活动不予通过。</p>
              <p>· 报名截止时间不得晚于服务开始时间。</p>
              <p>· 签到窗口应覆盖服务时间，建议提前 30 分钟开放。</p>
              <p>· 现场签到采用「二维码 + 口令 + 时间窗」校验，二维码每 60 秒自动轮换，活动发布后系统自动生成口令。</p>
              <p>· 工时按实际签到签退时长核算，封顶为计划时长。</p>
            </div>
          </div>
        </div>
      </form>`;
    },

    mount(root, ctx) {
      const form = root.querySelector('#activity-form');
      const errBox = root.querySelector('#form-errors');
      // 1 = 提交审核，0 = 保存草稿；统一用数字，避免布尔与数字混用
      let submitMode = 1;

      form.querySelectorAll('[data-submit]').forEach((b) => {
        b.onclick = () => { submitMode = b.dataset.submit === '1' ? 1 : 0; };
      });

      form.onsubmit = async (e) => {
        e.preventDefault();
        // 以实际被点击的按钮为准（回车提交时回退到 submitMode）
        let mode = submitMode;
        if (e.submitter && e.submitter.dataset && e.submitter.dataset.submit !== undefined) {
          mode = e.submitter.dataset.submit === '1' ? 1 : 0;
        }
        const willSubmit = mode === 1;
        const v = new FormData(form);
        const payload = {
          title: v.get('title'),
          type: v.get('type'),
          college: v.get('college') || null,
          organizationName: v.get('organizationName') || null,
          location: v.get('location'),
          recruitCount: Number(v.get('recruitCount')),
          description: v.get('description'),
          startTime: v.get('startTime'),
          endTime: v.get('endTime'),
          enrollStart: v.get('enrollStart'),
          enrollEnd: v.get('enrollEnd'),
          checkinOpen: v.get('checkinOpen'),
          checkinClose: v.get('checkinClose'),
          unitHours: 1,
          submit: willSubmit,
        };
        errBox.innerHTML = '';
        try {
          if (ctx.id) {
            await API.put(`/api/activities/${ctx.id}`, payload);
            toast(willSubmit ? '已提交审核' : '草稿已保存', 'success');
          } else {
            await API.post('/api/activities', payload);
            toast(willSubmit ? '已提交审核，请等待团委审核' : '草稿已保存', 'success');
          }
          window.App.navigate('/org/activities');
        } catch (err) {
          const errors = err.payload && err.payload.errors;
          errBox.innerHTML = `<div class="tag tag-red" style="display:block;padding:10px;white-space:normal;line-height:1.8">
            ${esc(err.message)}${errors && errors.length ? `<ul style="margin:8px 0 0 18px">${errors.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          </div>`;
          toast(err.message, 'error');
        }
      };
    },
  };

  // ============================================================
  // 活动管理（报名审核 / 名单 / 签到看板 / 二维码）
  // ============================================================
  const Manage = {
    async render(ctx) {
      const tab = ctx.query.get('tab') || 'enroll';
      const a = await API.get(`/api/activities/${ctx.id}`);
      const tabs = [
        ['enroll', '报名审核'],
        ['roster', '报名名单'],
        ['board', '签到看板'],
        ['qr', '签到二维码'],
        ['supplement', '补签处理'],
      ];
      let body = '';

      if (tab === 'enroll') {
        const list = await API.get(`/api/activities/${ctx.id}/participants`);
        const pending = list.items.filter((x) => x.status === 'pending');
        const others = list.items.filter((x) => x.status !== 'pending');
        body = `<div class="toolbar">
            <div class="grow small muted">待确认 ${pending.length} 条 · 已确认 ${list.items.filter((x) => x.status === 'approved').length} 条</div>
            <button class="btn btn-sm" data-batch="approve" ${pending.length ? '' : 'disabled'}>${icon('check', 13)} 全部确认</button>
            <button class="btn btn-sm btn-danger" data-batch="reject" ${pending.length ? '' : 'disabled'}>全部驳回</button>
          </div>
          ${pending.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>姓名</th><th>学号</th><th>学院 / 年级</th><th>联系方式</th><th>报名时间</th><th>操作</th></tr></thead>
            <tbody>${pending.map((p) => `<tr>
              <td><b>${esc(p.name)}</b></td><td class="mono">${esc(p.studentNo)}</td>
              <td>${esc(p.college || '')}<div class="small muted">${esc(p.grade || '')}</div></td>
              <td class="small">${esc(p.phone)}</td>
              <td class="small nowrap">${esc(fmtDateTime(p.appliedAt))}</td>
              <td class="nowrap">
                <button class="btn btn-sm btn-primary" data-review="${p.enrollmentId}" data-approve="1">确认</button>
                <button class="btn btn-sm btn-danger" data-review="${p.enrollmentId}" data-approve="0">驳回</button>
              </td>
            </tr>`).join('')}</tbody></table></div>` : emptyState('没有待确认的报名', '所有报名均已处理')}
          ${others.length ? `<div class="divider"></div>
            <h4 class="mb-8" style="font-size:13px;color:var(--ink-3)">已处理的报名</h4>
            <div class="table-wrap"><table class="data">
              <thead><tr><th>姓名</th><th>学号</th><th>学院</th><th>状态</th><th>处理时间</th></tr></thead>
              <tbody>${others.map((p) => `<tr>
                <td>${esc(p.name)}</td><td class="mono">${esc(p.studentNo)}</td>
                <td class="small">${esc(p.college || '')}</td>
                <td>${enrollStatusTag(p.status)}</td>
                <td class="small muted nowrap">${esc(fmtDateTime(p.reviewedAt))}</td>
              </tr>`).join('')}</tbody></table></div>` : ''}`;
      }

      if (tab === 'roster') {
        const list = await API.get(`/api/activities/${ctx.id}/participants`);
        body = `<div class="toolbar">
            <div class="grow small muted">共 ${list.items.length} 条报名记录</div>
            <a class="btn" href="/api/activities/${ctx.id}/export?mask=1" data-export>${icon('download', 14)} 导出名单（脱敏）</a>
            ${window.App.user.role === 'admin' ? `<a class="btn" href="/api/activities/${ctx.id}/export?mask=0" data-export>${icon('download', 14)} 导出完整名单</a>` : ''}
          </div>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>姓名</th><th>学号</th><th>学院</th><th>联系方式</th><th>报名状态</th><th>签到</th><th>签退</th><th>工时</th></tr></thead>
            <tbody>${list.items.map((p) => `<tr>
              <td>${esc(p.name)}</td><td class="mono">${esc(p.studentNo)}</td>
              <td class="small">${esc(p.college || '')}</td>
              <td class="small">${esc(p.phone)}</td>
              <td>${enrollStatusTag(p.status)}</td>
              <td class="small nowrap">${p.checkinAt ? esc(fmtDateTime(p.checkinAt, false)) : '<span class="muted">—</span>'}</td>
              <td class="small nowrap">${p.checkoutAt ? esc(fmtDateTime(p.checkoutAt, false)) : '<span class="muted">—</span>'}</td>
              <td class="mono">${p.hours === null ? '—' : `${hours(p.hours)} h`}</td>
            </tr>`).join('')}</tbody></table></div>`;
      }

      if (tab === 'board') {
        const board = await API.get(`/api/activities/${ctx.id}/checkin-board`);
        body = `<div class="grid grid-4 mb-16">
            <div class="card stat-card"><div class="label">应到</div><div class="value">${board.shouldAttend}</div></div>
            <div class="card stat-card"><div class="label">已签到</div><div class="value" style="color:var(--accent)">${board.checkedIn}</div>
              <div class="foot">未签到 ${board.notCheckedIn}</div></div>
            <div class="card stat-card"><div class="label">已签退</div><div class="value" style="color:var(--primary)">${board.checkedOut}</div>
              <div class="foot">未签退 ${board.notCheckedOut}</div></div>
            <div class="card stat-card"><div class="label">自动刷新</div><div class="value" style="font-size:16px">每 30 秒</div>
              <div class="foot" id="board-time">${esc(board.serverTime)}</div></div>
          </div>
          <div class="toolbar"><div class="grow"></div>
            <button class="btn btn-sm" data-refresh-board>${icon('refresh', 14)} 刷新</button></div>
          <div class="table-wrap"><table class="data">
            <thead><tr><th>姓名</th><th>学号</th><th>学院</th><th>签到</th><th>签退</th><th>方式</th><th>现场操作</th></tr></thead>
            <tbody>${board.items.map((p) => `<tr>
              <td>${esc(p.name)}</td><td class="mono">${esc(p.studentNo)}</td>
              <td class="small">${esc(p.college || '')}</td>
              <td class="small">${p.checkedIn ? `<span class="tag tag-green">${esc(fmtDateTime(p.checkinAt, false))}</span>` : '<span class="tag tag-gray">未签到</span>'}</td>
              <td class="small">${p.checkedOut ? `<span class="tag tag-blue">${esc(fmtDateTime(p.checkoutAt, false))}</span>` : '<span class="tag tag-gray">未签退</span>'}</td>
              <td class="small">${p.source === 'supplement' ? tag('补签', 'tag-amber') : '扫码'}</td>
              <td class="nowrap">
                ${!p.checkedIn ? `<button class="btn btn-sm" data-manual="${p.studentNo}" data-name="${esc(p.name)}" data-action="checkin">补签到</button>` : ''}
                ${p.checkedIn && !p.checkedOut ? `<button class="btn btn-sm" data-manual="${p.studentNo}" data-name="${esc(p.name)}" data-action="checkout">补签退</button>` : ''}
                ${!p.checkedIn || p.checkedOut ? '<span class="muted small">—</span>' : ''}
              </td>
            </tr>`).join('')}</tbody></table></div>
          <p class="small muted mt-12">手工补登将记录操作人与理由，并写入操作日志。</p>`;
      }

      if (tab === 'qr') {
        body = `<div class="grid" style="grid-template-columns:1fr 1fr;max-width:860px">
            <div class="card card-pad text-center">
              <div class="checkin-qr">
                <img id="qr-img" src="/api/activities/${ctx.id}/qrcode" alt="签到二维码" style="width:280px;height:280px" />
                <div class="qr-bar" style="width:280px"><i id="qr-progress" style="width:100%"></i></div>
                <div class="qr-countdown" id="qr-count">${icon('refresh', 13)} <span>60 秒后轮换</span></div>
              </div>
              <div class="flex gap-8 mt-16" style="justify-content:center">
                <button class="btn btn-sm" data-refresh>${icon('refresh', 14)} 立即刷新</button>
                <a class="btn btn-sm" id="open-checkin-page" target="_blank" href="#">${icon('eye', 14)} 打开签到页</a>
              </div>
            </div>
            <div class="grid" style="gap:16px">
              <div class="card card-pad">
                <div class="label muted small">现场活动口令</div>
                <div class="mono" style="font-size:38px;letter-spacing:10px;font-weight:650;margin-top:6px">${esc(a.checkinPassword || '—')}</div>
                <p class="small muted mt-8">口令错误 3 次将锁定 1 分钟</p>
              </div>
              <div class="card card-pad">
                <div class="small"><span class="muted">签到开放：</span>${esc(fmtDateTime(a.checkinOpen))}</div>
                <div class="small mt-8"><span class="muted">签到截止：</span>${esc(fmtDateTime(a.checkinClose))}</div>
                <div class="small mt-8"><span class="muted">当前状态：</span>
                  ${a.state.checkinStatus === 'open' ? tag('签到进行中', 'tag-green') : tag(a.state.checkinStatus === 'not_started' ? '未开始' : '已结束', 'tag-gray')}</div>
              </div>
              <div class="card card-pad small muted" style="line-height:1.85">
                <p>· 现场请让学生扫描大屏上的二维码，并输入上方的活动口令。</p>
                <p>· 二维码每 60 秒自动轮换，过期扫码会提示重新扫描。</p>
                <p>· 同一设备 10 秒内重复扫码只记一次。</p>
              </div>
            </div>
          </div>`;
      }

      if (tab === 'supplement') {
        const rows = await API.get('/api/organizer/supplements?status=pending');
        const mine = rows.filter((r) => Number(r.activity_id) === Number(ctx.id));
        body = mine.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>学生</th><th>类型</th><th>补签时间</th><th>说明</th><th>提交时间</th><th>操作</th></tr></thead>
            <tbody>${mine.map((r) => `<tr>
              <td>${esc(r.name)}<div class="small muted">${esc(r.student_no)}</div></td>
              <td>${tag(r.type === 'checkin' ? '补签到' : '补签退', 'tag-amber')}</td>
              <td class="small">${esc(fmtDateTime(r.requested_at))}</td>
              <td class="small" style="max-width:320px">${esc(r.reason)}</td>
              <td class="small muted nowrap">${esc(fmtDateTime(r.created_at))}</td>
              <td class="nowrap">
                <button class="btn btn-sm btn-primary" data-supp="${r.id}" data-approve="1">通过</button>
                <button class="btn btn-sm btn-danger" data-supp="${r.id}" data-approve="0">驳回</button>
              </td>
            </tr>`).join('')}</tbody></table></div>`
          : emptyState('本场活动没有待处理的补签申请');
      }

      return `<div class="page-head">
        <div>
          <h1>${esc(a.title)}</h1>
          <p>${esc(fmtRange(a.startTime, a.endTime))} · ${esc(a.location)} · 已确认 ${a.approvedCount}/${a.recruitCount} 人</p>
        </div>
        <div class="actions">
          <a class="btn" href="#/activity/${a.id}">${icon('eye', 15)} 学生端预览</a>
          <a class="btn" href="#/org/activities">返回列表</a>
        </div>
      </div>
      <div class="tabs">
        ${tabs.map(([k, label]) => `<a class="tab ${tab === k ? 'active' : ''}" href="#/org/activity/${a.id}/manage?tab=${k}">${label}</a>`).join('')}
      </div>
      <div class="card card-pad">${body}</div>`;
    },

    mount(root, ctx) {
      const reload = (tab) => window.App.navigate(`/org/activity/${ctx.id}/manage?tab=${tab || (ctx.query.get('tab') || 'enroll')}`);

      // 报名审核
      root.querySelectorAll('[data-review]').forEach((b) => {
        b.onclick = async () => {
          const approve = b.dataset.approve === '1';
          let reason = '';
          if (!approve) {
            reason = await promptReason('驳回报名', '请填写驳回原因');
            if (reason === null) return;
          }
          try {
            await API.post(`/api/activities/${ctx.id}/enrollments/${b.dataset.review}/review`, { approve, reason });
            toast(approve ? '已确认报名' : '已驳回', 'success');
            reload('enroll');
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      root.querySelectorAll('[data-batch]').forEach((b) => {
        b.onclick = async () => {
          const action = b.dataset.batch;
          const list = await API.get(`/api/activities/${ctx.id}/participants`);
          const ids = list.items.filter((x) => x.status === 'pending').map((x) => x.enrollmentId);
          if (!ids.length) return;
          let reason = '';
          if (action === 'reject') {
            reason = await promptReason('批量驳回', `将驳回 ${ids.length} 条报名，请填写原因`);
            if (reason === null) return;
          }
          try {
            const r = await API.post(`/api/activities/${ctx.id}/enrollments/batch`, { ids, action, reason });
            toast(`已处理 ${r.updated} 条报名`, 'success');
            reload('enroll');
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      // 导出
      root.querySelectorAll('[data-export]').forEach((a) => {
        a.onclick = async (e) => {
          e.preventDefault();
          try {
            await API.download(a.getAttribute('href'), '报名名单.xlsx');
            toast('名单已导出', 'success');
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      // 现场补登
      root.querySelectorAll('[data-manual]').forEach((b) => {
        b.onclick = () => {
          modal({
            title: `手工补登${b.dataset.action === 'checkin' ? '签到' : '签退'}`,
            body: `<p class="muted small mb-16">为 <b>${esc(b.dataset.name)}</b>（学号 ${esc(b.dataset.manual)}）补登${b.dataset.action === 'checkin' ? '签到' : '签退'}，操作将留痕。</p>
              <div class="form-row"><label>补登理由 <span class="req">*</span></label>
                <textarea class="textarea" id="manual-reason" placeholder="如：学生手机无法扫码，现场核对学生证后手动登记"></textarea></div>`,
            okText: '确认补登',
            onOk: async () => {
              const reason = document.getElementById('manual-reason').value.trim();
              if (reason.length < 2) { toast('请填写理由', 'warn'); return false; }
              const list = await API.get(`/api/activities/${ctx.id}/checkin-board`);
              const target = list.items.find((x) => x.studentNo === b.dataset.manual);
              if (!target) { toast('未找到该学生', 'error'); return false; }
              const roster = await API.get(`/api/activities/${ctx.id}/participants`);
              const student = roster.items.find((x) => x.studentNo === b.dataset.manual);
              if (!student) { toast('未找到该学生', 'error'); return false; }
              await API.post(`/api/activities/${ctx.id}/manual-checkin`, {
                userId: student.userId, action: b.dataset.action, reason,
              });
              toast('补登成功', 'success');
              reload('board');
              return true;
            },
          });
        };
      });

      const refreshBtn = root.querySelector('[data-refresh-board]');
      if (refreshBtn) refreshBtn.onclick = () => reload('board');

      // S17 接收标准：签到看板每 30 秒自动刷新
      if ((ctx.query.get('tab') || 'enroll') === 'board') {
        const timer = setInterval(() => window.App.autoRefresh(), 30000);
        window.addEventListener('hashchange', () => clearInterval(timer), { once: true });
      }

      // 补签审核
      root.querySelectorAll('[data-supp]').forEach((b) => {
        b.onclick = async () => {
          const approve = b.dataset.approve === '1';
          let comment = '';
          if (!approve) {
            comment = await promptReason('驳回补签', '请填写驳回原因');
            if (comment === null) return;
          }
          try {
            await API.post(`/api/supplements/${b.dataset.supp}/review`, { approve, comment });
            toast(approve ? '已通过补签' : '已驳回', 'success');
            reload('supplement');
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      // 二维码轮换
      const img = root.querySelector('#qr-img');
      if (img) {
        let left = 60;
        const bar = root.querySelector('#qr-progress');
        const label = root.querySelector('#qr-count span');
        const open = root.querySelector('#open-checkin-page');
        const refresh = async () => {
          try {
            const t = await API.get(`/api/activities/${ctx.id}/qr-token`);
            img.src = `/api/activities/${ctx.id}/qrcode?slice=${t.slice}&t=${Date.now()}`;
            if (open) open.href = t.url;
            left = t.expiresInSeconds;
          } catch (_) { /* ignore */ }
        };
        refresh();
        const timer = setInterval(() => {
          left -= 1;
          if (bar) bar.style.width = `${Math.max(0, (left / 60) * 100)}%`;
          if (label) label.textContent = left > 0 ? `${left} 秒后轮换` : '刷新中…';
          if (left <= 0) { left = 60; refresh(); }
        }, 1000);
        const manual = root.querySelector('[data-refresh]');
        if (manual) manual.onclick = async () => { left = 60; await refresh(); toast('二维码已刷新', 'success'); };
        window.addEventListener('hashchange', () => clearInterval(timer), { once: true });
      }
    },
  };

  function promptReason(title, hint, defaultValue = '') {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" style="width:min(460px,100%)">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="close">×</button></div>
        <div class="modal-body">
          <p class="small muted mb-16">${esc(hint)}</p>
          <textarea class="textarea" id="prompt-reason" placeholder="请输入原因（不少于 2 个字）">${esc(defaultValue)}</textarea>
        </div>
        <div class="modal-foot">
          <button class="btn" data-cancel>取消</button>
          <button class="btn btn-primary" data-ok>确定</button>
        </div>
      </div>`;
      document.body.appendChild(mask);
      const close = (v) => { mask.remove(); resolve(v); };
      mask.querySelector('.close').onclick = () => close(null);
      mask.querySelector('[data-cancel]').onclick = () => close(null);
      mask.addEventListener('click', (e) => { if (e.target === mask) close(null); });
      mask.querySelector('[data-ok]').onclick = () => {
        const v = mask.querySelector('#prompt-reason').value.trim();
        if (v.length < 2) { toast('请填写至少 2 个字的原因', 'warn'); return; }
        close(v);
      };
      setTimeout(() => mask.querySelector('#prompt-reason').focus(), 50);
    });
  }

  // ============================================================
  // 补签处理（全部活动）
  // ============================================================
  const Supplements = {
    async render(ctx) {
      const status = ctx.query.get('status') || 'pending';
      const rows = await API.get(`/api/organizer/supplements?status=${status}`);
      return `<div class="page-head">
        <div><h1>补签处理</h1><p>学生漏签时可提交补签申请，确认后重新核算工时</p></div>
      </div>
      <div class="tabs">
        <a class="tab ${status === 'pending' ? 'active' : ''}" href="#/org/supplements">待处理</a>
        <a class="tab ${status === 'approved' ? 'active' : ''}" href="#/org/supplements?status=approved">已通过</a>
        <a class="tab ${status === 'rejected' ? 'active' : ''}" href="#/org/supplements?status=rejected">已驳回</a>
      </div>
      <div class="card">
        <div class="table-wrap">
          ${rows.length ? `<table class="data">
            <thead><tr><th>学生</th><th>活动</th><th>类型</th><th>补签时间</th><th>说明</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${rows.map((r) => `<tr>
              <td>${esc(r.name)}<div class="small muted">${esc(r.student_no)}</div></td>
              <td class="small" style="max-width:200px">${esc(r.title)}</td>
              <td>${tag(r.type === 'checkin' ? '补签到' : '补签退', 'tag-amber')}</td>
              <td class="small nowrap">${esc(fmtDateTime(r.requested_at))}</td>
              <td class="small" style="max-width:280px">${esc(r.reason)}</td>
              <td>${r.status === 'pending' ? tag('待处理', 'tag-amber') : r.status === 'approved' ? tag('已通过', 'tag-green') : tag('已驳回', 'tag-red')}</td>
              <td class="nowrap">${r.status === 'pending' ? `
                <button class="btn btn-sm btn-primary" data-review="${r.id}" data-approve="1">通过</button>
                <button class="btn btn-sm btn-danger" data-review="${r.id}" data-approve="0">驳回</button>` : '—'}</td>
            </tr>`).join('')}</tbody></table></div>`
          : emptyState(status === 'pending' ? '没有待处理的补签申请' : '暂无记录')}
        </div>
      </div>`;
    },
    mount(root) {
      root.querySelectorAll('[data-review]').forEach((b) => {
        b.onclick = async () => {
          const approve = b.dataset.approve === '1';
          let comment = '';
          if (!approve) {
            comment = await promptReason('驳回补签', '请填写驳回原因');
            if (comment === null) return;
          }
          try {
            await API.post(`/api/supplements/${b.dataset.review}/review`, { approve, comment });
            toast(approve ? '已通过，工时已重新核算' : '已驳回', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    },
  };

  window.Views = window.Views || {};
  window.Views.organizer = {
    dashboard: Dashboard,
    activities: Activities,
    editor: Editor,
    manage: Manage,
    supplements: Supplements,
  };
})();
