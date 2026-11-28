// POST /api/import —— 从「文体部工作台」把整份台账拉过来（管理员一次导入 / 以后可重复同步）
// body: { source: 'https://xqd-tv-culture-and-sports.pages.dev', adminKey: '旧站口令', mode: 'merge' | 'replace' }
// 鉴权：请求头 x-admin-key 必须等于本站 ADMIN_KEY；旧站口令只在服务端用，不下发到浏览器

import { DB_ID, json } from './_lib.js';
function normKey(v) { return String(v || '').replace(/\s+/g, '').toLowerCase(); }

async function readLocal(env) {
  const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
  if (!row) return null;
  try { return JSON.parse(row.json); } catch (e) { return null; }
}

async function writeLocal(env, state) {
  const text = JSON.stringify(state);
  await env.DB.prepare(
    'INSERT INTO state (id, json, updated_at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at'
  ).bind(DB_ID, text, new Date().toISOString()).run();
  return text.length;
}

// 旧站没有部门字段：全部按「文体部」补上
function normalizeDept(state, dept) {
  (state.people || []).forEach(p => { if (!p.dept) p.dept = dept; });
  (state.meetings || []).forEach(m => { if (!m.dept) m.dept = dept; });
  (state.reports || []).forEach(r => { if (!r.dept) r.dept = dept; });
  (state.swaps || []).forEach(s => { if (!s.dept) s.dept = dept; });
  return state;
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_KEY) return json({ ok: false, error: '服务端未配置 ADMIN_KEY' }, 500);
  if (!env.DB) return json({ ok: false, error: '服务端未绑定 DB' }, 500);
  if (normKey(request.headers.get('x-admin-key')) !== normKey(env.ADMIN_KEY)) return json({ ok: false, error: '口令不对' }, 401);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }
  const source = String((body && body.source) || '').trim().replace(/\/+$/, '');
  const oldKey = String((body && body.adminKey) || '').trim();
  const mode = (body && body.mode) === 'replace' ? 'replace' : 'merge';
  if (!/^https:\/\/[^\s]+$/.test(source)) return json({ ok: false, error: '旧站地址要以 https:// 开头' }, 400);
  if (!oldKey) return json({ ok: false, error: '要填旧站的管理员口令' }, 400);

  let payload;
  try {
    const r = await fetch(source + '/api/state', { headers: { 'x-admin-key': oldKey } });
    if (r.status === 401) return json({ ok: false, error: '旧站口令不对' }, 400);
    if (!r.ok) return json({ ok: false, error: '旧站返回 HTTP ' + r.status }, 502);
    payload = await r.json();
  } catch (e) {
    return json({ ok: false, error: '连不上旧站：' + (e.message || '网络不通') }, 502);
  }
  const remote = payload && payload.state;
  if (!remote || !remote.meta) return json({ ok: false, error: '旧站里没有台账数据' }, 404);
  normalizeDept(remote, 'wenti');

  if (mode === 'replace') {
    const bytes = await writeLocal(env, remote);
    return json({ ok: true, mode, people: (remote.people || []).length, meetings: (remote.meetings || []).length, bytes });
  }

  // merge：本站有的部门活动与人员保留，旧站带过来的补进来（同人去重按 id、其次学号）
  const local = (await readLocal(env)) || { meta: {}, people: [], meetings: [], posts: [], duty: { weeks: [] }, reports: [], swaps: [], logs: [] };
  local.people = local.people || [];
  local.meetings = local.meetings || [];
  local.reports = local.reports || [];
  local.swaps = local.swaps || [];
  local.logs = local.logs || [];
  local.meta = local.meta || {};
  if (!local.posts || !local.posts.length) local.posts = remote.posts || [];

  let addedPeople = 0, addedMeetings = 0;
  (remote.people || []).forEach(p => {
    const hit = local.people.find(x => x.id === p.id || (x.sid && p.sid && String(x.sid) === String(p.sid)));
    if (hit) { if (!hit.dept) hit.dept = p.dept; return; }
    local.people.push(p); addedPeople++;
  });
  (remote.meetings || []).forEach(m => {
    if (local.meetings.some(x => x.id === m.id || (x.code && m.code && x.code === m.code))) return;
    local.meetings.push(m); addedMeetings++;
  });
  (remote.reports || []).forEach(r => { if (!local.reports.some(x => x.id === r.id)) local.reports.push(r); });
  (remote.swaps || []).forEach(s => { if (!local.swaps.some(x => x.id === s.id)) local.swaps.push(s); });

  if (!local.meta.org) local.meta.org = remote.meta.org || '电视台 / 文体部';
  if (!local.meta.seedId) local.meta.seedId = remote.meta.seedId || 'roster-20261106b';
  if (!local.duty || !(local.duty.weeks || []).length) local.duty = remote.duty || { weeks: [] };
  local.meta.updatedAt = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

  const bytes = await writeLocal(env, local);
  return json({
    ok: true, mode, addedPeople, addedMeetings,
    people: local.people.length, meetings: local.meetings.length, bytes
  });
}
