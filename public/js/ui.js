/* 通用 UI 组件与格式化工具 */
(function () {
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1.2"/><circle cx="3.5" cy="12" r="1.2"/><circle cx="3.5" cy="18" r="1.2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5S20 17 20 21"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 21c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M17 4.6a3.5 3.5 0 0 1 0 6.8"/><path d="M18 15.2c2.2.6 3.6 2.5 3.6 5.8"/>',
    bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>',
    activity: '<path d="M3 12h4l2.5 7 5-14L17 12h4"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20h1"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    pin: '<path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M4 20h16"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 9v5M12 17.5v.5"/>',
    inbox: '<path d="M3 12h5l2 3h4l2-3h5"/><path d="M5 4h14l2 8v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6z"/>',
    award: '<circle cx="12" cy="9" r="5"/><path d="m8.5 13.5-2 7 5.5-3 5.5 3-2-7"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
    link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    megaphone: '<path d="m3 11 18-6v14L3 13z"/><path d="M6 12v6a3 3 0 0 0 6 0"/>',
    star: '<path d="m12 3 2.8 5.9 6.2.8-4.6 4.4 1.2 6.3L12 17.6 6.4 20.4l1.2-6.3L3 9.7l6.2-.8z"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  };

  function icon(name, size = 18, cls = '') {
    const path = ICONS[name] || ICONS.inbox;
    return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
  }

  function esc(value) {
    return String(value === null || value === undefined ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function parseDate(value) {
    if (!value) return null;
    if (value instanceof Date) return value;
    const d = new Date(String(value).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function fmtDate(value) {
    const d = parseDate(value);
    if (!d) return '—';
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function fmtDateTime(value, withYear = true) {
    const d = parseDate(value);
    if (!d) return '—';
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return withYear
      ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`
      : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${time}`;
  }

  function fmtTime(value) {
    const d = parseDate(value);
    if (!d) return '—';
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtRange(start, end, withDate = true) {
    if (!start || !end) return '—';
    const s = parseDate(start); const e = parseDate(end);
    if (withDate) {
      if (s.toDateString() === e.toDateString()) {
        return `${fmtDate(s)} ${fmtTime(s)} - ${fmtTime(e)}`;
      }
      return `${fmtDateTime(s)} - ${fmtDateTime(e)}`;
    }
    return `${fmtTime(s)} - ${fmtTime(e)}`;
  }

  function relative(value) {
    const d = parseDate(value);
    if (!d) return '';
    const diff = Date.now() - d.getTime();
    const abs = Math.abs(diff);
    const suffix = diff >= 0 ? '前' : '后';
    if (abs < 60 * 1000) return '刚刚';
    if (abs < 3600 * 1000) return `${Math.floor(abs / 60000)} 分钟${suffix}`;
    if (abs < 86400 * 1000) return `${Math.floor(abs / 3600000)} 小时${suffix}`;
    if (abs < 30 * 86400 * 1000) return `${Math.floor(abs / 86400000)} 天${suffix}`;
    return fmtDate(d);
  }

  function hours(value) {
    const n = Number(value || 0);
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  }

  function duration(minutes) {
    const m = Number(minutes || 0);
    if (m < 60) return `${m} 分钟`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h} 小时 ${rest} 分` : `${h} 小时`;
  }

  const ACTIVITY_STATUS = {
    draft: ['草稿', 'tag-gray'],
    pending: ['待审核', 'tag-amber'],
    approved: ['已上架', 'tag-green'],
    rejected: ['已驳回', 'tag-red'],
    offline: ['已下架', 'tag-gray'],
    finished: ['已结束', 'tag-blue'],
  };

  const ENROLL_STATUS = {
    pending: ['待确认', 'tag-amber'],
    approved: ['已确认', 'tag-green'],
    rejected: ['已驳回', 'tag-red'],
    cancelled: ['已撤销', 'tag-gray'],
  };

  const APPEAL_STATUS = {
    submitted: ['待受理', 'tag-amber'],
    processing: ['处理中', 'tag-blue'],
    approved: ['已更正', 'tag-green'],
    rejected: ['未予调整', 'tag-gray'],
  };

  const HOURS_STATUS = {
    granted: ['已发放', 'tag-green'],
    withheld: ['未发放', 'tag-gray'],
    adjusted: ['已调整', 'tag-purple'],
  };

  function tag(text, cls = '') { return `<span class="tag ${cls}">${esc(text)}</span>`; }
  /** 报名状态标签（approved = 已确认） */
  function enrollStatusTag(status) {
    const item = ENROLL_STATUS[status];
    return item ? tag(item[0], item[1]) : tag(status || '—', 'tag-gray');
  }
  /** 申诉状态标签（approved = 已更正） */
  function appealStatusTag(status) {
    const item = APPEAL_STATUS[status];
    return item ? tag(item[0], item[1]) : tag(status || '—', 'tag-gray');
  }
  /** 工时状态标签 */
  function hoursStatusTag(status) {
    const item = HOURS_STATUS[status];
    return item ? tag(item[0], item[1]) : tag(status || '—', 'tag-gray');
  }
  function statusTag(status) {
    // 通用兜底：按报名 -> 申诉 -> 工时 -> 活动 的顺序匹配，调用方应优先使用具体函数
    if (ENROLL_STATUS[status]) return enrollStatusTag(status);
    if (APPEAL_STATUS[status]) return appealStatusTag(status);
    if (HOURS_STATUS[status]) return hoursStatusTag(status);
    return activityStatusTag(status);
  }
  function activityStatusTag(status) {
    const item = ACTIVITY_STATUS[status];
    return item ? tag(item[0], item[1]) : tag(status, 'tag-gray');
  }

  function toast(message, type = 'info', timeout = 2600) {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const ico = type === 'success' ? 'checkCircle' : type === 'error' ? 'alert' : type === 'warn' ? 'alert' : 'bell';
    el.innerHTML = `${icon(ico, 16)}<span>${esc(message)}</span>`;
    root.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .2s, transform .2s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      setTimeout(() => el.remove(), 220);
    }, timeout);
  }

  /** 通用弹窗：返回 Promise，confirm 时 resolve(true) */
  function modal(options = {}) {
    const {
      title = '', body = '', okText = '确定', cancelText = '取消',
      onOk = null, onCancel = null, width = '', footer = true, danger = false,
    } = options;
    return new Promise((resolve) => {
      const root = document.getElementById('modal-root');
      const mask = document.createElement('div');
      mask.className = 'modal-mask';
      mask.innerHTML = `
        <div class="modal" ${width ? `style="width:min(${width},100%)"` : ''}>
          <div class="modal-head">
            <h3>${esc(title)}</h3>
            <button class="close" aria-label="关闭">×</button>
          </div>
          <div class="modal-body">${body}</div>
          ${footer ? `<div class="modal-foot">
            <button class="btn" data-act="cancel">${esc(cancelText)}</button>
            <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(okText)}</button>
          </div>` : ''}
        </div>`;
      root.appendChild(mask);
      const close = (value) => {
        mask.remove();
        document.removeEventListener('keydown', onKey);
        resolve(value);
      };
      const onKey = (e) => { if (e.key === 'Escape') { if (onCancel) onCancel(); close(false); } };
      document.addEventListener('keydown', onKey);
      mask.querySelector('.close').onclick = () => { if (onCancel) onCancel(); close(false); };
      mask.addEventListener('click', (e) => {
        if (e.target === mask) { if (onCancel) onCancel(); close(false); }
      });
      if (footer) {
        mask.querySelector('[data-act="cancel"]').onclick = () => { if (onCancel) onCancel(); close(false); };
        mask.querySelector('[data-act="ok"]').onclick = async () => {
          const btn = mask.querySelector('[data-act="ok"]');
          if (onOk) {
            btn.disabled = true;
            try {
              const result = await onOk(mask);
              if (result === false) { btn.disabled = false; return; }
            } catch (err) {
              btn.disabled = false;
              toast(err.message || '操作失败', 'error');
              return;
            }
          }
          close(true);
        };
      }
      const firstInput = mask.querySelector('input, select, textarea');
      if (firstInput) setTimeout(() => firstInput.focus(), 60);
    });
  }

  function confirmDialog(title, message, okText = '确认') {
    return modal({
      title,
      body: `<p class="muted" style="line-height:1.8">${esc(message)}</p>`,
      okText,
      danger: /删除|停用|驳回|撤销/.test(okText + title + message),
    });
  }

  function emptyState(text = '暂无数据', sub = '', iconName = 'inbox') {
    return `<div class="empty">${icon(iconName, 34)}<div>${esc(text)}</div>
      ${sub ? `<div class="small" style="margin-top:4px">${esc(sub)}</div>` : ''}</div>`;
  }

  function skeletonList(count = 3, height = 74) {
    return `<div style="padding:16px">${Array.from({ length: count }).map(() =>
      `<div class="skeleton" style="height:${height}px;margin-bottom:12px"></div>`).join('')}</div>`;
  }

  /** 分页控件：返回 HTML，需配合 bindPager 使用 */
  function pager(data, onPage) {
    const { page = 1, pageSize = 20, total = 0 } = data || {};
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
    const end = Math.min(total, page * pageSize);
    return `<div class="pagination">
      <span class="info">共 ${total} 条 · 当前 ${start}-${end}</span>
      <button data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>${icon('left', 14)}</button>
      ${Array.from({ length: pages }).slice(0, 7).map((_, i) => {
        const p = pages <= 7 ? i + 1 : (page <= 4 ? i + 1 : Math.min(pages - 6 + i, page - 3 + i));
        return `<button data-page="${p}" class="${p === page ? 'active' : ''}">${p}</button>`;
      }).join('')}
      <button data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>${icon('right', 14)}</button>
    </div>`;
  }

  function bindPager(container, onPage) {
    container.querySelectorAll('.pagination button[data-page]').forEach((btn) => {
      btn.onclick = () => {
        const p = Number(btn.dataset.page);
        if (p >= 1 && !btn.disabled) onPage(p);
      };
    });
  }

  /** 表单取值：按 name 收集 */
  function formValues(form) {
    const out = {};
    new FormData(form).forEach((v, k) => { out[k] = v; });
    return out;
  }

  function setLoading(container, html) { container.innerHTML = html; }

  /** Chart.js 简易封装（跟随主题） */
  const chartInstances = new WeakMap();
  function chart(canvas, config) {
    if (!window.Chart) return null;
    const existing = chartInstances.get(canvas);
    if (existing) existing.destroy();
    const instance = new Chart(canvas, {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        // 缩短入场动画，避免切页或截图时停在空白首帧
        animation: { duration: 400 },
        plugins: {
          legend: { labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, font: { size: 12 } } },
          ...(config.options && config.options.plugins),
        },
        scales: config.options && config.options.scales,
        ...config.options,
      },
    });
    chartInstances.set(canvas, instance);
    return instance;
  }

  function copyText(text) {
    if (navigator.clipboard) {
      return navigator.clipboard.writeText(text).then(() => toast('已复制到剪贴板', 'success'));
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('已复制到剪贴板', 'success');
    return Promise.resolve();
  }

  window.UI = {
    icon, esc, fmtDate, fmtDateTime, fmtTime, fmtRange, relative, hours, duration,
    tag, statusTag, activityStatusTag, enrollStatusTag, appealStatusTag, hoursStatusTag,
    ACTIVITY_STATUS, ENROLL_STATUS, APPEAL_STATUS, HOURS_STATUS,
    toast, modal, confirm: confirmDialog, emptyState, skeletonList, pager, bindPager,
    formValues, setLoading, chart, copyText, parseDate,
  };
})();
