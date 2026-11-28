// POST /api/poll  { name, sid, meetingId, optionIds:[optionId...], otherTime, comment }
// 成员在「时间投票」中投票；可选择多个时间段，也可以选「其他」并填写期望时间。
// 「其他」与具体时间段互斥，且不参与票数统计。
// 规则：只有应到人员能投；投票中不能请假（请假接口也会拒绝）；
//       应到人员全部投完立即结算；到达截止时间也自动结算。
// 全员投完/截止时按票数最多的时间作为最终活动时间，票数相同取较早的时间。

import { nowCN, stampCN, expectedIds, pollVoters, closePoll, settleOne, tallyPoll } from './_poll.js';
import { checkMemberSession } from './_member.js';
import { DB_ID, json, findPerson, chiefsOfTerm, termOfDateStr } from './_lib.js';

const MAX_CAS = 30;

function resultBody(m, extra) {
  const p = m.schedulePoll || {};
  return Object.assign({
    ok: true,
    closed: p.status === 'closed',
    status: p.status || '',
    closeReason: p.closeReason || '',
    resultOptionId: p.resultOptionId || '',
    result: p.result || null,
    duration: p.duration || null,
    tally: tallyPoll(p, m.host ? [m.host] : []),
    date: m.date || '',
    start: m.start || '',
    end: m.end || ''
  }, extra || {});
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const meetingId = String(body.meetingId || '').trim();
  const rawIds = Array.isArray(body.optionIds) ? body.optionIds : (body.optionId ? [body.optionId] : []);
  const optionIds = Array.from(new Set(rawIds.map(x => String(x || '').trim()).filter(Boolean)));
  const otherTime = String(body.otherTime || '').trim();
  const comment = String(body.comment || '').trim();
  if (!meetingId) return json({ ok: false, error: '缺少活动' }, 400);
  if (!optionIds.length && !otherTime) return json({ ok: false, error: '缺少活动或投票选项' }, 400);
  if (optionIds.length && otherTime) return json({ ok: false, error: '「其他」不能和具体时间段同时选择' }, 400);
  if (otherTime.length > 80) return json({ ok: false, error: '期望时间太长了，收在 80 字以内' }, 400);
  if (comment.length > 300) return json({ ok: false, error: '留言太长了，收在 300 字以内' }, 400);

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
    if (m.archived) return json({ ok: false, error: '活动已归档，不能投票' }, 400);
    const p = m.schedulePoll;
    if (!p) return json({ ok: false, error: '这个活动没有时间投票' }, 400);

    if (me.id === m.host) return json({ ok: false, error: '主持人不需要参与时间投票' }, 403);

    if (expectedIds(m).indexOf(me.id) < 0 &&
      !((m.dept || '') === 'station' && /台长/.test(me.role || ''))) {
      return json({ ok: false, error: '你不在这次活动的应到名单里，不能投票' }, 403);
    }

    // 全台活动：当前在岗台长也算参与人；只用于计票，不写回活动应到名单。
    const extraVoters = ((m.dept || '') === 'station')
      ? chiefsOfTerm(state.people || [], termOfDateStr(m.date), (state.meta && state.meta.term) || '').map(p => p.id)
      : [];

    // 先结算已经到期的投票；到截止时间就不再接受新票。
    if (settleOne(m, nowCN(), extraVoters)) {
      const nextJson = JSON.stringify(state);
      const upd = await env.DB.prepare(
        'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
      ).bind(nextJson, new Date().toISOString(), DB_ID, row.json).run();
      if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
        return json(resultBody(m, { atDeadline: true }));
      }
      continue;
    }
    if (p.status !== 'open') {
      return json(resultBody(m, { atDeadline: true }));
    }
    if (p.deadline && nowCN() >= p.deadline) {
      return json({ ok: false, error: '投票已截止，时间已确认' }, 400);
    }

    const optIds = (p.options || []).map(o => o.id);
    if (optionIds.some(id => optIds.indexOf(id) < 0)) return json({ ok: false, error: '没有这个投票选项' }, 404);

    const at = stampCN();
    p.votes = p.votes || {};
    p.votes[me.id] = { optionIds: optionIds, optionId: optionIds[0] || '', otherTime: otherTime, comment: comment, at: at };
    m.updatedAt = at;

    // 投完最后一票就立即确认时间。
    if (settleOne(m, nowCN(), extraVoters)) { /* settleOne 会写入 result 与最终时间 */ }

    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, row.json).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json(resultBody(m, { myVote: optionIds[0] || '', myOptionIds: optionIds, myOtherTime: otherTime, comment: comment, at: at }));
    }
    // 条件更新失败：可能别人刚投了一票，重读后合并自己的票。
  }

  return json({ ok: false, error: '投票提交冲突，请重试' }, 409);
}
