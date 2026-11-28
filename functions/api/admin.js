// POST /api/admin  —— 管理员登录：校验口令，签发设备会话；body.kick 可踢掉指定设备
// GET  /api/admin  —— 列出当前管理员设备会话（不返回 token）
// DELETE /api/admin —— 退出登录：释放当前设备会话
// 绑定：D1 变量名 DB，表 admin_sessions(token, device_id, at, expires_at, device_label)
// 同一管理员最多 8 台设备同时在线；第 9 台登录时替换最早登录的一台。
// 会话有效期 1 天；到期前 10 秒内允许点「继续工作」再延长 1 天，超时强制重新登录。

import { json, verifyTurnstile } from './_lib.js';
const LIMIT = 8;
const DAY_MS = 24 * 60 * 60 * 1000;
const GRACE_MS = 10 * 1000;
const ONLINE_MS = 30 * 60 * 1000;

function normKey(v) { return String(v || '').replace(/\s+/g, '').toLowerCase(); }

function newToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function now() { return new Date().toISOString().slice(0, 19).replace('T', ' '); }
function nextExpiry() { return new Date(Date.now() + DAY_MS).toISOString(); }

function expiresMs(v) {
  const t = Date.parse(String(v || ''));
  return Number.isFinite(t) ? t : 0;
}

