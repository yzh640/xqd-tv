// GET  /api/backup  —— 管理员一键导出：整份 state（人员 / 活动 / 考勤 / 排班 / 上报 / 日志）
// POST /api/backup  —— 管理员从备份包恢复：mode=replace 整份覆盖 / merge 只补缺
// 鉴权：x-admin-token（会话）或 x-admin-key（口令直连，给脚本用）
// 安全：恢复前先把「当前 state」原样写进 R2（backups/ 前缀），失败即中止；默认只保留最近 20 份。
// 说明：照片本体不在备份包里（按需求暂时不管），恢复也不会改动现有照片。

import { DB_ID, json } from './_lib.js';
import { readColdTerm, coldKeyOf, termLabelOf } from './_cold.js';

const APP_BUILD = '20261126-399';
const KEEP_BACKUPS = 20;

function nowCN() {
  const t = new Date(Date.now() + 8 * 3600 * 1000);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}
function nowCNKey() {
  return nowCN().replace(/[-:]/g, '').replace(' ', '-');
}
function normKey(v) { return String(v || '').replace(/\s+/g, '').toLowerCase(); }

async function authorized(request, env) {
  const token = String(request.headers.get('x-admin-token') || '').trim();
  if (token) {
    try {
      const row = await env.DB.prepare('SELECT token, expires_at FROM admin_sessions WHERE token = ?').bind(token).first();
      if (!row) return false;
      const exp = Date.parse(String(row.expires_at || ''));
      if (Number.isFinite(exp) && Date.now() > exp + 10000) return false;
      try {
        await env.DB.prepare('UPDATE admin_sessions SET at = ? WHERE token = ?').bind(nowCN(), token).run();
      } catch (e) { }
      return true;
    } catch (e) { return false; }
  }
  const key = String(request.headers.get('x-admin-key') || '');
  if (!key) return false;
  return normKey(key) === normKey(env.ADMIN_KEY);
}

async function readStateRow(env) {
  const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
  return row ? String(row.json || '') : null;
}

function summarize(state) {
  const duty = (state && state.duty && state.duty.weeks) || [];
  let shifts = 0;
  duty.forEach(w => { shifts += (w.shifts || []).length; });
  return {
    people: (state.people || []).length,
    activePeople: (state.people || []).filter(p => p.active !== false).length,
    meetings: (state.meetings || []).length,
    dutyWeeks: duty.length,
    shifts,
    reports: (state.reports || []).length,
    swaps: (state.swaps || []).length,
    logs: (state.logs || []).length
  };
}

