/**
 * 鉴权测试：初始化 → 登录 → 防爆破 → 改密失效 → 开关鉴权 → 旧配置迁移
 * 运行：node scripts/test-auth.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = 8271;
const BASE = `http://127.0.0.1:${PORT}`;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cineflow-auth-'));
const DATA = path.join(TMP, 'data');
fs.mkdirSync(DATA, { recursive: true });

let pass = 0;
const fails = [];
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fails.push(name);
    console.log(`  ✗ ${name} ${extra}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer(env = {}) {
  const child = spawn(process.execPath, ['server/src/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: DATA, ...env },
    stdio: 'ignore',
  });
  return child;
}

async function waitUp(timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch {
      /* 未就绪 */
    }
    await sleep(200);
  }
  return false;
}

/** 带 cookie 罐的请求 */
function client() {
  let cookie = '';
  return {
    get cookie() {
      return cookie;
    },
    set cookie(v) {
      cookie = v;
    },
    async req(method, url, body) {
      const res = await fetch(BASE + url, {
        method,
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      });
      const setCookie = res.headers.getSetCookie?.() || [];
      for (const c of setCookie) {
        const pair = c.split(';')[0];
        if (pair.startsWith('cf_session=')) {
          cookie = pair.endsWith('cf_session=') ? '' : pair;
        }
      }
      let data = null;
      const txt = await res.text();
      try {
        data = txt ? JSON.parse(txt) : null;
      } catch {
        data = { raw: txt };
      }
      return { status: res.status, data, headers: res.headers };
    },
  };
}

const srv = startServer();
if (!(await waitUp())) {
  console.log('服务未启动');
  process.exit(1);
}

