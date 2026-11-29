const BASE = '';

async function handle(res) {
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    // 会话失效 / 未初始化：通知根组件切到登录页或初始化页
    // 登录失败（BAD_CREDENTIALS）不触发，否则会自己把自己踢回登录页
    if (res.status === 401 && (data?.code === 'UNAUTHORIZED' || data?.code === 'SETUP_REQUIRED')) {
      window.dispatchEvent(new CustomEvent('cf:unauthorized', { detail: data }));
    }
    const err = new Error(data?.error || `请求失败 (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  return data;
}

const opts = (method, body) => ({
  method,
  credentials: 'same-origin',
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body ?? {}),
});

export const api = {
  get: (url) => fetch(BASE + url, { credentials: 'same-origin' }).then(handle),
  post: (url, body) => fetch(BASE + url, opts('POST', body)).then(handle),
  put: (url, body) => fetch(BASE + url, opts('PUT', body)).then(handle),
  del: (url) => fetch(BASE + url, { method: 'DELETE', credentials: 'same-origin' }).then(handle),
};
