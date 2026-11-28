// POST /api/attend-login  { personId, ticket }
// 签到页「进入个人端」专用：用 /api/sign 成功时下发的短时票据换成员端登录令牌。
// 票据由服务端 HMAC 签发、只对某个 personId 有效、10 分钟过期，
// 因此这一步等价于「无感人机验证」——没有走完签到的人拿不到票据。
// 绑定：D1 变量名 DB

import { DB_ID, json, readState, verifyAttendTicket, verifyTurnstile } from './_lib.js';

function newToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function readSession(env, personId) {
  const sql = 'SELECT token FROM member_sessions WHERE person_id = ?';
  try {
    return await env.DB.prepare(sql).bind(personId).first();
  } catch (e) {
    await env.DB.prepare(
      'CREATE TABLE IF NOT EXISTS member_sessions (person_id TEXT PRIMARY KEY, token TEXT NOT NULL, at TEXT NOT NULL)'
    ).run();
    return await env.DB.prepare(sql).bind(personId).first();
  }
}

async function saveSession(env, personId, token) {
  const at = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  await env.DB.prepare(
    'INSERT INTO member_sessions (person_id, token, at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(person_id) DO UPDATE SET token = excluded.token, at = excluded.at'
  ).bind(personId, token, at).run();
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const personId = String((body && body.personId) || '').trim();
  const ticket = String((body && body.ticket) || '').trim();
  if (!personId || !ticket) return json({ ok: false, error: '缺少签到凭证' }, 400);

  const check = await verifyAttendTicket(env, personId, ticket);
  if (!check.ok) return json({ ok: false, error: check.error, code: 'ticket' }, 403);

  // 签到本身不查人机验证，点「进入个人端」这一步才换令牌，所以验证只在这里做一次
  const ts = await verifyTurnstile(request, env, body && body.turnstileToken);
  if (!ts.ok) return json({ ok: false, error: ts.error, code: 'turnstile' }, 403);

  const state = await readState(env);
  if (!state) return json({ ok: false, error: '还没有任何数据' }, 404);
  const me = (state.people || []).filter(p => p.id === personId)[0] || null;
  if (!me) return json({ ok: false, error: '名单里没有这个人' }, 404);
  if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

  // 和正常登录同一套单设备策略：新令牌会顶掉旧设备，前端会拿新令牌重新读取数据
  await readSession(env, personId);
  const token = newToken();
  await saveSession(env, personId, token);
  return json({ ok: true, id: personId, name: me.name, sid: String(me.sid || ''), token, via: 'attend' });
}