try {
  const c = client();

  console.log('\n[1] 首次启动必须拦在初始化之前');
  const me0 = await c.req('GET', '/api/auth/me');
  ok('/me 报告 needsSetup', me0.data?.needsSetup === true && me0.data?.authenticated === false);
  const noAuth = await c.req('GET', '/api/settings');
  ok('未初始化时业务接口 401', noAuth.status === 401 && noAuth.data?.code === 'SETUP_REQUIRED', JSON.stringify(noAuth.data));
  const noAuth2 = await c.req('GET', '/api/tasks');
  ok('任务接口同样被拦', noAuth2.status === 401);
  const health = await c.req('GET', '/api/health');
  ok('健康检查仍公开', health.status === 200);

  console.log('\n[2] 初始化校验');
  const weak = await c.req('POST', '/api/auth/setup', { username: 'admin', password: '123' });
  ok('弱密码被拒', weak.status === 400, weak.data?.error);
  const pureNum = await c.req('POST', '/api/auth/setup', { username: 'admin', password: '12345678' });
  ok('纯数字被拒', pureNum.status === 400, pureNum.data?.error);
  const badName = await c.req('POST', '/api/auth/setup', { username: 'a', password: 'Strong#2026' });
  ok('非法用户名被拒', badName.status === 400, badName.data?.error);

  const setup = await c.req('POST', '/api/auth/setup', { username: 'admin', password: 'Strong#2026' });
  ok('初始化成功', setup.status === 200, JSON.stringify(setup.data));
  ok('初始化后自动登录（拿到会话）', c.cookie.includes('cf_session='));

  const afterSetup = await c.req('GET', '/api/settings');
  ok('初始化后可访问业务接口', afterSetup.status === 200);

  const again = await c.req('POST', '/api/auth/setup', { username: 'hacker', password: 'Hacked#2026' });
  ok('重复初始化被拒（防抢占）', again.status === 409, JSON.stringify(again.data));

  console.log('\n[3] 未登录访问');
  const anon = client();
  const a1 = await anon.req('GET', '/api/settings');
  ok('无会话 401', a1.status === 401 && a1.data?.code === 'UNAUTHORIZED');
  const a2 = await anon.req('PUT', '/api/settings', { general: { concurrency: 9 } });
  ok('写接口同样 401', a2.status === 401);

  console.log('\n[4] 登录与防爆破');
  const wrong = await anon.req('POST', '/api/auth/login', { username: 'admin', password: 'wrong-pass' });
  ok('错误密码 401', wrong.status === 401 && wrong.data?.code === 'BAD_CREDENTIALS');
  ok('返回剩余次数', typeof wrong.data?.remaining === 'number', JSON.stringify(wrong.data));

  // 再失败 4 次 → 触发锁定
  for (let i = 0; i < 4; i++) {
    await anon.req('POST', '/api/auth/login', { username: 'admin', password: 'wrong-pass' });
  }
  const locked = await anon.req('POST', '/api/auth/login', { username: 'admin', password: 'Strong#2026' });
  ok('连续失败后锁定（正确密码也被拒）', locked.status === 429 && locked.data?.code === 'LOCKED', JSON.stringify(locked.data));
  ok('锁定返回 retryAfter', locked.data?.retryAfter > 0);

  console.log('\n[5] 换 IP 视角登录（绕过身份桶，验证锁定是按 ip+用户 维度）');
  const other = client();
  const wrongUser = await other.req('POST', '/api/auth/login', { username: 'someone', password: 'x' });
  ok('其他用户名不受同一身份桶影响', wrongUser.status === 401, JSON.stringify(wrongUser.status));

  console.log('\n[6] 改密码：必须验旧密码，且旧会话立即失效');
  const noCur = await c.req('POST', '/api/settings/security', { newPassword: 'Another#2026' });
  ok('缺当前密码被拒', noCur.status === 403, JSON.stringify(noCur.data));
  const badCur = await c.req('POST', '/api/settings/security', { currentPassword: 'nope', newPassword: 'Another#2026' });
  ok('当前密码错误被拒', badCur.status === 403);

  const oldCookie = c.cookie;
  const changed = await c.req('POST', '/api/settings/security', {
    currentPassword: 'Strong#2026',
    newPassword: 'Another#2026',
  });
  ok('改密成功', changed.status === 200 && changed.data?.passwordChanged === true, JSON.stringify(changed.data));

  const stale = client();
  stale.cookie = oldCookie;
  const staleRes = await stale.req('GET', '/api/settings');
  ok('改密前签发的会话失效', staleRes.status === 401, JSON.stringify(staleRes.data));

  const fresh = await c.req('GET', '/api/settings');
  ok('改密后当前设备的会话被续上', fresh.status === 200);

  console.log('\n[7] 关闭 / 重新开启访问保护');
  const off = await c.req('POST', '/api/settings/security', {
    currentPassword: 'Another#2026',
    authEnabled: false,
  });
  ok('可关闭鉴权', off.status === 200 && off.data?.authEnabled === false, JSON.stringify(off.data));

  const anon2 = client();
  const open = await anon2.req('GET', '/api/settings');
  ok('关闭后免登录可访问', open.status === 200);

  const hijack = await anon2.req('POST', '/api/settings/security', { newPassword: 'Hijack#2026' });
  ok('关闭状态下改密仍需原密码（防劫持）', hijack.status === 403, JSON.stringify(hijack.data));

  const reOn = await anon2.req('POST', '/api/settings/security', {
    currentPassword: 'Another#2026',
    authEnabled: true,
  });
  ok('可重新开启鉴权', reOn.status === 200 && reOn.data?.authEnabled === true);

  console.log('\n[8] 旧配置迁移：authEnabled=false 且无密码 → 强制初始化');
  srv.kill();
  await sleep(600);
  const { default: Database } = await import('better-sqlite3');
  const dbPath = path.join(DATA, 'cineflow.db');
  const db = new Database(dbPath);
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('security');
  const sec = JSON.parse(row.value);
  db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(
    JSON.stringify({ ...sec, authEnabled: false, passwordHash: '' }),
    'security'
  );
  db.close();

  const srv2 = startServer();
  if (!(await waitUp())) throw new Error('重启失败');
  const legacy = client();
  const lm = await legacy.req('GET', '/api/auth/me');
  ok('旧配置被迁移为需要初始化', lm.data?.needsSetup === true && lm.data?.authEnabled === true, JSON.stringify(lm.data));
  const legacyApi = await legacy.req('GET', '/api/settings');
  ok('迁移后接口不可裸奔', legacyApi.status === 401);
  srv2.kill();
} catch (err) {
  console.log('\n异常：', err.message);
  fails.push('异常');
} finally {
  try {
    srv.kill();
  } catch {
    /* ignore */
  }
  fs.rmSync(TMP, { recursive: true, force: true });
}

console.log('\n' + (fails.length === 0 ? `✅ 全部通过（${pass} 项）` : `❌ 失败 ${fails.length} 项：${fails.join(', ')}`));
process.exit(fails.length === 0 ? 0 : 1);
