/* 管理员端视图 */
(function () {
  const {
    esc, icon, fmtDate, fmtDateTime, fmtRange, relative, hours, duration,
    tag, statusTag, activityStatusTag, enrollStatusTag, appealStatusTag, hoursStatusTag,
    toast, modal, confirm, emptyState, pager, bindPager,
  } = UI;

  // ============================================================
  // 管理概览
  // ============================================================
  const Dashboard = {
    async render() {
      const [d, overview] = await Promise.all([
        API.get('/api/admin/dashboard'),
        API.get('/api/stats/overview'),
      ]);
      const todos = [
        { label: '待审核活动', value: d.pendingActivities, href: '#/admin/activities', icon: 'checkCircle', color: 'blue' },
        { label: '待受理申诉', value: d.openAppeals, href: '#/admin/appeals', icon: 'file', color: 'amber' },
        { label: '异常工时', value: d.anomalies, href: '#/admin/workhours?anomaly=1', icon: 'alert', color: 'red' },
        { label: '发布权限申请', value: d.pendingOrganizerApplications, href: '#/admin/applications', icon: 'shield', color: 'purple' },
      ];
      return `<div class="page-head">
        <div><h1>管理概览</h1><p>校团委视角：审核、申诉、异常复核与全校数据</p></div>
        <div class="actions"><a class="btn btn-primary" href="#/admin/reports">${icon('chart', 15)} 统计报表</a></div>
      </div>

      <div class="grid grid-4" style="margin-bottom:16px">
        ${todos.map((t) => `<a class="card stat-card" href="${t.href}" style="text-decoration:none;color:inherit">
          <div class="stat-ico" style="background:${{ blue: 'var(--primary-soft)', amber: 'var(--warning-soft)', red: 'var(--danger-soft)', purple: '#f3eeff' }[t.color]};color:${{ blue: 'var(--primary)', amber: '#b45309', red: 'var(--danger)', purple: '#7c3aed' }[t.color]}">
            ${icon(t.icon, 18)}</div>
          <div class="label">${esc(t.label)}</div>
          <div class="value">${t.value}<small>项</small></div>
          <div class="foot">点击处理 ${icon('arrowRight', 12)}</div>
        </a>`).join('')}
      </div>

      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card stat-card"><div class="label">活跃账号</div><div class="value">${d.activeUsers}<small>个</small></div></div>
        <div class="card stat-card"><div class="label">参与学生</div><div class="value">${overview.participants}<small>人</small></div><div class="foot">本学期有工时记录</div></div>
        <div class="card stat-card"><div class="label">累计工时</div><div class="value">${hours(overview.totalHours)}<small>小时</small></div></div>
        <div class="card stat-card"><div class="label">签到率</div><div class="value">${overview.checkinRate}<small>%</small></div>
          <div class="foot">签到 ${overview.checkedIn} / 报名 ${overview.applies}</div></div>
      </div>

      <div class="grid" style="grid-template-columns:1.2fr .8fr;align-items:start">
        <div class="card">
          <div class="card-head"><h3>快捷入口</h3></div>
          <div class="card-body">
            <div class="grid grid-2" style="gap:12px">
              ${[
    ['#/admin/activities', '活动审核', '审核组织者提交的活动', 'checkCircle'],
    ['#/admin/appeals', '申诉处理', '受理并回写工时', 'file'],
    ['#/admin/reports', '统计报表', '按学院、学期、类型统计', 'chart'],
    ['#/admin/users', '账号管理', '批量停用、重置密码', 'users'],
    ['#/admin/logs', '操作日志', '追溯审核与工时修改', 'list'],
    ['#/admin/settings', '规则配置', '调整工时核算参数', 'settings'],
  ].map(([href, title, desc, ico]) => `<a href="${href}" class="card card-pad" style="text-decoration:none;color:inherit;box-shadow:none">
                <div class="flex gap-10"><span class="stat-ico" style="float:none;width:32px;height:32px;border-radius:9px">${icon(ico, 16)}</span>
                  <div><b style="font-size:13.5px">${esc(title)}</b><div class="small muted">${esc(desc)}</div></div></div>
              </a>`).join('')}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h3>最近操作</h3></div>
          <div class="card-body" style="padding:8px 20px">
            ${d.recentActions.length ? d.recentActions.map((a) => `<div class="list-item">
              <div class="body"><div class="title small">${esc(ACTION_LABEL(a.action))}</div>
                <div class="desc">${esc(a.user_name || '系统')} · ${esc(a.target_type || '')}</div></div>
              <div class="time">${esc(relative(a.created_at))}</div>
            </div>`).join('') : emptyState('暂无操作记录')}
          </div>
        </div>
      </div>`;
    },
  };

  const ACTION_LABEL = (action) => ({
    'auth.login': '登录系统',
    'auth.logout': '退出登录',
    'auth.login_failed': '登录失败',
    'activity.create': '创建活动',
    'activity.approve': '审核通过活动',
    'activity.reject': '驳回活动',
    'activity.offline': '下架活动',
    'enrollment.approve': '确认报名',
    'enrollment.reject': '驳回报名',
    'enrollment.export': '导出报名名单',
    'checkin.checkin': '扫码签到',
    'checkin.checkout': '扫码签退',
    'appeal.create': '提交申诉',
    'appeal.approve': '申诉办结（更正）',
    'appeal.reject': '申诉办结（驳回）',
    'workhours.review_verified': '复核异常工时',
    'workhours.review_corrected': '修正工时',
    'config.update': '修改规则参数',
    'security.forbidden': '越权访问被拒绝',
    'user.batch_disabled': '批量停用账号',
    'user.batch_active': '批量启用账号',
    'user.reset_password': '重置密码',
  }[action] || action);

  // ============================================================
  // 活动审核
  // ============================================================
  const Activities = {
    async render(ctx) {
      const status = ctx.query.get('status') || 'pending';
      const page = ctx.query.get('page') || 1;
      const params = new URLSearchParams({ all: '1', pageSize: '15', page });
      if (status !== 'all') params.set('status', status);
      const data = await API.get(`/api/activities?${params}`);
      const tabs = [['pending', '待审核'], ['approved', '已通过'], ['rejected', '已驳回'], ['offline', '已下架'], ['all', '全部']];

      return `<div class="page-head">
        <div><h1>活动审核</h1><p>审核组织者提交的志愿活动，驳回时必须填写原因</p></div>
      </div>
      <div class="tabs">
        ${tabs.map(([k, label]) => `<a class="tab ${status === k ? 'active' : ''}" href="#/admin/activities?status=${k}">${label}</a>`).join('')}
      </div>
      <div class="card">
        <div class="table-wrap">
          ${data.items.length ? `<table class="data">
            <thead><tr><th>活动</th><th>组织者</th><th>服务时间</th><th>人数</th><th>状态</th><th>提交时间</th><th>操作</th></tr></thead>
            <tbody>${data.items.map((a) => `<tr>
              <td><a href="#/activity/${a.id}" style="font-weight:500">${esc(a.title)}</a>
                <div class="small muted">${esc(a.type)} · ${esc(a.location)}</div>
                ${a.status === 'rejected' && a.reviewComment ? `<div class="small" style="color:var(--danger)">${esc(a.reviewComment)}</div>` : ''}</td>
              <td class="small">${esc(a.organizerName)}<div class="muted">${esc(a.organizationName || '')}</div></td>
              <td class="small nowrap">${esc(fmtDateTime(a.startTime))}<div class="muted">${esc(fmtRange(a.startTime, a.endTime, false))}</div></td>
              <td class="mono">${a.recruitCount}</td>
              <td>${activityStatusTag(a.status)}</td>
              <td class="small muted nowrap">${esc(fmtDateTime(a.createdAt))}</td>
              <td class="nowrap">
                ${a.status === 'pending' ? `
                  <button class="btn btn-sm btn-primary" data-review="${a.id}" data-approve="1" data-title="${esc(a.title)}">通过</button>
                  <button class="btn btn-sm btn-danger" data-review="${a.id}" data-approve="0" data-title="${esc(a.title)}">驳回</button>`
    : `<a class="btn btn-sm" href="#/activity/${a.id}">查看</a>`}
              </td>
            </tr>`).join('')}</tbody>
          </table>` : emptyState('该状态下暂无活动', '', 'checkCircle')}
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/admin/activities?${p}`);
      });
      root.querySelectorAll('[data-review]').forEach((b) => {
        b.onclick = async () => {
          const approve = b.dataset.approve === '1';
          const title = b.dataset.title;
          modal({
            title: approve ? '审核通过' : '驳回活动',
            body: `<p class="muted small mb-16">活动：<b>${esc(title)}</b></p>
              <div class="form-row"><label>${approve ? '审核意见（可选）' : '驳回原因 <span class="req">*</span>'}</label>
                <textarea class="textarea" id="review-comment" placeholder="${approve ? '如：活动内容符合志愿服务认定范围' : '请说明不通过的原因，组织者可见'}">${approve ? '活动内容符合志愿服务认定范围，审核通过。' : ''}</textarea></div>`,
            okText: approve ? '通过并上架' : '确认驳回',
            danger: !approve,
            onOk: async () => {
              const comment = document.getElementById('review-comment').value.trim();
              if (!approve && comment.length < 4) { toast('驳回原因至少 4 个字', 'warn'); return false; }
              await API.post(`/api/activities/${b.dataset.review}/review`, { approve, comment });
              toast(approve ? '已通过，活动已上架' : '已驳回', 'success');
              window.App.render();
              return true;
            },
          });
        };
      });
    },
  };

  // ============================================================
  // 申诉处理
  // ============================================================
  const Appeals = {
    async render(ctx) {
      const status = ctx.query.get('status') || 'open';
      const data = await API.get(`/api/admin/appeals?status=${status}&pageSize=20${ctx.query.get('page') ? `&page=${ctx.query.get('page')}` : ''}`);
      return `<div class="page-head">
        <div><h1>申诉处理</h1><p>受理学生申诉，办结后自动回写工时（3 个工作日时限）</p></div>
        <div class="actions"><span class="tag tag-amber" style="padding:8px 12px">待处理 ${data.total} 条</span></div>
      </div>
      <div class="tabs">
        <a class="tab ${status === 'open' ? 'active' : ''}" href="#/admin/appeals?status=open">待办</a>
        <a class="tab ${status === 'approved' ? 'active' : ''}" href="#/admin/appeals?status=approved">已更正</a>
        <a class="tab ${status === 'rejected' ? 'active' : ''}" href="#/admin/appeals?status=rejected">未予调整</a>
        <a class="tab ${status === 'all' ? 'active' : ''}" href="#/admin/appeals?status=all">全部</a>
      </div>
      <div class="grid" style="gap:14px">
        ${data.items.length ? data.items.map((a) => `<div class="card card-pad">
          <div class="flex between wrap gap-10">
            <div>
              <div class="flex gap-8 wrap">
                <b>${esc(a.name)}</b><span class="small muted">${esc(a.studentNo)} · ${esc(a.college || '')}</span>
                ${appealStatusTag(a.status)}
                ${a.overdue ? tag('超时', 'tag-red') : ''}
              </div>
              <div class="small muted mt-8">单号 ${esc(a.appealNo)} · 《${esc(a.title || '')}》 · 原工时 ${hours(a.currentHours)} 小时
                ${a.adjustHours !== null ? ` → 调整为 ${hours(a.adjustHours)} 小时` : ''}</div>
            </div>
            <div class="small muted text-right">
              <div>提交 ${esc(fmtDateTime(a.createdAt))}</div>
              <div>时限 ${esc(fmtDateTime(a.deadline))}</div>
            </div>
          </div>
          <div class="divider"></div>
          <div class="small"><span class="muted">申诉理由：</span>${esc(a.reason)}</div>
          ${a.attachment ? `<div class="mt-8"><a class="small" href="${esc(a.attachment)}" target="_blank">${icon('eye', 13)} 查看签到截图</a></div>` : ''}
          ${a.comment ? `<div class="tag ${a.status === 'approved' ? 'tag-green' : 'tag-gray'}" style="display:block;padding:9px 12px;margin-top:10px;white-space:normal">处理意见：${esc(a.comment)}</div>` : ''}
          ${['submitted', 'processing'].includes(a.status) ? `<div class="flex gap-8 mt-12">
            ${a.status === 'submitted' ? `<button class="btn btn-sm" data-accept="${a.id}">受理</button>` : ''}
            <button class="btn btn-sm btn-primary" data-handle="${a.id}" data-name="${esc(a.name)}" data-hours="${a.currentHours}" data-raw="${a.rawMinutes}">办结并回写工时</button>
          </div>` : ''}
        </div>`).join('') : emptyState('没有待处理的申诉', '所有申诉均已办结', 'file')}
      </div>
      ${data.total > data.pageSize ? `<div class="card">${pager(data)}</div>` : ''}`;
    },

    mount(root, ctx) {
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/admin/appeals?${p}`);
      });
      root.querySelectorAll('[data-accept]').forEach((b) => {
        b.onclick = async () => {
          try {
            await API.post(`/api/admin/appeals/${b.dataset.accept}/accept`);
            toast('已受理', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      root.querySelectorAll('[data-handle]').forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.handle;
          modal({
            title: '申诉办结',
            body: `<p class="muted small mb-16">申诉人：<b>${esc(b.dataset.name)}</b>，当前核定工时 ${hours(b.dataset.hours)} 小时（实际服务 ${duration(b.dataset.raw)}）。</p>
              <div class="form-row"><label>处理结论 <span class="req">*</span></label>
                <select class="select" id="handle-approve">
                  <option value="1">申诉成立，更正工时</option>
                  <option value="0">申诉不成立，维持原记录</option>
                </select></div>
              <div class="form-row" id="hours-row"><label>核定工时（小时）</label>
                <input class="input" id="handle-hours" type="number" step="0.5" min="0" max="99" value="${hours(b.dataset.hours)}" />
                <div class="hint">可在此直接调整，办结后学生端工时立即更新</div></div>
              <div class="form-row"><label>处理意见</label>
                <textarea class="textarea" id="handle-comment" placeholder="写明核实过程与结论，学生可见"></textarea></div>`,
            okText: '提交结论',
            onOk: async () => {
              const approve = document.getElementById('handle-approve').value === '1';
              const adjustHours = document.getElementById('handle-hours').value;
              const comment = document.getElementById('handle-comment').value.trim();
              if (!approve && comment.length < 2) { toast('驳回时请填写处理意见', 'warn'); return false; }
              await API.post(`/api/admin/appeals/${id}/handle`, {
                approve, comment, adjustHours: approve ? Number(adjustHours) : null,
              });
              toast('申诉已办结，工时已更新', 'success');
              window.App.render();
              return true;
            },
          });
          setTimeout(() => {
            const sel = document.getElementById('handle-approve');
            const row = document.getElementById('hours-row');
            if (sel && row) sel.onchange = () => { row.style.display = sel.value === '1' ? '' : 'none'; };
          }, 60);
        };
      });
    },
  };

  // ============================================================
  // 工时与异常复核
  // ============================================================
  const WorkHours = {
    async render(ctx) {
      const anomaly = ctx.query.get('anomaly') === '1';
      const keyword = ctx.query.get('keyword') || '';
      const params = new URLSearchParams({ pageSize: '20' });
      if (anomaly) params.set('anomaly', '1');
      if (keyword) params.set('keyword', keyword);
      if (ctx.query.get('page')) params.set('page', ctx.query.get('page'));
      const data = await API.get(`/api/admin/work-hours?${params}`);

      return `<div class="page-head">
        <div><h1>工时与异常</h1><p>管理系统内全部工时记录，对异常记录打标复核</p></div>
      </div>
      <div class="card card-pad" style="margin-bottom:16px">
        <form id="wh-filter" class="toolbar" style="margin-bottom:0">
          <div class="search-box grow">${icon('search', 16)}
            <input class="input" name="keyword" placeholder="搜索学生姓名、学号或活动名称" value="${esc(keyword)}" /></div>
          <label class="flex gap-6 small" style="cursor:pointer">
            <input type="checkbox" name="anomaly" ${anomaly ? 'checked' : ''} /> 只看异常记录
          </label>
          <button class="btn btn-primary" type="submit">筛选</button>
          <a class="btn" href="#/admin/workhours">重置</a>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          ${data.items.length ? `<table class="data">
            <thead><tr><th>学生</th><th>活动</th><th>签到 / 签退</th><th>实际</th><th>核定工时</th><th>状态</th><th>规则快照</th><th>操作</th></tr></thead>
            <tbody>${data.items.map((r) => `<tr>
              <td>${esc(r.name)}<div class="small muted">${esc(r.studentNo)} · ${esc(r.college || '')}</div></td>
              <td class="small" style="max-width:200px">${esc(r.title)}<div class="muted">${esc(fmtDate(r.startTime))}</div></td>
              <td class="small muted">${r.rawMinutes ? duration(r.rawMinutes) : '—'}</td>
              <td class="small muted">${duration(r.plannedMinutes)}</td>
              <td class="mono" style="font-weight:600">${hours(r.hours)} h</td>
              <td>${hoursStatusTag(r.status)}${r.anomaly ? `<div>${tag('异常', 'tag-red')}</div>` : ''}
                ${r.anomalyReason ? `<div class="small" style="color:var(--danger);max-width:220px">${esc(r.anomalyReason)}</div>` : ''}</td>
              <td class="small muted" style="max-width:180px">${esc(r.ruleSnapshot || '')}</td>
              <td class="nowrap">${r.anomaly ? `
                <button class="btn btn-sm" data-verify="${r.id}">复核无误</button>
                <button class="btn btn-sm btn-primary" data-correct="${r.id}" data-hours="${r.hours}">修正工时</button>` : '—'}</td>
            </tr>`).join('')}</tbody>
          </table>` : emptyState('没有匹配的工时记录')}
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      const form = root.querySelector('#wh-filter');
      if (form) {
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = new FormData(form);
          const p = new URLSearchParams();
          if (v.get('keyword')) p.set('keyword', v.get('keyword'));
          if (v.get('anomaly')) p.set('anomaly', '1');
          window.App.navigate(`/admin/workhours${p.toString() ? `?${p}` : ''}`);
        };
      }
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/admin/workhours?${p}`);
      });
      root.querySelectorAll('[data-verify]').forEach((b) => {
        b.onclick = async () => {
          try {
            await API.post(`/api/admin/work-hours/${b.dataset.verify}/review`, { action: 'verified' });
            toast('已标记为复核无误', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
      root.querySelectorAll('[data-correct]').forEach((b) => {
        b.onclick = () => {
          modal({
            title: '修正工时',
            body: `<div class="form-row"><label>修正后的工时（小时）</label>
              <input class="input" id="correct-hours" type="number" step="0.5" min="0" max="99" value="${b.dataset.hours}" /></div>
              <div class="form-row"><label>修正说明</label>
              <textarea class="textarea" id="correct-comment" placeholder="如：核实活动延长 30 分钟，按实际服务时长补记"></textarea></div>`,
            okText: '保存修正',
            onOk: async () => {
              const h = Number(document.getElementById('correct-hours').value);
              const comment = document.getElementById('correct-comment').value.trim();
              await API.post(`/api/admin/work-hours/${b.dataset.correct}/review`,
                { action: 'corrected', hours: h, comment });
              toast('工时已修正', 'success');
              window.App.render();
              return true;
            },
          });
        };
      });
    },
  };

  // ============================================================
  // 账号管理
  // ============================================================
  const Users = {
    async render(ctx) {
      const keyword = ctx.query.get('keyword') || '';
      const role = ctx.query.get('role') || '';
      const status = ctx.query.get('status') || '';
      const params = new URLSearchParams({ pageSize: '20' });
      if (keyword) params.set('keyword', keyword);
      if (role) params.set('role', role);
      if (status) params.set('status', status);
      if (ctx.query.get('page')) params.set('page', ctx.query.get('page'));
      const data = await API.get(`/api/admin/users?${params}`);

      return `<div class="page-head">
        <div><h1>账号管理</h1><p>共 ${data.total} 个账号 · 支持批量停用离校学生账号与密码重置</p></div>
      </div>
      <div class="card card-pad" style="margin-bottom:16px">
        <form id="user-filter" class="toolbar" style="margin-bottom:0">
          <div class="search-box grow">${icon('search', 16)}
            <input class="input" name="keyword" placeholder="搜索姓名、学号或邮箱" value="${esc(keyword)}" /></div>
          <select class="select" name="role" style="width:150px">
            <option value="">全部角色</option>
            <option value="student" ${role === 'student' ? 'selected' : ''}>学生志愿者</option>
            <option value="organizer" ${role === 'organizer' ? 'selected' : ''}>活动组织者</option>
            <option value="admin" ${role === 'admin' ? 'selected' : ''}>校团委管理员</option>
          </select>
          <select class="select" name="status" style="width:130px">
            <option value="">全部状态</option>
            <option value="active" ${status === 'active' ? 'selected' : ''}>正常</option>
            <option value="disabled" ${status === 'disabled' ? 'selected' : ''}>已停用</option>
          </select>
          <button class="btn btn-primary" type="submit">筛选</button>
        </form>
      </div>
      <div class="card">
        <div class="card-head">
          <h3>账号列表</h3>
          <div class="right">
            <button class="btn btn-sm" data-batch-status="active">批量启用</button>
            <button class="btn btn-sm btn-danger" data-batch-status="disabled">批量停用</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data">
            <thead><tr>
              <th style="width:36px"><input type="checkbox" id="check-all" /></th>
              <th>姓名 / 学号</th><th>角色</th><th>学院 / 年级</th><th>联系方式</th>
              <th>状态</th><th>最近登录</th><th>操作</th>
            </tr></thead>
            <tbody>${data.items.map((u) => `<tr>
              <td><input type="checkbox" class="row-check" value="${u.id}" /></td>
              <td><b>${esc(u.name)}</b><div class="small muted mono">${esc(u.studentNo)}</div></td>
              <td>${tag({ student: '学生', organizer: '组织者', admin: '管理员' }[u.role], u.role === 'admin' ? 'tag-purple' : u.role === 'organizer' ? 'tag-blue' : 'tag-gray')}</td>
              <td class="small">${esc(u.college || '—')}<div class="muted">${esc(u.grade || '')}</div></td>
              <td class="small">${esc(u.phone || '—')}<div class="muted">${esc(u.email)}</div></td>
              <td>${u.status === 'active' ? tag('正常', 'tag-green') : tag('已停用', 'tag-red')}
                ${u.mustChangePassword ? `<div>${tag('待改密', 'tag-amber')}</div>` : ''}</td>
              <td class="small muted nowrap">${esc(fmtDateTime(u.lastLoginAt))}</td>
              <td class="nowrap">
                <button class="btn btn-sm" data-reset="${u.id}" data-name="${esc(u.name)}">重置密码</button>
                ${u.role !== 'admin' ? `<button class="btn btn-sm ${u.status === 'active' ? 'btn-danger' : ''}" data-toggle="${u.id}" data-status="${u.status}" data-name="${esc(u.name)}">
                  ${u.status === 'active' ? '停用' : '启用'}</button>` : ''}
              </td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      const form = root.querySelector('#user-filter');
      if (form) {
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = new FormData(form);
          const p = new URLSearchParams();
          ['keyword', 'role', 'status'].forEach((k) => { if (v.get(k)) p.set(k, v.get(k)); });
          window.App.navigate(`/admin/users${p.toString() ? `?${p}` : ''}`);
        };
      }
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/admin/users?${p}`);
      });

      const all = root.querySelector('#check-all');
      if (all) {
        all.onchange = () => {
          root.querySelectorAll('.row-check').forEach((c) => { c.checked = all.checked; });
        };
      }

      root.querySelectorAll('[data-batch-status]').forEach((b) => {
        b.onclick = async () => {
          const ids = Array.from(root.querySelectorAll('.row-check:checked')).map((c) => Number(c.value));
          if (!ids.length) { toast('请先勾选账号', 'warn'); return; }
          const status = b.dataset.batchStatus;
          let reason = '';
          if (status === 'disabled') {
            reason = await promptText('批量停用账号', `将停用 ${ids.length} 个账号，请填写原因`);
            if (reason === null) return;
          }
          try {
            const r = await API.post('/api/admin/users/batch-status', { ids, status, reason });
            toast(`已更新 ${r.updated} 个账号`, 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      root.querySelectorAll('[data-reset]').forEach((b) => {
        b.onclick = async () => {
          const ok = await confirm('重置密码', `确定重置「${b.dataset.name}」的登录密码？重置后首次登录必须修改。`, '确认重置');
          if (!ok) return;
          try {
            const r = await API.post(`/api/admin/users/${b.dataset.reset}/reset-password`);
            await modal({
              title: '密码已重置',
              body: `<p class="small muted">请将临时密码告知该用户，首次登录后强制修改：</p>
                <div class="card card-pad text-center mt-12"><b class="mono" style="font-size:22px;letter-spacing:2px">${esc(r.tempPassword)}</b></div>`,
              okText: '知道了', cancelText: '关闭',
            });
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });

      root.querySelectorAll('[data-toggle]').forEach((b) => {
        b.onclick = async () => {
          const target = b.dataset.status === 'active' ? 'disabled' : 'active';
          let reason = '';
          if (target === 'disabled') {
            reason = await promptText('停用账号', `停用「${b.dataset.name}」后将无法登录，请填写原因`);
            if (reason === null) return;
          }
          try {
            await API.post('/api/admin/users/batch-status', { ids: [Number(b.dataset.toggle)], status: target, reason });
            toast(target === 'disabled' ? '账号已停用' : '账号已启用', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    },
  };

  // ============================================================
  // 发布权限申请
  // ============================================================
  const Applications = {
    async render(ctx) {
      const status = ctx.query.get('status') || 'pending';
      const rows = await API.get(`/api/admin/organizer-applications?status=${status}`);
      return `<div class="page-head">
        <div><h1>发布权限申请</h1><p>审核社团与学院活动负责人提交的发布权限申请</p></div>
      </div>
      <div class="tabs">
        <a class="tab ${status === 'pending' ? 'active' : ''}" href="#/admin/applications">待审核</a>
        <a class="tab ${status === 'approved' ? 'active' : ''}" href="#/admin/applications?status=approved">已开通</a>
        <a class="tab ${status === 'rejected' ? 'active' : ''}" href="#/admin/applications?status=rejected">已驳回</a>
      </div>
      <div class="card">
        <div class="table-wrap">
          ${rows.length ? `<table class="data">
            <thead><tr><th>申请人</th><th>社团 / 组织</th><th>学院</th><th>理由</th><th>提交时间</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>${rows.map((r) => `<tr>
              <td><b>${esc(r.name)}</b><div class="small muted mono">${esc(r.studentNo)}</div></td>
              <td>${esc(r.organizationName)}</td>
              <td class="small">${esc(r.college || '—')}</td>
              <td class="small" style="max-width:280px">${esc(r.reason || '—')}</td>
              <td class="small muted nowrap">${esc(fmtDateTime(r.createdAt))}</td>
              <td>${r.status === 'pending' ? tag('待审核', 'tag-amber') : r.status === 'approved' ? tag('已开通', 'tag-green') : tag('已驳回', 'tag-red')}
                ${r.reviewComment ? `<div class="small muted">${esc(r.reviewComment)}</div>` : ''}</td>
              <td class="nowrap">${r.status === 'pending' ? `
                <button class="btn btn-sm btn-primary" data-review="${r.id}" data-approve="1">开通</button>
                <button class="btn btn-sm btn-danger" data-review="${r.id}" data-approve="0">驳回</button>` : '—'}</td>
            </tr>`).join('')}</tbody></table></div>` : emptyState('该状态下暂无申请', '', 'shield')}
        </div>
      </div>`;
    },
    mount(root) {
      root.querySelectorAll('[data-review]').forEach((b) => {
        b.onclick = async () => {
          const approve = b.dataset.approve === '1';
          let comment = '';
          if (!approve) {
            comment = await promptText('驳回申请', '请填写驳回原因，申请人可见');
            if (comment === null) return;
          }
          try {
            await API.post(`/api/admin/organizer-applications/${b.dataset.review}/review`, { approve, comment });
            toast(approve ? '已开通活动发布权限' : '已驳回', 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      });
    },
  };

  // ============================================================
  // 统计报表
  // ============================================================
  const Reports = {
    async render(ctx) {
      const semesterId = ctx.query.get('semester') || '';
      const qs = semesterId ? `?semesterId=${semesterId}` : '';
      const [overview, byCollege, byType, trend, meta] = await Promise.all([
        API.get(`/api/stats/overview${qs}`),
        API.get(`/api/stats/by-college${qs}`),
        API.get(`/api/stats/by-type${qs}`),
        API.get(`/api/stats/trend${qs}`),
        API.get('/api/admin/semesters', { silent: true }).catch(() => []),
      ]);

      // 供 mount 中绘制图表使用
      Reports._cache = {
        college: byCollege.items,
        type: byType.items,
        trend: trend.items,
      };

      return `<div class="page-head">
        <div><h1>统计报表</h1>
          <p>${esc(overview.semester ? overview.semester.display_name : '全部学期')} · 口径与后台明细一致</p></div>
        <div class="actions">
          <select class="select" id="semester-select" style="width:220px">
            <option value="">当前学期</option>
            ${(meta || []).map((s) => `<option value="${s.id}" ${String(s.id) === semesterId ? 'selected' : ''}>${esc(s.display_name)}</option>`).join('')}
          </select>
          <button class="btn btn-primary" data-export>${icon('download', 15)} 导出 Excel</button>
        </div>
      </div>

      <div class="grid grid-4" style="margin-bottom:16px">
        <div class="card stat-card"><div class="label">参与学生</div><div class="value">${overview.participants}<small>人</small></div>
          <div class="foot">覆盖 ${byCollege.items.length} 个学院</div></div>
        <div class="card stat-card"><div class="label">总工时</div><div class="value">${hours(overview.totalHours)}<small>小时</small></div>
          <div class="foot">${overview.records} 条工时记录</div></div>
        <div class="card stat-card"><div class="label">活动场次</div><div class="value">${overview.activityTotal}<small>场</small></div>
          <div class="foot">已结束 ${overview.activityFinished} 场</div></div>
        <div class="card stat-card"><div class="label">报名 / 签到</div><div class="value" style="font-size:22px">${overview.applies} / ${overview.checkedIn}</div>
          <div class="foot">签到率 ${overview.checkinRate}% · 签退率 ${overview.completionRate}%</div></div>
      </div>

      <div class="grid" style="grid-template-columns:1.35fr 1fr;align-items:start;margin-bottom:16px">
        <div class="card">
          <div class="card-head"><h3>各学院工时分布</h3><div class="right sub">单位：小时</div></div>
          <div class="card-body"><div class="chart-box"><canvas id="chart-college"></canvas></div></div>
        </div>
        <div class="card">
          <div class="card-head"><h3>活动类型占比</h3></div>
          <div class="card-body"><div class="chart-box"><canvas id="chart-type"></canvas></div></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="card-head"><h3>月度志愿服务趋势</h3></div>
        <div class="card-body"><div class="chart-box"><canvas id="chart-trend"></canvas></div></div>
      </div>

      <div class="card">
        <div class="card-head"><h3>学院明细</h3>
          <div class="right sub">导出数据与页面统计一致</div></div>
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>学院</th><th>参与人数</th><th>总工时</th><th>活动场次</th><th>人均工时</th></tr></thead>
            <tbody>${byCollege.items.map((r) => `<tr>
              <td>${esc(r.college)}</td>
              <td class="mono">${r.participants}</td>
              <td class="mono">${hours(r.hours)}</td>
              <td class="mono">${r.activities}</td>
              <td class="mono">${r.participants ? (r.hours / r.participants).toFixed(1) : '0.0'}</td>
            </tr>`).join('')}
            <tr style="background:#f8fafd;font-weight:600">
              <td>合计</td>
              <td class="mono">${byCollege.items.reduce((s, r) => s + r.participants, 0)}</td>
              <td class="mono">${hours(byCollege.items.reduce((s, r) => s + r.hours, 0))}</td>
              <td class="mono">${byCollege.totalActivities}</td><td>—</td>
            </tr></tbody>
          </table>
        </div>
      </div>`;
    },

    mount(root, ctx) {
      const sel = root.querySelector('#semester-select');
      if (sel) {
        sel.onchange = () => {
          window.App.navigate(`/admin/reports${sel.value ? `?semester=${sel.value}` : ''}`);
        };
      }
      const exportBtn = root.querySelector('[data-export]');
      if (exportBtn) {
        exportBtn.onclick = async () => {
          const sid = ctx.query.get('semester');
          try {
            await API.download(`/api/stats/export${sid ? `?semesterId=${sid}` : ''}`, '志愿工时统计.xlsx');
            toast('报表已导出', 'success');
          } catch (err) { toast(err.message, 'error'); }
        };
      }

      const cache = Reports._cache || {};
      const collegeData = cache.college || [];
      const typeData = cache.type || [];
      const trendData = cache.trend || [];
      if (!collegeData.length && !typeData.length && !trendData.length) return;

      const ctxCanvas = root.querySelector('#chart-college');
      if (ctxCanvas && window.Chart) {
        UI.chart(ctxCanvas, {
          type: 'bar',
          data: {
            labels: collegeData.map((x) => x.college.replace('学院', '').slice(0, 6)),
            datasets: [{
              label: '总工时', data: collegeData.map((x) => x.hours),
              backgroundColor: 'rgba(37,99,235,.75)', borderRadius: 6, maxBarThickness: 34,
            }],
          },
          options: {
            plugins: { legend: { display: false } },
            scales: {
              y: { beginAtZero: true, grid: { color: '#eef2f8' } },
              x: { grid: { display: false }, ticks: { maxRotation: 40, minRotation: 0, autoSkip: false } },
            },
          },
        });
      }
      const typeCanvas = root.querySelector('#chart-type');
      if (typeCanvas && window.Chart) {
        UI.chart(typeCanvas, {
          type: 'doughnut',
          data: {
            labels: typeData.map((x) => x.type),
            datasets: [{
              data: typeData.map((x) => x.hours),
              backgroundColor: ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#0ea5e9', '#64748b'],
              borderWidth: 2, borderColor: '#fff',
            }],
          },
          options: { cutout: '58%', plugins: { legend: { position: 'right' } } },
        });
      }
      const trendCanvas = root.querySelector('#chart-trend');
      if (trendCanvas && window.Chart) {
        UI.chart(trendCanvas, {
          type: 'line',
          data: {
            labels: trendData.map((x) => x.month),
            datasets: [
              { label: '工时', data: trendData.map((x) => x.hours), borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,.12)', fill: true, tension: .35, pointRadius: 3 },
              { label: '参与人数', data: trendData.map((x) => x.participants), borderColor: '#10b981', backgroundColor: 'transparent', tension: .35, pointRadius: 3, yAxisID: 'y1' },
            ],
          },
          options: {
            scales: {
              y: { beginAtZero: true, grid: { color: '#eef2f8' }, title: { display: true, text: '工时' } },
              y1: { beginAtZero: true, position: 'right', grid: { display: false }, title: { display: true, text: '人数' } },
            },
          },
        });
      }
    },
  };

  // ============================================================
  // 操作日志
  // ============================================================
  const Logs = {
    async render(ctx) {
      const action = ctx.query.get('action') || '';
      const keyword = ctx.query.get('keyword') || '';
      const dateFrom = ctx.query.get('dateFrom') || '';
      const dateTo = ctx.query.get('dateTo') || '';
      const params = new URLSearchParams({ pageSize: '25' });
      if (action) params.set('action', action);
      if (keyword) params.set('keyword', keyword);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (ctx.query.get('page')) params.set('page', ctx.query.get('page'));
      const data = await API.get(`/api/admin/logs?${params}`);

      return `<div class="page-head">
        <div><h1>操作日志</h1><p>共 ${data.total} 条 · 审核与工时修改均记录操作人、时间与前后值</p></div>
        <div class="actions"><button class="btn btn-danger" data-purge>${icon('refresh', 15)} 清理过期日志</button></div>
      </div>
      <div class="card card-pad" style="margin-bottom:16px">
        <form id="log-filter" class="toolbar" style="margin-bottom:0">
          <div class="search-box grow">${icon('search', 16)}
            <input class="input" name="keyword" placeholder="搜索操作人" value="${esc(keyword)}" /></div>
          <input class="input" name="action" placeholder="动作编码，如 activity.approve" value="${esc(action)}" style="width:220px" />
          <input class="input" type="date" name="dateFrom" value="${esc(dateFrom)}" style="width:150px" />
          <input class="input" type="date" name="dateTo" value="${esc(dateTo)}" style="width:150px" />
          <button class="btn btn-primary" type="submit">筛选</button>
          <a class="btn" href="#/admin/logs">重置</a>
        </form>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>时间</th><th>操作人</th><th>动作</th><th>对象</th><th>变更内容</th><th>IP</th></tr></thead>
            <tbody>${data.items.map((l) => `<tr>
              <td class="small nowrap">${esc(fmtDateTime(l.createdAt))}</td>
              <td>${esc(l.userName || '系统')}</td>
              <td>${tag(ACTION_LABEL(l.action), l.action.startsWith('security') ? 'tag-red' : 'tag-blue')}</td>
              <td class="small muted">${esc(l.targetType || '')}${l.targetId ? ` #${l.targetId}` : ''}</td>
              <td class="small" style="max-width:420px;word-break:break-all">
                ${l.after ? `<code style="font-size:11.5px;color:var(--ink-3)">${esc(String(l.after).slice(0, 180))}</code>` : '—'}</td>
              <td class="small muted">${esc(l.ip || '')}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>
        ${pager(data)}
      </div>`;
    },

    mount(root, ctx) {
      const form = root.querySelector('#log-filter');
      if (form) {
        form.onsubmit = (e) => {
          e.preventDefault();
          const v = new FormData(form);
          const p = new URLSearchParams();
          ['keyword', 'action', 'dateFrom', 'dateTo'].forEach((k) => { if (v.get(k)) p.set(k, v.get(k)); });
          window.App.navigate(`/admin/logs${p.toString() ? `?${p}` : ''}`);
        };
      }
      bindPager(root, (page) => {
        const p = new URLSearchParams(ctx.query.toString());
        p.set('page', page);
        window.App.navigate(`/admin/logs?${p}`);
      });
      const purge = root.querySelector('[data-purge]');
      if (purge) {
        purge.onclick = async () => {
          const ok = await confirm('清理过期日志', '将删除超过保留期限（默认 180 天）的操作日志，此操作不可恢复。', '确认清理');
          if (!ok) return;
          try {
            const r = await API.post('/api/admin/logs/purge');
            toast(`已清理 ${r.deleted} 条过期日志`, 'success');
            window.App.render();
          } catch (err) { toast(err.message, 'error'); }
        };
      }
    },
  };

  // ============================================================
  // 规则配置
  // ============================================================
  const Settings = {
    async render() {
      const data = await API.get('/api/admin/configs');
      return `<div class="page-head">
        <div><h1>规则配置</h1><p>调整工时核算与签到校验参数，修改后下一场活动核算即生效</p></div>
      </div>
      <div class="grid" style="grid-template-columns:1.4fr 1fr;align-items:start">
        <div class="card">
          <div class="card-head"><h3>核算与校验参数</h3></div>
          <div class="card-body">
            <form id="config-form">
              ${data.items.map((item) => `<div class="form-row">
                <label>${esc(item.label)}</label>
                ${item.type === 'select'
    ? `<select class="select" name="${item.key}">${item.options.map((o) => `<option value="${o.value}" ${o.value === item.value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
    : `<input class="input" type="number" step="any" name="${item.key}" value="${esc(item.value)}" />`}
                <div class="hint">配置项 <code>${esc(item.key)}</code>${item.updatedAt ? ` · 最近修改 ${esc(fmtDateTime(item.updatedAt))}` : ''}</div>
              </div>`).join('')}
              <button class="btn btn-primary" type="submit">保存配置</button>
            </form>
          </div>
        </div>
        <div class="grid" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>参数说明</h3></div>
            <div class="card-body small muted" style="line-height:1.9">
              <p>· <b>取整方式</b>决定实际服务分钟数如何折算为工时，例如 3 小时 10 分在「满 30 分钟计 0.5 小时」下计 3.5 小时。</p>
              <p>· <b>异常阈值</b>用于标记异常工时，默认超出活动计划时长 20% 即标红。</p>
              <p>· <b>二维码轮换</b>与<b>口令错误锁定</b>共同构成签到防代签机制。</p>
              <p>· 修改后无需重启服务，核算引擎每次结算时重新读取。</p>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>学期管理</h3></div>
            <div class="card-body">
              <div id="semester-list">加载中…</div>
              <button class="btn btn-sm mt-12" data-add-semester>${icon('plus', 14)} 新增学期</button>
            </div>
          </div>
        </div>
      </div>`;
    },

    async mount(root) {
      const form = root.querySelector('#config-form');
      if (form) {
        form.onsubmit = async (e) => {
          e.preventDefault();
          const v = Object.fromEntries(new FormData(form).entries());
          try {
            const r = await API.put('/api/admin/configs', v);
            toast(`已更新 ${r.updated.length} 项配置`, 'success');
          } catch (err) { toast(err.message, 'error'); }
        };
      }

      const listEl = root.querySelector('#semester-list');
      async function loadSemesters() {
        try {
          const rows = await API.get('/api/admin/semesters');
          listEl.innerHTML = rows.map((s) => `<div class="flex between" style="padding:8px 0;border-bottom:1px solid #f1f5fa">
            <div><b class="small">${esc(s.display_name)}</b><div class="small muted">${esc(s.start_date)} ~ ${esc(s.end_date)}</div></div>
            ${s.is_current ? tag('当前学期', 'tag-green') : `<button class="btn btn-sm" data-set-current="${s.id}">设为当前</button>`}
          </div>`).join('');
          listEl.querySelectorAll('[data-set-current]').forEach((b) => {
            b.onclick = async () => {
              await API.post(`/api/admin/semesters/${b.dataset.setCurrent}/current`);
              toast('已切换当前学期', 'success');
              loadSemesters();
            };
          });
        } catch (err) {
          listEl.innerHTML = `<div class="small muted">${esc(err.message)}</div>`;
        }
      }
      loadSemesters();

      const addBtn = root.querySelector('[data-add-semester]');
      if (addBtn) {
        addBtn.onclick = () => {
          modal({
            title: '新增学期',
            body: `<div class="form-grid">
              <div class="form-row"><label>学期标识</label><input class="input" id="sem-name" placeholder="2026-2027-2" /></div>
              <div class="form-row"><label>显示名称</label><input class="input" id="sem-display" placeholder="2026-2027学年第二学期" /></div>
              <div class="form-row"><label>开始日期</label><input class="input" type="date" id="sem-start" /></div>
              <div class="form-row"><label>结束日期</label><input class="input" type="date" id="sem-end" /></div>
            </div>
            <label class="flex gap-6 small mt-8"><input type="checkbox" id="sem-current" /> 设为当前学期</label>`,
            okText: '创建',
            onOk: async () => {
              await API.post('/api/admin/semesters', {
                name: document.getElementById('sem-name').value.trim(),
                displayName: document.getElementById('sem-display').value.trim(),
                startDate: document.getElementById('sem-start').value,
                endDate: document.getElementById('sem-end').value,
                isCurrent: document.getElementById('sem-current').checked,
              });
              toast('学期已创建', 'success');
              loadSemesters();
              return true;
            },
          });
        };
      }
    },
  };

  function promptText(title, hint) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `<div class="modal" style="width:min(440px,100%)">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="close">×</button></div>
        <div class="modal-body"><p class="small muted mb-16">${esc(hint)}</p>
          <textarea class="textarea" id="prompt-text" placeholder="请填写原因"></textarea></div>
        <div class="modal-foot"><button class="btn" data-cancel>取消</button>
          <button class="btn btn-primary" data-ok>确定</button></div>
      </div>`;
      document.body.appendChild(mask);
      const close = (v) => { mask.remove(); resolve(v); };
      mask.querySelector('.close').onclick = () => close(null);
      mask.querySelector('[data-cancel]').onclick = () => close(null);
      mask.addEventListener('click', (e) => { if (e.target === mask) close(null); });
      mask.querySelector('[data-ok]').onclick = () => {
        const v = mask.querySelector('#prompt-text').value.trim();
        if (v.length < 2) { toast('请填写至少 2 个字', 'warn'); return; }
        close(v);
      };
      setTimeout(() => mask.querySelector('#prompt-text').focus(), 50);
    });
  }

  window.Views = window.Views || {};
  window.Views.admin = {
    dashboard: Dashboard,
    activities: Activities,
    appeals: Appeals,
    workhours: WorkHours,
    users: Users,
    applications: Applications,
    reports: Reports,
    logs: Logs,
    settings: Settings,
  };
})();
