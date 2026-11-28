// POST /api/leave  { name, sid, meetingId, reason }  —— 成员申请活动请假
// POST /api/leave  { name, sid, meetingId, cancel:true } —— 取消请假
// 校验姓名+学号，只能给本人应到、未结束、未归档的活动请假；
// 请假申请截止到活动开始后 5 分钟；取消请假不受此限制。
// 提交后写入 meeting.leaves[personId] = { reason, at }，并把出勤状态记为 leave。
// 绑定：D1 变量名 DB
// 并发安全：用 state 的 json 原文做条件更新，避免和签到/其他请假同时写时互相覆盖。

import { checkMemberSession } from './_member.js';
import { DB_ID, json, findPerson, stamp, chiefsOfTerm, termOfDateStr } from './_lib.js';

const LEAVE_GRACE_MS = 5 * 60 * 1000;
const MAX_CAS = 50;

function bjMinute() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function pollPending(m) {
  const p = m && m.schedulePoll;
  return !!(p && !p.result && !p.resultOptionId && !p.manualAdjustedAt);
}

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
  // 结束早于开始、又没有明确结束日期：跨天活动，结束点在次日
  const endDay = (!m.endDate && st && en && en <= st) ? nextDay(day) : day;
  return bjMinute() > (endDay + ' ' + en);
}

// 活动开始后 5 分钟截止；没有填写开始时间的活动保持原规则（直到结束前）
function leaveClosed(m) {
  if (pollPending(m)) return false;
  const date = String((m && m.date) || '').trim();
  const start = String((m && m.start) || '').trim().slice(0, 5);
  if (!date || !start) return false;
  const t = Date.parse(date + 'T' + start + ':00+08:00');
  return Number.isFinite(t) && Date.now() > t + LEAVE_GRACE_MS;
}

function expectedIds(m) {
  return (m.expected || []).map(x => (typeof x === 'string' ? x : (x && x.id) || '')).filter(Boolean);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const meetingId = String(body.meetingId || '').trim();
  const reason = String(body.reason || '').trim();
  const cancel = body.cancel === true || body.action === 'cancel';
  if (!meetingId) return json({ ok: false, error: '缺少活动' }, 400);
  if (!cancel) {
    if (!reason) return json({ ok: false, error: '请填写请假理由' }, 400);
    if (reason.length > 300) return json({ ok: false, error: '理由太长了，收在 300 字以内' }, 400);
  }

  for (let attempt = 0; attempt < MAX_CAS; attempt++) {
    const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
    if (!row) return json({ ok: false, error: '还没有任何数据' }, 404);

    let state;
    try { state = JSON.parse(row.json); } catch (e) { return json({ ok: false, error: '数据格式异常' }, 500); }

    const me = findPerson(state.people || [], name, sid, (state.meta && state.meta.term) || '');
    if (!me) return json({ ok: false, error: '名单里没有这个名字' }, 404);
    if (me.miss) return json({ ok: false, error: me.miss === 'sid' ? '姓名和学号对不上' : '名单里没有这个名字' }, 400);
    if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

    const auth = await checkMemberSession(env, me, token);
    if (!auth.ok) return json({ ok: false, error: auth.error, kicked: true }, auth.status);

    const m = (state.meetings || []).find(x => x.id === meetingId);
    if (!m) return json({ ok: false, error: '活动不存在或已删除' }, 404);
    if (m.archived) return json({ ok: false, error: cancel ? '活动已归档，不能再取消请假' : '活动已归档，不能再申请请假' }, 400);
    if (meetEnded(m)) return json({ ok: false, error: cancel ? '活动已结束，不能再取消请假' : '活动已结束，不能再申请请假' }, 400);
    // 与签到、投票、成员端口径一致：主持人以及全台当前在岗台长也算本场应到。
    // 这里只做判断，不写回活动名单。
    const expIds = expectedIds(m);
    const addExpected = id => { if (id && expIds.indexOf(id) < 0) expIds.push(id); };
    addExpected(m.host);
    (m.projects || []).forEach(pr => {
      (pr.assigned || []).concat(pr.signups || []).forEach(addExpected);
    });
    if ((m.dept || '') === 'station') {
      chiefsOfTerm(state.people || [], termOfDateStr(m.date), (state.meta && state.meta.term) || '').forEach(p => addExpected(p.id));
    }
    if (expIds.indexOf(me.id) < 0) return json({ ok: false, error: '你不在这次活动的应到名单里' }, 403);
    if (!cancel && m.host === me.id) return json({ ok: false, error: '主持人是这场活动的必到人员，不能请假' }, 403);
    if (!cancel && m.schedulePoll && m.schedulePoll.status === 'open') {
      return json({ ok: false, error: '时间投票进行中，暂不能请假；请先在活动里参与投票' }, 400);
    }
    if (!cancel && leaveClosed(m)) {
      return json({ ok: false, error: '请假已截止（活动开始 5 分钟后不能再申请）' }, 400);
    }

    m.attendance = m.attendance || {};
    const cur = m.attendance[me.id];
    if (cur === 'present' || cur === 'late') {
      return json({ ok: false, error: cancel ? '你已经签到，不能再取消请假' : '你已经签到，不能再申请请假' }, 400);
    }

    let result;
    if (cancel) {
      const hasLeave = cur === 'leave' || !!(m.leaves && m.leaves[me.id]);
      if (!hasLeave) return json({ ok: false, error: '当前没有请假记录' }, 400);
      const at = stamp();
      m.leaves = m.leaves || {};
      m.leaveCancels = m.leaveCancels || {};
      delete m.leaves[me.id];
      m.leaveCancels[me.id] = { at: at, name: me.name };
      delete m.attendance[me.id];
      m.signAt = m.signAt || {};
      m.signStamp = m.signStamp || {};
      delete m.signAt[me.id];
      m.signStamp[me.id] = new Date().toISOString();
      m.updatedAt = at;
      result = { ok: true, canceled: true, at: at };
    } else {
      m.leaves = m.leaves || {};
      m.leaveCancels = m.leaveCancels || {};
      delete m.leaveCancels[me.id];
      const at = stamp();
      m.leaves[me.id] = { reason: reason, at: at, name: me.name };
      m.attendance[me.id] = 'leave';
      m.signAt = m.signAt || {};
      m.signStamp = m.signStamp || {};
      delete m.signAt[me.id];
      m.signStamp[me.id] = new Date().toISOString();
      m.updatedAt = at;
      result = { ok: true, at: at, reason: reason };
    }

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) return json(result);
    // 条件更新失败：别人刚改过 state，重新读一遍再判断
  }

  return json({ ok: false, error: '请假提交冲突，请重试' }, 409);
}
