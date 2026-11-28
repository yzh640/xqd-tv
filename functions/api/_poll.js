// 会议时间投票的共用逻辑：结算、计票、最终时间
// 一个活动的 schedulePoll 结构：
// { options:[{id,date,start,end}], deadline:'YYYY-MM-DDTHH:MM',
//   status:'open'|'closed', votes:{personId:{optionIds:[optionId...],otherTime,comment,at}},
//   resultOptionId, closedAt, closeReason:'all'|'deadline' }
// 兼容旧数据：votes[personId].optionId 视为只选了一个时间段。
// 「其他」是互斥项：选了它就不选具体时间段，只记下期望时间，不参与票数统计。
// 若「其他」人数超过票数最高的具体时间段，投票照常结束，但不自动定时间，等管理员确认。

import { DB_ID, chiefsOfTerm, termOfDateStr } from './_lib.js';
export function otherVoteCount(p, excludeIds) {
  const ex = excludeIds || [];
  return Object.keys((p && p.votes) || {}).filter(id => {
    if (ex.indexOf(id) >= 0) return false;
    const v = (p.votes || {})[id];
    return !!(v && String(v.otherTime || '').trim());
  }).length;
}

export function voteOptionIds(v) {
  if (!v) return [];
  const raw = Array.isArray(v.optionIds) ? v.optionIds : (v.optionId ? [v.optionId] : []);
  const seen = {};
  return raw.map(x => String(x || '')).filter(id => {
    if (!id || seen[id]) return false;
    seen[id] = 1;
    return true;
  });
}

export function nowCN() {
  // 与 datetime-local / poll.deadline 的 YYYY-MM-DDTHH:MM 格式一致
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16);
}

export function stampCN() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

export function expectedIds(m) {
  const ids = (m.expected || []).map(x => (typeof x === 'string' ? x : (x && x.id) || '')).filter(Boolean);
  if (m.host && ids.indexOf(m.host) < 0) ids.push(m.host);
  return ids;
}

export function pollVoters(m, extraIds) {
  // 主持人不需要参与时间投票；已经请假的人也不参与，也不阻塞「全员投完」。
  const attendance = m.attendance || {};
  const ids = expectedIds(m);
  // 全台活动的台长由调用方按当前名单补进来，只用于计票，不写回活动。
  (extraIds || []).forEach(id => { if (id && ids.indexOf(id) < 0) ids.push(id); });
  return ids.filter(id => id !== m.host && attendance[id] !== 'leave');
}

export function optionKey(o) {
  return String((o && o.date) || '') + ' ' + String((o && o.start) || '') + ' ' + String((o && o.end) || '');
}

export function tallyPoll(p, excludeIds) {
  const ex = excludeIds || [];
  const tally = {};
  (p.options || []).forEach(o => { tally[o.id] = 0; });
  Object.keys(p.votes || {}).forEach(id => {
    if (ex.indexOf(id) >= 0) return;
    voteOptionIds(p.votes[id]).forEach(optionId => {
      if (tally[optionId] !== undefined) tally[optionId] += 1;
    });
  });
  return tally;
}

// 票数最多；票数相同时取时间最早的一项，保证结果确定。
// 没有任何具体时间段拿到票时返回 null：不自动拿 0 票选项当结果。
export function winningOption(p, excludeIds) {
  const tally = tallyPoll(p, excludeIds);
  let best = null, bestVotes = 0;
  (p.options || []).slice().sort((a, b) => optionKey(a) < optionKey(b) ? -1 : optionKey(a) > optionKey(b) ? 1 : 0)
    .forEach(o => {
      const n = tally[o.id] || 0;
      if (n > bestVotes) { best = o; bestVotes = n; }
    });
  return best;
}

export function closePoll(m, reason, at, extraIds) {
  const p = m && m.schedulePoll;
  if (!p || p.status === 'closed') return false;
  // 与成员端、管理端展示口径一致：主持人、已请假的人、以及不在应到名单里的历史票都不参与计票。
  const eligible = pollVoters(m, extraIds);
  const ex = Object.keys(p.votes || {}).filter(id => eligible.indexOf(id) < 0);
  const win = winningOption(p, ex);
  const tally = tallyPoll(p, ex);
  let maxConcrete = 0;
  (p.options || []).forEach(o => { maxConcrete = Math.max(maxConcrete, tally[o.id] || 0); });
  const otherCount = otherVoteCount(p, ex);
  p.status = 'closed';
  p.closedAt = at || stampCN();
  p.closeReason = reason === 'all' ? 'all' : 'deadline';
  // 「其他」是自由文本，且可能多人写不同时间，无法自动折算成一个时间。
  // 其他人数多于最高具体时间段，或没有任何具体时间段得票时，不自动写结果。
  if (!win || otherCount > maxConcrete) {
    p.resultOptionId = '';
    p.result = null;
    m.timeMode = 'poll';
    return true;
  }
  p.resultOptionId = win.id;
  p.result = { id: win.id, date: win.date || '', start: win.start || '', end: win.end || '' };
  // 活动最终时间以投票结果为准
  m.date = win.date || m.date;
  m.start = win.start || m.start;
  m.end = win.end || m.end;
  m.timeMode = 'poll';
  return true;
}

// 对一场活动判断是否该结算；返回是否有改动。
export function settleOne(m, now, extraIds) {
  const p = m && m.schedulePoll;
  if (!p || p.status !== 'open') return false;
  const voters = pollVoters(m, extraIds);
  const optionIds = {};
  (p.options || []).forEach(o => { optionIds[o.id] = 1; });
  const allVoted = voters.length > 0 && voters.every(id => {
    const v = p.votes && p.votes[id];
    return voteOptionIds(v).some(optionId => optionIds[optionId]) || !!(v && String(v.otherTime || '').trim());
  });
  const deadlinePassed = !!(p.deadline && String(now || nowCN()) >= String(p.deadline));
  if (!allVoted && !deadlinePassed) return false;
  return closePoll(m, allVoted ? 'all' : 'deadline', stampCN(), extraIds);
}

export function settlePolls(state, now) {
  let changed = false;
  (state.meetings || []).forEach(m => {
    const chiefIds = (m.dept || 'wenti') === 'station'
      ? chiefsOfTerm(state.people || [], termOfDateStr(m.date), (state.meta && state.meta.term) || '').map(p => p.id)
      : [];
    if (settleOne(m, now, chiefIds)) changed = true;
  });
  return changed;
}

// 读取 state 并把到期的投票结算掉；条件写入，失败就重读重试。
export async function readSettledState(env) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
    if (!row) return null;
    let state;
    try { state = JSON.parse(row.json); } catch (e) { return null; }
    if (!settlePolls(state, nowCN())) return state;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, row.json).run();
    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) return state;
  }
  // 并发争抢时最多再读一次，避免把没结算的数据返回给页面
  const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
  try { return row ? JSON.parse(row.json) : null; } catch (e) { return null; }
}
