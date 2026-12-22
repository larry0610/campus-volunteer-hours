/* 前端 API 封装：统一错误处理、401 跳转、上传 */
(function () {
  const TOKEN_KEY = 'cv_token';

  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || '';
  }

  function setToken(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  function deviceId() {
    let id = localStorage.getItem('cv_device');
    if (!id) {
      id = 'WEB-' + Math.random().toString(36).slice(2, 10).toUpperCase();
      localStorage.setItem('cv_device', id);
    }
    return id;
  }

  async function request(method, path, body, options = {}) {
    const headers = { 'X-Device-Id': deviceId() };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload = body;
    if (body !== undefined && body !== null && !(body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
    } catch (err) {
      throw new ApiError(0, '网络连接失败，请检查服务是否运行');
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      if (res.ok) return res;
      throw new ApiError(res.status, `请求失败（${res.status}）`);
    }
    const json = await res.json();
    if (!res.ok || json.code !== 0) {
      const err = new ApiError(res.status, json.message || '请求失败', json);
      if (res.status === 401 && !options.silent) {
        setToken('');
        window.dispatchEvent(new CustomEvent('auth:expired'));
      }
      throw err;
    }
    return json.data;
  }

  class ApiError extends Error {
    constructor(status, message, payload) {
      super(message);
      this.status = status;
      this.payload = payload;
    }
  }

  window.API = {
    get: (p, o) => request('GET', p, null, o),
    post: (p, b, o) => request('POST', p, b, o),
    put: (p, b, o) => request('PUT', p, b, o),
    del: (p, b, o) => request('DELETE', p, b, o),
    upload: (p, formData) => request('POST', p, formData),
    setToken,
    getToken,
    deviceId,
    ApiError,
    /** 下载文件：带鉴权头，用 blob 触发浏览器保存 */
    async download(path, fallbackName) {
      const headers = { 'X-Device-Id': deviceId() };
      const token = getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(path, { headers, credentials: 'same-origin' });
      if (!res.ok) {
        let msg = '导出失败';
        try { const j = await res.json(); msg = j.message || msg; } catch (_) { /* ignore */ }
        throw new ApiError(res.status, msg);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      let filename = fallbackName || 'download.xlsx';
      const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
      const plain = /filename="?([^";]+)"?/i.exec(disposition);
      if (star) filename = decodeURIComponent(star[1]);
      else if (plain) filename = plain[1];
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return true;
    },
  };
})();