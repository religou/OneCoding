let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: {} };
  if (opts.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch {
    const err = new Error('网络连接失败，请检查服务是否运行');
    err.status = 0;
    throw err;
  }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }
  if (!res.ok || (data && data.ok === false)) {
    const err = new Error((data && data.error) || `请求失败（HTTP ${res.status}）`);
    err.status = res.status;
    err.data = data;
    if (res.status === 401 && !opts.allow401 && path !== '/api/login' && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw err;
  }
  return data;
}

export function formatApiError(err) {
  if (!err) return '操作失败';
  if (err.data && Array.isArray(err.data.blockers) && err.data.blockers.length) {
    return `${err.message}：${err.data.blockers.join('；')}`;
  }
  return err.message || '操作失败';
}