// at 统一存成 UTC 的 YYYY-MM-DD HH:MM:SS；补上 Z 再解析，避免不同运行时按本地时区解读
function atMs(v) {
  let s = String(v || '').trim();
  if (!s) return 0;
  if (!/[Zz]|[+-]\d{2}:?\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

function deviceLabel(request) {
  const ua = String((request.headers.get('user-agent') || '')).slice(0, 300);
  let os = '未知设备';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = /Mobile/i.test(ua) ? 'Android 手机' : 'Android 平板';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '浏览器';
  if (/MicroMessenger/i.test(ua)) browser = '微信';
  else if (/EdgiOS|Edg\//i.test(ua)) browser = 'Edge';
  else if (/CriOS/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/QQBrowser/i.test(ua)) browser = 'QQ浏览器';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return (os + ' · ' + browser).slice(0, 40);
}

async function ensureTable(env) {
  await env.DB.prepare(
    'CREATE TABLE IF NOT EXISTS admin_sessions (' +
    'token TEXT PRIMARY KEY, device_id TEXT NOT NULL, at TEXT NOT NULL, expires_at TEXT, device_label TEXT)'
  ).run();
  // 兼容旧表：没有 expires_at / device_label 列时补上
  try {
    const info = await env.DB.prepare('PRAGMA table_info(admin_sessions)').all();
    const cols = (info.results || []).map(r => String(r.name || ''));
    if (!cols.includes('expires_at')) {
      await env.DB.prepare('ALTER TABLE admin_sessions ADD COLUMN expires_at TEXT').run();
    }
    if (!cols.includes('device_label')) {
      await env.DB.prepare('ALTER TABLE admin_sessions ADD COLUMN device_label TEXT').run();
    }
  } catch (e) { }
}

async function activeCount(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM admin_sessions').first();
  return row ? Number(row.n) || 0 : 0;
}

async function currentSession(request, env) {
  const token = String(request.headers.get('x-admin-token') || '').trim();
  if (!token) return null;
  const row = await env.DB.prepare(
    'SELECT token, device_id, at, expires_at FROM admin_sessions WHERE token = ?'
  ).bind(token).first();
  if (!row) return null;
  const exp = expiresMs(row.expires_at);
  if (row.expires_at && (!exp || Date.now() > exp + GRACE_MS)) return null;
  return row;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ error: '服务端未绑定数据库' }, 500);
  await ensureTable(env);
  const me = await currentSession(request, env);
  if (!me) return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);

  // 打开设备列表本身也算一次活跃；at 用于下次挤掉时排序
  try {
    await env.DB.prepare('UPDATE admin_sessions SET at = ?, device_label = ? WHERE token = ?')
      .bind(now(), deviceLabel(request), me.token).run();
  } catch (e) { }

  const rows = await env.DB.prepare(
    'SELECT device_id, device_label, at, expires_at FROM admin_sessions ORDER BY at DESC'
  ).all();
  const nowMs = Date.now();
  const sessions = (rows.results || []).map(r => {
    const exp = expiresMs(r.expires_at);
    const expired = !!(r.expires_at && exp && nowMs > exp + GRACE_MS);
    const activeAt = atMs(r.at);
    const online = !expired && activeAt > 0 && (nowMs - activeAt) <= ONLINE_MS;
    return {
      deviceId: String(r.device_id || ''),
      deviceLabel: String(r.device_label || ''),
      at: String(r.at || ''),
      expiresAt: String(r.expires_at || ''),
      expired,
      online,
      current: String(r.device_id || '') === String(me.device_id || '')
    };
  });
  return json({
    ok: true,
    active: sessions.length,
    online: sessions.filter(s => s.online).length,
    limit: LIMIT,
    currentDeviceId: String(me.device_id || ''),
    sessions
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_KEY) return json({ error: '服务端未配置 ADMIN_KEY' }, 500);
  if (!env.DB) return json({ error: '服务端未绑定数据库' }, 500);

  let body = {};
  try { body = await request.json(); } catch (e) { }
  const device = String(body.device || '').trim().slice(0, 80) || 'unknown';
  const token = String(body.token || '').trim();
  const manual = !!body.manual;
  const extend = !!body.extend;
  const kick = String(body.kick || '').trim().slice(0, 80);
  const label = deviceLabel(request);

  // 手动登录先做人机验证，再校验口令；否则错误口令会绕过挑战。
  // 已持有有效令牌的自动恢复/续期/踢设备仍然不重复挑战。
  if (manual) {
    const ts = await verifyTurnstile(request, env, body.turnstileToken);
    if (!ts.ok) return json({ error: ts.error, code: 'turnstile' }, 403);
  }

  if (normKey(request.headers.get('x-admin-key')) !== normKey(env.ADMIN_KEY)) {
    return json({ error: '口令不对' }, 401);
  }

  await ensureTable(env);

  // 踢掉指定设备：只允许已登录管理员操作，且不能踢当前设备
  if (kick) {
    const me = await currentSession(request, env);
    if (!me) return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);
    if (kick === String(me.device_id)) return json({ error: '不能踢掉当前设备' }, 400);
    await env.DB.prepare('DELETE FROM admin_sessions WHERE device_id = ?').bind(kick).run();
    return json({ ok: true, kicked: kick, active: await activeCount(env), limit: LIMIT });
  }

  // 同一设备刷新页面时复用已有会话，不额外占名额
  if (token) {
    const row = await env.DB.prepare(
      'SELECT token, expires_at FROM admin_sessions WHERE token = ?'
    ).bind(token).first();

    if (row) {
      const exp = row.expires_at || '';
      const expTime = expiresMs(exp);
      const expiredGrace = expTime && Date.now() > expTime + GRACE_MS;
      const expiredHard = expTime && Date.now() > expTime;

      if (extend) {
        if (expiredGrace) return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);
        const freshExp = nextExpiry();
        await env.DB.prepare('UPDATE admin_sessions SET at = ?, expires_at = ?, device_label = ? WHERE token = ?')
          .bind(now(), freshExp, label, token).run();
        return json({ ok: true, token, active: await activeCount(env), limit: LIMIT, evicted: false, expiresAt: freshExp });
      }

      if (expiredHard && !manual) {
        return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);
      }

      if (expiredGrace && manual) {
        // 已经超过 10 秒宽限，手动登录时作废旧会话，下面重新签发
        await env.DB.prepare('DELETE FROM admin_sessions WHERE token = ?').bind(token).run();
      } else {
        // 正常刷新：不延长有效期；手动登录：重新计算 1 天
        const freshExp = (manual || !expTime) ? nextExpiry() : exp;
        await env.DB.prepare('UPDATE admin_sessions SET at = ?, expires_at = ?, device_label = ? WHERE token = ?')
          .bind(now(), freshExp, label, token).run();
        return json({ ok: true, token, active: await activeCount(env), limit: LIMIT, evicted: false, expiresAt: freshExp });
      }
    } else if (!manual) {
      // 自动恢复登录时，旧令牌失效就回登录页，避免被顶下线的设备又挤掉别人。
      // 手动输入口令时允许换发新会话，避免旧令牌卡住登录。
      return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);
    }
  }

  // 自动恢复/续期必须走到上面的已存在会话分支；没有会话时不能靠口令直接签发，
  // 否则 manual=false 会绕过人机验证，等于给登录接口留了一个免验证入口。
  if (!manual) return json({ error: '会话已失效，请重新登录', code: 'session' }, 401);

  // 同一设备重新登录时，先清掉这台设备遗留的旧令牌
  await env.DB.prepare('DELETE FROM admin_sessions WHERE device_id = ?').bind(device).run();

  let evicted = false;
  if (await activeCount(env) >= LIMIT) {
    // at 由后台请求持续刷新，因此这里挤掉的是最近最少活跃的一台
    const oldest = await env.DB.prepare('SELECT token FROM admin_sessions ORDER BY at ASC LIMIT 1').first();
    if (oldest) {
      await env.DB.prepare('DELETE FROM admin_sessions WHERE token = ?').bind(oldest.token).run();
      evicted = true;
    }
  }

  const fresh = newToken();
  const freshExp = nextExpiry();
  await env.DB.prepare(
    'INSERT INTO admin_sessions (token, device_id, at, expires_at, device_label) VALUES (?, ?, ?, ?, ?)'
  ).bind(fresh, device, now(), freshExp, label).run();
  return json({ ok: true, token: fresh, active: await activeCount(env), limit: LIMIT, evicted, expiresAt: freshExp });
}

export async function onRequestDelete({ request, env }) {
  if (!env.DB) return json({ ok: true });
  const token = String(request.headers.get('x-admin-token') || '').trim();
  if (!token) return json({ ok: true });
  try {
    await env.DB.prepare('DELETE FROM admin_sessions WHERE token = ?').bind(token).run();
  } catch (e) { }
  return json({ ok: true });
}
