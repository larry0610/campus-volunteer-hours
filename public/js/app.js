/* 应用入口：路由、布局、鉴权 */
(function () {
  const { icon, esc, toast, modal } = UI;

  const ROUTES = [
    { path: '/login', view: 'auth', bare: true, guest: true, title: '登录' },
    { path: '/checkin', view: 'checkin', bare: true, title: '扫码签到' },

    { path: '/home', view: 'student.home', title: '首页', nav: 'home' },
    { path: '/activities', view: 'student.activities', title: '活动广场', nav: 'activities' },
    { path: '/activity/:id', view: 'student.activityDetail', title: '活动详情', nav: 'activities' },
    { path: '/my-hours', view: 'student.myHours', title: '我的工时', nav: 'my-hours' },
    { path: '/appeals', view: 'student.appeals', title: '我的申诉', nav: 'appeals' },
    { path: '/notifications', view: 'student.notifications', title: '消息通知', nav: 'notifications' },
    { path: '/profile', view: 'student.profile', title: '个人中心', nav: 'profile' },

    { path: '/org', view: 'organizer.dashboard', title: '组织者工作台', nav: 'org', roles: ['organizer'] },
    { path: '/org/activities', view: 'organizer.activities', title: '我的活动', nav: 'org-activities', roles: ['organizer'] },
    { path: '/org/activity/new', view: 'organizer.editor', title: '发布活动', nav: 'org-activities', roles: ['organizer'] },
    { path: '/org/activity/:id/edit', view: 'organizer.editor', title: '编辑活动', nav: 'org-activities', roles: ['organizer'] },
    { path: '/org/activity/:id/manage', view: 'organizer.manage', title: '活动管理', nav: 'org-activities', roles: ['organizer'] },
    { path: '/org/supplements', view: 'organizer.supplements', title: '补签处理', nav: 'org-supplements', roles: ['organizer'] },

    { path: '/admin', view: 'admin.dashboard', title: '管理概览', nav: 'admin', roles: ['admin'] },
    { path: '/admin/activities', view: 'admin.activities', title: '活动审核', nav: 'admin-activities', roles: ['admin'] },
    { path: '/admin/appeals', view: 'admin.appeals', title: '申诉处理', nav: 'admin-appeals', roles: ['admin'] },
    { path: '/admin/workhours', view: 'admin.workhours', title: '工时与异常', nav: 'admin-workhours', roles: ['admin'] },
    { path: '/admin/users', view: 'admin.users', title: '账号管理', nav: 'admin-users', roles: ['admin'] },
    { path: '/admin/applications', view: 'admin.applications', title: '权限申请', nav: 'admin-applications', roles: ['admin'] },
    { path: '/admin/reports', view: 'admin.reports', title: '统计报表', nav: 'admin-reports', roles: ['admin'] },
    { path: '/admin/logs', view: 'admin.logs', title: '操作日志', nav: 'admin-logs', roles: ['admin'] },
    { path: '/admin/settings', view: 'admin.settings', title: '规则配置', nav: 'admin-settings', roles: ['admin'] },
  ];

  const NAV = {
    student: [
      { group: '志愿服务', items: [
        ['home', '/home', '首页', 'home'],
        ['activities', '/activities', '活动广场', 'megaphone'],
        ['my-hours', '/my-hours', '我的工时', 'clock'],
        ['appeals', '/appeals', '我的申诉', 'file'],
        ['notifications', '/notifications', '消息通知', 'bell'],
        ['profile', '/profile', '个人中心', 'user'],
      ] },
    ],
    organizer: [
      { group: '志愿服务', items: [
        ['home', '/home', '首页', 'home'],
        ['activities', '/activities', '活动广场', 'megaphone'],
        ['my-hours', '/my-hours', '我的工时', 'clock'],
        ['notifications', '/notifications', '消息通知', 'bell'],
      ] },
      { group: '活动组织', items: [
        ['org', '/org', '组织者工作台', 'chart'],
        ['org-activities', '/org/activities', '我的活动', 'calendar'],
        ['org-supplements', '/org/supplements', '补签处理', 'checkCircle'],
      ] },
      { group: '个人', items: [
        ['profile', '/profile', '个人中心', 'user'],
      ] },
    ],
    admin: [
      { group: '管理', items: [
        ['admin', '/admin', '管理概览', 'home'],
        ['admin-activities', '/admin/activities', '活动审核', 'checkCircle'],
        ['admin-appeals', '/admin/appeals', '申诉处理', 'file'],
        ['admin-workhours', '/admin/workhours', '工时与异常', 'clock'],
        ['admin-users', '/admin/users', '账号管理', 'users'],
        ['admin-applications', '/admin/applications', '权限申请', 'shield'],
        ['admin-reports', '/admin/reports', '统计报表', 'chart'],
        ['admin-logs', '/admin/logs', '操作日志', 'list'],
        ['admin-settings', '/admin/settings', '规则配置', 'settings'],
      ] },
      { group: '个人', items: [
        ['notifications', '/notifications', '消息通知', 'bell'],
        ['profile', '/profile', '个人中心', 'user'],
      ] },
    ],
  };

  const ROLE_NAME = { student: '学生志愿者', organizer: '活动组织者', admin: '校团委管理员' };

  const App = {
    user: null,
    meta: { colleges: [], activityTypes: [], semesters: [] },
    unread: 0,
    badges: {},
    currentRoute: null,

    async boot() {
      // 兼容直接访问 /home、/activities 这类不带 # 的地址：服务端已回退到 SPA，
      // 这里把路径改写为 hash 路由，避免落到 404。
      const cleanPath = location.pathname.replace(/\/+$/, '');
      if (cleanPath && cleanPath !== '/' && !/\.[a-z0-9]+$/i.test(cleanPath)) {
        history.replaceState(null, '', `${location.origin}/#${cleanPath}${location.search}`);
      }
      try {
        const me = await API.get('/api/auth/me', { silent: true });
        this.user = me.user;
        this.unread = me.unreadNotifications || 0;
      } catch (_) {
        this.user = null;
      }
      this.loadMeta();
      this.bindGlobal();
      document.getElementById('boot').hidden = true;
      document.getElementById('app').hidden = false;
      this.render();
    },

    async loadMeta() {
      try {
        this.meta = await API.get('/api/meta', { silent: true });
      } catch (_) { /* ignore */ }
    },

    bindGlobal() {
      window.addEventListener('hashchange', () => this.render());
      window.addEventListener('auth:expired', () => {
        this.user = null;
        if (!location.hash.startsWith('#/login')) {
          toast('登录状态已失效，请重新登录', 'warn');
          location.hash = '#/login';
        }
      });
      document.addEventListener('click', (e) => {
        const sidebar = document.querySelector('.sidebar');
        if (sidebar && sidebar.classList.contains('open')
          && !e.target.closest('.sidebar') && !e.target.closest('[data-nav-toggle]')) {
          sidebar.classList.remove('open');
        }
      });
    },

    matchRoute(pathname) {
      for (const route of ROUTES) {
        const keys = [];
        const pattern = route.path.split('/').map((seg) => {
          if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; }
          return seg;
        }).join('/');
        const m = new RegExp(`^${pattern}$`).exec(pathname);
        if (m) {
          const params = {};
          keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
          return { route, params };
        }
      }
      return null;
    },

    navigate(path, replace = false) {
      const target = `#${path}`;
      if (replace) location.replace(target);
      else if (location.hash === target) this.render();
      else location.hash = target;
    },

    async onLoggedIn(user) {
      this.user = user;
      await this.loadMeta();
      const redirect = sessionStorage.getItem('cv_after_login');
      if (redirect && redirect.startsWith('#/')) {
        sessionStorage.removeItem('cv_after_login');
        location.replace(redirect);
        return;
      }
      const target = user.role === 'admin' ? '/admin' : user.role === 'organizer' ? '/org' : '/home';
      this.navigate(target, true);
      this.render();
      if (user.mustChangePassword) {
        setTimeout(() => {
          toast('你的密码已被管理员重置，请先修改密码', 'warn', 4200);
          this.navigate('/profile');
        }, 400);
      }
    },

    /** 定时静默刷新当前页（用于签到看板等实时视图），保持滚动位置 */
    async autoRefresh() {
      const y = window.scrollY;
      await this.render();
      window.scrollTo(0, y);
    },

    async logout() {
      const current = this.user ? `${this.user.name}（${this.user.studentNo}）` : '当前账号';
      const yes = await modal({
        title: '退出登录 / 切换账号',
        body: `<p class="muted" style="line-height:1.9">即将退出 <b>${esc(current)}</b>。
          退出后返回登录页，可用其他学号重新登录。</p>`,
        okText: '退出并切换',
        danger: true,
        onOk: async () => {
          try { await API.post('/api/auth/logout'); } catch (_) { /* ignore */ }
          API.setToken('');
          sessionStorage.removeItem('cv_after_login');
          this.user = null;
          this.badges = {};
        },
      });
      if (yes) {
        this.navigate('/login', true);
        toast('已退出登录，请使用其他账号登录', 'success');
      }
    },

    renderShell(activeRoute, contentHtml, title) {
      const role = this.user ? this.user.role : 'student';
      const groups = NAV[role] || NAV.student;
      const navHtml = groups.map((group) => `
        <div class="nav-group">
          <div class="nav-group-title">${esc(group.group)}</div>
          ${group.items.map(([key, href, label, ico]) => {
            const badge = this.badges[key];
            return `<a class="nav-item ${activeRoute === key ? 'active' : ''}" href="#${href}">
              ${icon(ico, 18)}<span>${esc(label)}</span>
              ${badge ? `<span class="nav-badge">${badge > 99 ? '99+' : badge}</span>` : ''}
            </a>`;
          }).join('')}
        </div>`).join('');

      return `<div class="shell">
        <aside class="sidebar" id="sidebar">
          <div class="sidebar-brand">
            <div class="logo">
              <svg viewBox="0 0 64 64" width="22" height="22"><rect width="64" height="64" rx="16" fill="none"/><path d="M20 34l8 8 16-18" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </div>
            <div><strong>志愿工时平台</strong><span>VOLUNTEER HOURS</span></div>
          </div>
          ${navHtml}
          <div class="sidebar-footer">
            <div class="sidebar-user">
              <div class="avatar">${esc((this.user.name || '?').slice(-2))}</div>
              <div class="meta">
                <strong>${esc(this.user.name)}</strong>
                <span>${esc(ROLE_NAME[this.user.role] || '')}</span>
              </div>
              <button class="icon-btn" data-logout title="退出登录"
                style="width:30px;height:30px;margin-left:auto;background:rgba(255,255,255,.08);border-color:transparent;color:#c6d5ea">
                ${icon('logout', 15)}
              </button>
            </div>
          </div>
        </aside>

        <div class="main">
          <header class="topbar">
            <button class="icon-btn mobile-nav-toggle" data-nav-toggle>${icon('menu', 18)}</button>
            <h2 id="page-title">${esc(title)}</h2>
            <div class="topbar-right">
              <button class="icon-btn" data-notify title="消息通知">
                ${icon('bell', 18)}
                ${this.unread > 0 ? '<span class="dot"></span>' : ''}
              </button>
              <div class="avatar" title="${esc(this.user.name)}"
                style="background:var(--primary-soft);color:var(--primary-dark);cursor:pointer"
                data-profile>${esc((this.user.name || '?').slice(-2))}</div>
            </div>
          </header>
          <main class="content" id="view">${contentHtml}</main>
        </div>
      </div>`;
    },

    loadingHtml() {
      return `<div class="grid grid-3" style="margin-bottom:16px">
        ${Array.from({ length: 3 }).map(() => '<div class="card skeleton" style="height:104px"></div>').join('')}
      </div><div class="card skeleton" style="height:320px"></div>`;
    },

    async render() {
      // 渲染序号：快速切换页面时，丢弃后返回的旧渲染结果，避免旧页面覆盖新页面
      const seq = (this._renderSeq || 0) + 1;
      this._renderSeq = seq;

      const raw = location.hash.replace(/^#/, '') || '/';
      const [pathname, queryString] = raw.split('?');
      const query = new URLSearchParams(queryString || '');
      const root = document.getElementById('app');

      // 根路径（直接输入域名或端口）重定向到登录页 / 各角色首页
      if (!pathname || pathname === '/') {
        if (!this.user) {
          location.replace('#/login');
        } else {
          const home = this.user.role === 'admin' ? '/admin'
            : this.user.role === 'organizer' ? '/org' : '/home';
          location.replace(`#${home}`);
        }
        return;
      }

      const matched = this.matchRoute(pathname);

      if (!matched) {
        const notFound = `<div class="card card-pad text-center" style="padding:60px 20px">
          <div style="font-size:44px;font-weight:600;color:var(--ink-4);letter-spacing:-.02em">404</div>
          <h3 class="mt-12">页面不存在</h3>
          <p class="muted small mt-8">地址可能有误，或该页面已被移除。</p>
          <a class="btn btn-primary mt-20" href="#${this.user ? (this.user.role === 'admin' ? '/admin' : this.user.role === 'organizer' ? '/org' : '/home') : '/login'}">返回首页</a>
        </div>`;
        root.innerHTML = this.user
          ? this.renderShell('', notFound, '页面不存在')
          : `<div style="min-height:100vh;display:grid;place-items:center;padding:20px">${notFound}</div>`;
        return;
      }

      const { route, params } = matched;
      this.currentRoute = route;

      // 鉴权
      if (!route.guest && !this.user) {
        sessionStorage.setItem('cv_after_login', location.hash);
        location.replace('#/login');
        return;
      }
      if (route.guest && this.user && route.view === 'auth') {
        this.navigate(this.user.role === 'admin' ? '/admin' : this.user.role === 'organizer' ? '/org' : '/home', true);
        return;
      }
      if (route.roles && this.user && !route.roles.includes(this.user.role)) {
        root.innerHTML = this.renderShell('', `<div class="card card-pad text-center" style="padding:60px">
          <div style="color:var(--danger)">${icon('alert', 40)}</div>
          <h2 class="mt-16">无访问权限</h2>
          <p class="muted mt-8">当前角色为「${esc(ROLE_NAME[this.user.role])}」，无法访问该页面。</p>
          <a class="btn btn-primary mt-20" href="#/home">返回首页</a>
        </div>`, '无访问权限');
        // 仍然写入日志由后端负责（前端不发请求）
        return;
      }

      const view = resolveView(route.view);
      if (!view) {
        root.innerHTML = `<div class="card card-pad">页面组件缺失：${esc(route.view)}</div>`;
        return;
      }

      // 骨架屏
      if (route.bare) root.innerHTML = '<div style="padding:60px;text-align:center" class="muted">加载中…</div>';
      else root.innerHTML = this.renderShell(route.nav, this.loadingHtml(), route.title);

      try {
        const html = await view.render({ ...params, query, route });
        if (seq !== this._renderSeq) return;
        if (route.bare) {
          root.innerHTML = html;
        } else {
          root.innerHTML = this.renderShell(route.nav, html, route.title);
        }
        if (view.mount) await view.mount(root, { ...params, query, route });
        if (seq !== this._renderSeq) return;
        window.scrollTo({ top: 0 });
        this.refreshBadges();
      } catch (err) {
        if (seq !== this._renderSeq) return;
        if (err.status === 401) return;
        const msg = err.message || '页面加载失败';
        root.innerHTML = route.bare ? `<div class="card card-pad">${esc(msg)}</div>`
          : this.renderShell(route.nav, `<div class="card card-pad text-center" style="padding:50px">
              <div style="color:var(--danger)">${icon('alert', 36)}</div>
              <h3 class="mt-16">加载失败</h3>
              <p class="muted mt-8">${esc(msg)}</p>
              <button class="btn mt-16" onclick="location.reload()">重新加载</button>
            </div>`, route.title);
      }
    },

    async refreshBadges() {
      if (!this.user) return;
      try {
        if (this.user.role === 'admin') {
          const d = await API.get('/api/admin/dashboard', { silent: true });
          this.badges['admin-activities'] = d.pendingActivities;
          this.badges['admin-appeals'] = d.openAppeals;
          this.badges['admin-workhours'] = d.anomalies;
          this.badges['admin-applications'] = d.pendingOrganizerApplications;
        } else if (this.user.role === 'organizer') {
          const d = await API.get('/api/organizer/dashboard', { silent: true });
          this.badges['org-supplements'] = d.pendingSupplements;
        }
        const me = await API.get('/api/auth/me', { silent: true });
        this.unread = me.unreadNotifications || 0;
        // 轻量更新角标
        document.querySelectorAll('.nav-item .nav-badge').forEach((b) => b.remove());
        const groups = NAV[this.user.role] || [];
        groups.forEach((g) => g.items.forEach(([key, href]) => {
          const badge = this.badges[key];
          if (!badge) return;
          const el = document.querySelector(`.nav-item[href="#${href}"]`);
          if (el) {
            const span = document.createElement('span');
            span.className = 'nav-badge';
            span.textContent = badge > 99 ? '99+' : badge;
            el.appendChild(span);
          }
        }));
      } catch (_) { /* ignore */ }
    },
  };

  function resolveView(name) {
    const parts = name.split('.');
    let node = window.Views;
    for (const p of parts) {
      if (!node) return null;
      node = node[p];
    }
    return node && typeof node.render === 'function' ? node : null;
  }

  window.App = App;
  window.resolveView = resolveView;

  // 顶部全局按钮代理
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-logout]')) { App.logout(); }
    else if (e.target.closest('[data-notify]')) { App.navigate('/notifications'); }
    else if (e.target.closest('[data-profile]')) { App.navigate('/profile'); }
    else if (e.target.closest('[data-nav-toggle]')) {
      document.getElementById('sidebar').classList.toggle('open');
    }
  });

  // 启动
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => App.boot());
  } else {
    App.boot();
  }
})();