// 恢复前的自动快照：写 R2，失败就放弃恢复（宁可不动数据）
async function snapshotBefore(env, oldJson) {
  if (!env.PHOTOS || oldJson === null) return '';
  const key = 'backups/pre-restore-' + nowCNKey() + '.json';
  try {
    await env.PHOTOS.put(key, oldJson, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
  } catch (e) {
    return '';
  }
  try {
    const list = await env.PHOTOS.list({ prefix: 'backups/pre-restore-', limit: 200 });
    const objs = (list.objects || []).slice().sort((a, b) =>
      (b.uploaded ? new Date(b.uploaded).getTime() : 0) - (a.uploaded ? new Date(a.uploaded).getTime() : 0));
    for (const o of objs.slice(KEEP_BACKUPS)) {
      try { await env.PHOTOS.delete(o.key); } catch (e2) { }
    }
  } catch (e) { }
  return key;
}

async function writeState(env, nextState) {
  const text = JSON.stringify(nextState);
  if (text.length > 4_000_000) throw new Error('数据过大（超过 4MB），拒绝写入');
  for (let attempt = 0; attempt < 5; attempt++) {
    const oldJson = await readStateRow(env);
    const now = new Date().toISOString();
    let result;
    if (oldJson === null) {
      result = await env.DB.prepare(
        'INSERT INTO state (id, json, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING'
      ).bind(DB_ID, text, now).run();
    } else {
      result = await env.DB.prepare(
        'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
      ).bind(text, now, DB_ID, oldJson).run();
    }
    if (result.success && Number(result.meta && result.meta.changes) > 0) return text.length;
    // 条件更新被并发写打断：重读后重试（这里是整份替换，不合并）
  }
  throw new Error('写入冲突，请重试');
}

function pickState(backup) {
  if (!backup || typeof backup !== 'object') return null;
  const st = backup.state && typeof backup.state === 'object' ? backup.state : (backup.people ? backup : null);
  if (!st || typeof st !== 'object') return null;
  if (!st.meta || typeof st.meta !== 'object') return null;
  if (!Array.isArray(st.people)) st.people = [];
  if (!Array.isArray(st.meetings)) st.meetings = [];
  if (!Array.isArray(st.reports)) st.reports = [];
  if (!Array.isArray(st.swaps)) st.swaps = [];
  if (!Array.isArray(st.logs)) st.logs = [];
  if (!st.duty || typeof st.duty !== 'object') st.duty = { weeks: [] };
  if (!Array.isArray(st.duty.weeks)) st.duty.weeks = [];
  return st;
}

// merge：本地数据为主，只把备份包里本地没有的人 / 活动 / 上报 / 调班 / 日志补进来
function mergeInto(local, incoming) {
  const sig = x => x && x.id;
  const humanKey = p => String(p.sid || '') ? 'sid:' + String(p.sid) : 'id:' + String(p.id || '');

  const pByKey = new Map();
  (local.people || []).forEach(p => { if (p) pByKey.set(humanKey(p), p); });
  let addedPeople = 0;
  (incoming.people || []).forEach(p => {
    if (!p) return;
    const k = humanKey(p);
    if (pByKey.has(k) || (p.id && (local.people || []).some(x => x && x.id === p.id))) return;
    local.people.push(p); pByKey.set(k, p); addedPeople++;
  });

  const meetIds = new Set((local.meetings || []).map(x => x && (x.id || x.code)));
  let addedMeetings = 0;
  (incoming.meetings || []).forEach(m => {
    if (!m) return;
    const k = m.id || m.code;
    if (meetIds.has(k)) return;
    local.meetings.push(m); meetIds.add(k); addedMeetings++;
  });

  ['reports', 'swaps', 'logs'].forEach(key => {
    const have = new Set((local[key] || []).map(sig).filter(Boolean));
    (incoming[key] || []).forEach(x => {
      if (!x) return;
      const id = sig(x);
      if (id && have.has(id)) return;
      local[key].push(x); if (id) have.add(id);
    });
  });

  // 轮值表：同一周（start + dept）保留本地，缺的班次补进来
  const wkKey = w => String(w.start || '') + '|' + String(w.dept || 'wenti');
  const byWeek = new Map(((local.duty && local.duty.weeks) || []).map(w => [wkKey(w), w]));
  let addedShifts = 0;
  ((incoming.duty && incoming.duty.weeks) || []).forEach(w => {
    if (!w) return;
    const cur = byWeek.get(wkKey(w));
    if (!cur) {
      local.duty.weeks.push(w); byWeek.set(wkKey(w), w);
      addedShifts += (w.shifts || []).length;
      return;
    }
    const hasDate = new Set((cur.shifts || []).map(s => s && s.date));
    (w.shifts || []).forEach(s => {
      if (!s || !s.date || hasDate.has(s.date)) return;
      cur.shifts = cur.shifts || [];
      cur.shifts.push(s); hasDate.add(s.date); addedShifts++;
    });
  });

  if (!local.meta.org && incoming.meta && incoming.meta.org) local.meta.org = incoming.meta.org;
  return { addedPeople, addedMeetings, addedShifts };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定 D1（变量名应为 DB）' }, 500);
  if (!(await authorized(request, env))) return json({ ok: false, error: 'unauthorized' }, 401);

  const text = await readStateRow(env);
  if (text === null) return json({ ok: false, error: '线上还没有任何数据，无法导出' }, 404);
  let state;
  try { state = JSON.parse(text); } catch (e) { return json({ ok: false, error: '线上数据不是合法 JSON' }, 500); }

  const pack = {
    ok: true,
    v: 1,
    kind: 'xqd-tv-backup',
    build: APP_BUILD,
    site: 'xqd-tv',
    origin: new URL(request.url).origin,
    exportedAt: nowCN(),
    summary: summarize(state),
    state
  };

  // 归档到 R2 的老学年也一起导出，备份包才是完整的一份。
  // 归档包读不到不会让整个导出失败，但会在 pack.coldErrors 里写明，前端要提示。
  const coldIdx = (state.meta && state.meta.coldTerms) || {};
  const coldKeys = Object.keys(coldIdx);
  if (coldKeys.length) {
    pack.coldTerms = {};
    const errs = [];
    for (const t of coldKeys) {
      const term = await readColdTerm(env, t);
      if (term) pack.coldTerms[t] = term;
      else errs.push(t);
    }
    if (errs.length) pack.coldErrors = errs;
  }

  return json(pack);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定 D1（变量名应为 DB）' }, 500);
  if (!(await authorized(request, env))) return json({ ok: false, error: 'unauthorized' }, 401);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const mode = body && body.mode === 'merge' ? 'merge' : 'replace';
  const incoming = pickState(body && body.backup);
  if (!incoming) return json({ ok: false, error: '备份包里没有可用的 state.meta，拒绝导入' }, 400);
  if (mode === 'replace' && String(body.confirm || '') !== '覆盖') {
    return json({ ok: false, error: '整份覆盖需要确认：confirm 必须填「覆盖」' }, 400);
  }

  const oldJson = await readStateRow(env);
  const backupKey = await snapshotBefore(env, oldJson);
  if (oldJson !== null && !backupKey && env.PHOTOS) {
    return json({ ok: false, error: '恢复前自动备份失败，已中止（现有数据未改动）' }, 500);
  }

  let next;
  let added = null;
  try {
    if (mode === 'replace') {
      next = JSON.parse(JSON.stringify(incoming));
    } else {
      const local = oldJson ? JSON.parse(oldJson) : JSON.parse(JSON.stringify(incoming));
      if (!local.meta) local.meta = {};
      local.people = local.people || [];
      local.meetings = local.meetings || [];
      local.reports = local.reports || [];
      local.swaps = local.swaps || [];
      local.logs = local.logs || [];
      local.duty = local.duty && Array.isArray(local.duty.weeks) ? local.duty : { weeks: [] };
      added = mergeInto(local, incoming);
      next = local;
    }
  } catch (e) {
    return json({ ok: false, error: '备份包结构异常：' + (e.message || '解析失败') }, 400);
  }

  next.meta = next.meta || {};
  next.logs = next.logs || [];

  // 备份包里如果带着已归档的老学年，一起写回 R2，并把索引补进 meta.coldTerms。
  // 这样恢复出来的站点，老学年不会因为「只恢复了主行」而丢掉。
  const coldIn = (body.backup && body.backup.coldTerms && typeof body.backup.coldTerms === 'object') ? body.backup.coldTerms : null;
  const coldRestored = [];
  if (coldIn && env.PHOTOS) {
    for (const term of Object.keys(coldIn)) {
      if (!/^20\d\d$/.test(term)) continue;
      const pack = coldIn[term];
      if (!pack || String(pack.term) !== term) continue;
      const key = coldKeyOf(term);
      const text = JSON.stringify(pack);
      try {
        await env.PHOTOS.put(key, text, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
        next.meta.coldTerms = next.meta.coldTerms || {};
        next.meta.coldTerms[term] = {
          key,
          label: termLabelOf(term),
          people: (pack.people || []).length,
          meetings: (pack.meetings || []).length,
          dutyWeeks: (pack.dutyWeeks || []).length,
          bytes: text.length,
          movedAt: pack.movedAt || nowCN()
        };
        coldRestored.push(term);
      } catch (e) { /* 单个学年写失败不影响主数据恢复，下面会回报 */ }
    }
  }

  next.logs.unshift({
    at: nowCN(),
    device: 'server',
    action: '导入备份（' + (mode === 'replace' ? '整份覆盖' : '只补缺') + '）：'
      + (body.file ? String(body.file).slice(0, 60) + '　' : '')
      + '导出时间 ' + String((body.backup && body.backup.exportedAt) || '未标注')
  });
  if (next.logs.length > 200) next.logs.length = 200;

  let bytes;
  try {
    bytes = await writeState(env, next);
  } catch (e) {
    return json({ ok: false, error: e.message || '写入失败' }, 500);
  }

  return json({
    ok: true,
    mode,
    bytes,
    backupKey,
    coldRestored,
    added,
    summary: summarize(next)
  });
}
