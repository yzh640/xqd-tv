// POST /api/sign  { code, personId, signer }  或  { code, name, sid }
// 校验：会议存在、人在本场名单里、姓名与学号对得上；快速签到必须带本机凭证。
// 绑定：D1 变量名 DB
// 并发安全：用 state 的 json 原文做条件更新；多人同时扫码时冲突就重读重算，避免互相覆盖签到。

import { DB_ID, json, issueAttendTicket, chiefsOfTerm, termOfDateStr } from './_lib.js';
const MAX_CAS = 50;

function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || !b || a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
// 本机快速签到凭证：由服务端用 ADMIN_KEY（或独立的 SIGN_KEY）签发，
// 只对某个 personId 有效。知道活动号和人员编号不能替别人签到。
async function signerFor(env, personId) {
  const secret = String((env && (env.SIGN_KEY || env.ADMIN_KEY)) || '').trim();
  if (!secret || !personId) return '';
  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('quick-sign:' + personId));
    return b64url(new Uint8Array(sig));
  } catch (e) { return ''; }
}
async function validSigner(env, personId, token) {
  if (!token) return false;
  const expected = await signerFor(env, personId);
  return !!expected && safeEqual(expected, token);
}

// 统一按北京时间记录 HH:MM:SS，和管理端页面里的格式一致
function hms() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 19);
}
function stampCN() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

// 以北京时间为准返回 "YYYY-MM-DD HH:MM"；活动结束即关闭签到，不依赖手机时间
function bjMinute() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}
function pollPending(m) {
  const p = m && m.schedulePoll;
  return !!(p && !p.result && !p.resultOptionId && !p.manualAdjustedAt);
}
// 次日日期（按北京时间）
function nextDay(day) {
  const t = Date.parse(day + 'T00:00:00+08:00');
  if (isNaN(t)) return day;
  return new Date(t + 86400000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
function meetEnded(m) {
  if (!m || !m.end) return false;
  if (pollPending(m)) return false;
  const day = m.endDate || m.date || '';
  if (!day) return false;
  const st = String(m.start || '').slice(0, 5);
  const en = String(m.end || '').slice(0, 5);
  // 结束早于开始、又没有明确结束日期：这场活动是跨天，结束点在次日
  const endDay = (!m.endDate && st && en && en <= st) ? nextDay(day) : day;
  return bjMinute() > (endDay + ' ' + en);
}

// 签到开放时间：活动开始前 30 分钟。以北京时间为准，不依赖手机时间。
function meetTooEarly(m) {
  if (!m || !m.start || !m.date) return false;
  if (pollPending(m)) return false;
  const startTime = String(m.start).length === 5 ? m.start + ':00' : m.start;
  const start = new Date(m.date + 'T' + startTime + '+08:00');
  if (isNaN(start.getTime())) return false;
  return Date.now() < start.getTime() - 30 * 60 * 1000;
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const code = String(body.code || '').trim();
  const personId = String(body.personId || '').trim();
  const signer = String(body.signer || '').trim();
  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  if (!code) return json({ ok: false, error: '参数不全' }, 400);

  for (let attempt = 0; attempt < MAX_CAS; attempt++) {
    const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
    if (!row) return json({ ok: false, error: '还没有任何数据' }, 404);

    let state;
    try { state = JSON.parse(row.json); } catch (e) { return json({ ok: false, error: '数据格式异常' }, 500); }

    const m = (state.meetings || []).find(x => x.code === code);
    if (!m) return json({ ok: false, error: '会议不存在或已删除' }, 404);
    if (m.archived) return json({ ok: false, error: '这场会议已归档，不能再签到' }, 403);
    if (pollPending(m)) return json({ ok: false, error: '时间还没确认，等投票结果出来后再签到' }, 409);
    if (meetTooEarly(m)) return json({ ok: false, error: '签到还没开放，活动开始前 30 分钟才能签到' }, 403);
    if (meetEnded(m)) return json({ ok: false, error: '这场活动已结束，签到已关闭' }, 403);

    const people = state.people || [];

    // 应到名单在数据库里存的是 id 字符串（老数据也可能是 {id}），两种都认
    const expIds = (m.expected || []).map(x => (typeof x === 'string' ? x : (x && x.id) || '')).filter(Boolean);
    const addExpected = id => { if (id && expIds.indexOf(id) < 0) expIds.push(id); };
    addExpected(m.host);
    (m.projects || []).forEach(pr => {
      (pr.assigned || []).concat(pr.signups || []).forEach(addExpected);
    });
    if ((m.dept || 'wenti') === 'station') {
      chiefsOfTerm(people, termOfDateStr(m.date), (state.meta && state.meta.term) || '').forEach(x => addExpected(x.id));
    }

    // 1) 快速签到：带 personId + 本机凭证；凭证由服务端在第一次姓名+学号签到时签发。
    // 2) 普通签到：姓名 + 学号，必须对得上同一个人。
    let p = null;
    if (personId) {
      p = people.find(x => x.id === personId) || null;
      if (!p) return json({ ok: false, error: '名单里没有这个人' }, 400);
      if (!(await validSigner(env, p.id, signer))) {
        return json({ ok: false, error: '这台手机需要重新验证，请填写姓名和学号', needForm: true }, 401);
      }
    } else {
      if (!name) return json({ ok: false, error: '请填姓名' }, 400);
      const same = people.filter(x => x.name === name);
      if (!same.length) return json({ ok: false, error: '名单里没有这个名字，检查一下是否打错' }, 404);
      if (same.length > 1) {
        if (!sid) return json({ ok: false, error: '部门里有同名的人，请填学号区分' }, 400);
        const withSid = same.filter(x => String(x.sid || '') === sid);
        if (!withSid.length) return json({ ok: false, error: '姓名和学号对不上' }, 400);
        // 不同学年可能复制出同名同学号的新旧两条记录：优先选这场活动应到名单里的那条
        p = withSid.find(x => expIds.indexOf(x.id) >= 0) || withSid.find(x => x.active !== false) || withSid[0];
      } else {
        p = same[0];
        if (p.sid && !sid) return json({ ok: false, error: '请填学号' }, 400);
        if (p.sid && sid && String(p.sid) !== sid) return json({ ok: false, error: '姓名和学号对不上，核对一下' }, 400);
      }
    }

    if (expIds.indexOf(p.id) < 0) return json({ ok: false, error: '不在本场应到名单里' }, 403);
    if (p.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

    m.attendance = m.attendance || {};
    m.signAt = m.signAt || {};
    m.signStamp = m.signStamp || {};
    const now = hms();
    const stampIso = new Date().toISOString();
    const cur = m.attendance[p.id];
    const signerOut = await signerFor(env, p.id);
    // 签到成功即签发「直接进个人端」的短时票据：身份刚才已经核对过，
    // 成员端用它换登录令牌时不用再填姓名和学号。
    const ticketOut = await issueAttendTicket(env, p.id);

    if (cur === 'present' || cur === 'late') {
      return json({ ok: true, already: true, id: p.id, name: p.name, at: m.signAt[p.id] || '', signer: signerOut, ticket: ticketOut });
    }

    m.attendance[p.id] = 'present';
    m.signAt[p.id] = now;
    m.signStamp[p.id] = stampIso;
    // 改主意来现场签到，原来的请假申请就不再保留
    if (m.leaves && m.leaves[p.id]) delete m.leaves[p.id];
    m.updatedAt = stampCN();

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json({ ok: true, already: false, id: p.id, name: p.name, at: now, signer: signerOut, ticket: ticketOut });
    }
    // 条件更新失败：别人刚改过 state，重新读一遍再判断
  }

  return json({ ok: false, error: '签到人数较多，请重新扫一次' }, 409);
}
