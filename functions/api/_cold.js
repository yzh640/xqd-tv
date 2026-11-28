// 冷学年归档（hot/cold tiering）
// 主行只保留「当前学年 + 上学年 + 所有没结束的活动」；更老的学年整块搬到 R2，主行只留索引。
// 顺序永远是：先写 R2 → 回读校验 → 条数守恒核对 → 再动主行。任何一步失败都整体中止，主行一个字节不动。

export const ARCHIVE_PREFIX = 'state/term-';

export function cnNow() {
  const t = new Date(Date.now() + 8 * 3600 * 1000);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}

export function termOfDateStr(d) {
  const s = String(d || '').slice(0, 10);
  const y = Number(s.slice(0, 4)), mo = Number(s.slice(5, 7));
  if (!y || !mo || Number.isNaN(y) || Number.isNaN(mo)) return '';
  return String(mo >= 8 ? y : y - 1);
}

export function curTermNow() {
  return termOfDateStr(cnNow().slice(0, 10));
}

export function termLabelOf(term) {
  return String(term) + '–' + (Number(term) + 1) + ' 学年';
}

export function coldKeyOf(term) {
  return ARCHIVE_PREFIX + String(term) + '.json';
}

// 活动的结束时刻（毫秒）。返回 null 表示「没有确定时间」。
// 口径与前端 meetPhase 一致：投票结果优先于手填时间；只填开始时间按 1 小时算；
// 结束早于开始算跨天；有 endDate 时按 endDate 算结束点。
export function meetEndTime(m) {
  if (!m) return null;
  const p = m.schedulePoll, r = p && p.result;
  const day = (r && r.date) || m.date || '';
  if (!day) return null;
  const st = String((r && r.start) || m.start || '00:00').slice(0, 5);
  const en = String((r && r.end) || m.end || m.start || '23:59').slice(0, 5);
  const t0 = Date.parse(day + 'T' + st + ':00+08:00');
  if (Number.isNaN(t0)) return null;
  const baseDay = m.date || '';
  const endDay = ((!r || !r.date || r.date === baseDay) && m.endDate) ? m.endDate : day;
  let t1 = Date.parse(endDay + 'T' + en + ':00+08:00');
  if (Number.isNaN(t1)) t1 = t0 + 3600000;
  if (en === st) t1 = t0 + 3600000;
  else if (t1 <= t0) t1 += 86400000;
  return t1;
}

// 活动是否「还没结束」。没结束的一律不搬（哪怕它属于很老的学年），
// 保证「进行中与未来活动任何时候都显示」这条不会被归档破坏。
export function meetActiveOnServer(m) {
  if (!m || m.archived) return false;
  const t1 = meetEndTime(m);
  if (t1 === null) return true; // 没有确定时间的：保守留在主行
  return Date.now() < t1;
}

function meetingTerm(m) {
  if (!m) return '';
  return termOfDateStr(m.date || String(m.createdAt || '').slice(0, 10));
}

function weekTerm(w) {
  if (!w) return '';
  return termOfDateStr(w.start);
}

// 计算「这次该搬哪个学年、搬哪些东西」，不写任何东西。返回 null 表示不用搬。
// 触发条件：存在比「当前学年 - 1」还老的学年，并且主行里确实有它的实体。
export function planArchive(state, todayTerm, keepTerms) {
  const keep = keepTerms || 2;
  const people = Array.isArray(state.people) ? state.people : [];
  const meetings = Array.isArray(state.meetings) ? state.meetings : [];
  const weeks = (state.duty && Array.isArray(state.duty.weeks)) ? state.duty.weeks : [];
  if (!todayTerm) return null;

  const terms = new Set();
  people.forEach(p => { const t = String((p && p.term) || ''); if (/^20\d\d$/.test(t)) terms.add(t); });
  meetings.forEach(m => { const t = meetingTerm(m); if (t) terms.add(t); });
  weeks.forEach(w => { const t = weekTerm(w); if (t) terms.add(t); });

  const cutoff = Number(todayTerm) - (keep - 1); // 当前 2026、保留 2 学年 → 只能搬 ≤ 2024
  const movables = Array.from(terms).map(Number).filter(y => y && y < cutoff).sort((a, b) => a - b);
  if (!movables.length) return null;

  // 从最老的学年开始试：某个学年如果只剩「不能搬的东西」（比如一场时间待定的活动），
  // 就跳过它继续看下一个，避免一直被它卡住、后面的学年永远搬不动。
  for (const y of movables) {
    const plan = planOne(state, String(y), people, meetings, weeks);
    if (plan) return plan;
  }
  return null;
}

function planOne(state, term, people, meetings, weeks) {
  const mvPeople = people.filter(p => String((p && p.term) || '') === term);
  const mvMeetings = meetings.filter(m => meetingTerm(m) === term && !meetActiveOnServer(m));
  const mvWeeks = weeks.filter(w => weekTerm(w) === term);
  if (!mvPeople.length && !mvMeetings.length && !mvWeeks.length) return null;

  const cold = {
    v: 1,
    kind: 'xqd-tv-term',
    term,
    label: termLabelOf(term),
    movedAt: cnNow(),
    counts: { people: mvPeople.length, meetings: mvMeetings.length, dutyWeeks: mvWeeks.length },
    people: mvPeople,
    meetings: mvMeetings,
    dutyWeeks: mvWeeks,
    termDepts: (state.meta && state.meta.termDepts && state.meta.termDepts[term]) || null,
    meta: { term, label: termLabelOf(term) }
  };

  const pid = new Set(mvPeople.map(p => p && p.id));
  const mid = new Set(mvMeetings.map(m => m && m.id));
  const wkey = w => String((w && w.start) || '') + '|' + String((w && w.dept) || 'wenti');
  const wset = new Set(mvWeeks.map(wkey));

  const kept = JSON.parse(JSON.stringify(state));
  kept.people = people.filter(p => !pid.has(p && p.id));
  kept.meetings = meetings.filter(m => !mid.has(m && m.id));
  kept.duty = kept.duty || { weeks: [] };
  kept.duty.weeks = weeks.filter(w => !wset.has(wkey(w)));
  kept.meta = kept.meta || {};
  kept.meta.coldTerms = kept.meta.coldTerms || {};
  const text = JSON.stringify(cold);
  kept.meta.coldTerms[term] = {
    key: coldKeyOf(term),
    label: termLabelOf(term),
    people: cold.counts.people,
    meetings: cold.counts.meetings,
    dutyWeeks: cold.counts.dutyWeeks,
    bytes: text.length,
    movedAt: cold.movedAt
  };
  // 部门信息跟着这一学年走，主行不再留
  if (kept.meta.termDepts && kept.meta.termDepts[term]) {
    const rest = {};
    Object.keys(kept.meta.termDepts).forEach(k => { if (k !== term) rest[k] = kept.meta.termDepts[k]; });
    kept.meta.termDepts = rest;
  }

  return {
    term,
    cold,
    coldText: text,
    state: kept,
    before: { people: people.length, meetings: meetings.length, dutyWeeks: weeks.length }
  };
}

// 把「晚结束 / 后来才确定时间 / 后来新增」的零散实体并进已归档的旧包。
// 按 id（人、活动）和 week 键（值班周）去重，绝不整包覆盖，避免丢掉第一次归档搬走的数据。
export function mergeColdPack(existing, incoming) {
  const e = existing || {};
  const i = incoming || {};
  const byId = (arr) => {
    const m = new Map();
    (arr || []).forEach(x => { if (x && x.id) m.set(x.id, x); });
    return m;
  };
  const people = byId(e.people);
  (i.people || []).forEach(p => { if (p && p.id && !people.has(p.id)) people.set(p.id, p); });
  const meetings = byId(e.meetings);
  (i.meetings || []).forEach(x => { if (x && x.id && !meetings.has(x.id)) meetings.set(x.id, x); });

  const wkKey = w => String((w && w.start) || '') + '|' + String((w && w.dept) || 'wenti');
  const weeks = new Map();
  (e.dutyWeeks || []).forEach(w => { if (w && w.start) weeks.set(wkKey(w), w); });
  (i.dutyWeeks || []).forEach(w => {
    if (!w || !w.start) return;
    const k = wkKey(w);
    if (!weeks.has(k)) { weeks.set(k, w); return; }
    const keep = weeks.get(k);
    keep.shifts = keep.shifts || [];
    const seenShift = new Set(keep.shifts.map(s => s && (s.id || s.date)).filter(Boolean));
    (w.shifts || []).forEach(s => {
      const sk = s && (s.id || s.date);
      if (!sk || seenShift.has(sk)) return;
      keep.shifts.push(s); seenShift.add(sk);
    });
    ['swaps', 'handovers'].forEach(f => {
      keep[f] = keep[f] || [];
      const sig = x => x && (x.id || (String(x.fromId || '') + '|' + String(x.toId || '') + '|' + String(x.at || '')));
      const seen = new Set(keep[f].map(sig).filter(Boolean));
      (w[f] || []).forEach(x => {
        const s2 = sig(x);
        if (s2 && !seen.has(s2)) { keep[f].push(x); seen.add(s2); }
      });
    });
  });

  const termDepts = Object.assign({}, e.termDepts || {}, i.termDepts || {});
  const term = String(e.term || i.term || '');
  return {
    v: 1,
    kind: 'xqd-tv-term',
    term,
    label: termLabelOf(term),
    movedAt: cnNow(),
    counts: { people: people.size, meetings: meetings.size, dutyWeeks: weeks.size },
    people: Array.from(people.values()),
    meetings: Array.from(meetings.values()),
    dutyWeeks: Array.from(weeks.values()),
    termDepts: Object.keys(termDepts).length ? termDepts : (e.termDepts || i.termDepts || null),
    meta: { term, label: termLabelOf(term) }
  };
}

// 执行一次归档。返回 { ok:true, ... } / { error:'...' } / null（不用搬）。
export async function archiveStep(env, DB_ID) {
  if (!env.PHOTOS) return { error: 'R2 未绑定，未归档' };
  const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
  if (!row) return null;
  const oldJson = String(row.json || '');
  let state;
  try { state = JSON.parse(oldJson); } catch (e) { return { error: '主行不是合法 JSON，未归档' }; }

  const plan = planArchive(state, curTermNow(), 2);
  if (!plan) return null;

  const key = coldKeyOf(plan.term);
  // 这个学年如果已经归档过一次，说明主行里剩下的是「当时没结束 / 后来才补确定时间」的实体，
  // 必须并进旧包而不是整包覆盖。旧包读不到就先中止，主行一个字节不动。
  const existingIdx = (state.meta && state.meta.coldTerms && state.meta.coldTerms[plan.term]) || null;
  let cold = plan.cold;
  let coldText = plan.coldText;
  let appended = false;
  if (existingIdx) {
    let existing = null;
    try {
      const obj = await env.PHOTOS.get(key);
      if (obj) {
        const back = await obj.text();
        const parsed = JSON.parse(back);
        if (parsed && String(parsed.term) === plan.term) existing = parsed;
      }
    } catch (e) { existing = null; }
    if (!existing) {
      return { error: '该学年已有归档索引，但 R2 归档包读不到，已中止（主行未改动，未覆盖任何数据）' };
    }
    cold = mergeColdPack(existing, plan.cold);
    coldText = JSON.stringify(cold);
    appended = true;
  }

  try {
    await env.PHOTOS.put(key, coldText, { httpMetadata: { contentType: 'application/json; charset=utf-8' } });
  } catch (e) {
    return { error: 'R2 写入失败，已中止（主行未改动）' };
  }

  // 回读校验：以最终写入的（合并后）包为准，内容能解析、term 对、条数一致、字节一致
  let verified = false;
  try {
    const obj = await env.PHOTOS.get(key);
    if (obj) {
      const back = await obj.text();
      const parsed = JSON.parse(back);
      verified = !!parsed && String(parsed.term) === plan.term &&
        (parsed.people || []).length === (cold.people || []).length &&
        (parsed.meetings || []).length === (cold.meetings || []).length &&
        (parsed.dutyWeeks || []).length === (cold.dutyWeeks || []).length &&
        back.length === coldText.length;
    }
  } catch (e) { verified = false; }
  if (!verified) {
    try { await env.PHOTOS.delete(key); } catch (e) { }
    return { error: 'R2 回读校验没通过，已中止（主行未改动）' };
  }

  // 条数守恒：搬走的 + 留下的，必须等于搬之前的总数
  const before = plan.before.people + plan.before.meetings + plan.before.dutyWeeks;
  const after = plan.state.people.length + plan.state.meetings.length + plan.state.duty.weeks.length +
    plan.cold.counts.people + plan.cold.counts.meetings + plan.cold.counts.dutyWeeks;
  if (after !== before) {
    return { error: '条数不守恒（' + before + ' → ' + after + '），已中止（主行未改动）' };
  }

  // 主行索引也要跟着「最终合并包」走：人数 / 活动 / 周数 / 字节都是合并后的总数，
  // 不能只记这次新搬进来的几条，否则下次读索引会对不上 R2 里的真实内容。
  plan.state.meta = plan.state.meta || {};
  plan.state.meta.coldTerms = plan.state.meta.coldTerms || {};
  plan.state.meta.coldTerms[plan.term] = {
    key,
    label: termLabelOf(plan.term),
    people: (cold.people || []).length,
    meetings: (cold.meetings || []).length,
    dutyWeeks: (cold.dutyWeeks || []).length,
    bytes: coldText.length,
    movedAt: cold.movedAt || cnNow()
  };

  // 搬完在主行留一条日志：后台「操作日志」里能看到搬了哪一年、搬走多少，事后可核对
  plan.state.logs = Array.isArray(plan.state.logs) ? plan.state.logs : [];
  plan.state.logs.unshift({
    at: cnNow(),
    device: 'server',
    action: (appended ? '归档补充 ' : '归档 ') + termLabelOf(plan.term) + '：' +
      plan.cold.counts.meetings + ' 场活动 / ' + plan.cold.counts.dutyWeeks + ' 个值班周 / ' +
      plan.cold.counts.people + ' 人，' + (appended ? '已并入既有归档' : '已搬入 R2')
  });
  if (plan.state.logs.length > 200) plan.state.logs.length = 200;

  const newText = JSON.stringify(plan.state);
  const now = new Date().toISOString();
  const r = await env.DB.prepare('UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?')
    .bind(newText, now, DB_ID, oldJson).run();
  if (!(r.success && Number(r.meta && r.meta.changes) > 0)) {
    return { error: '主行被并发改写，这次没搬（下次保存会再试）', retry: true };
  }
  return {
    ok: true,
    term: plan.term,
    key,
    appended,
    moved: plan.cold.counts,
    coldBytes: coldText.length,
    hotBytes: newText.length,
    keptActiveMeetings: plan.state.meetings.length
  };
}

// 把已经归档的学年包读出来（读不到就返回 null）
export async function readColdTerm(env, term) {
  if (!env.PHOTOS) return null;
  const key = coldKeyOf(term);
  try {
    const obj = await env.PHOTOS.get(key);
    if (!obj) return null;
    const text = await obj.text();
    const pack = JSON.parse(text);
    if (!pack || String(pack.term) !== String(term)) return null;
    return pack;
  } catch (e) { return null; }
}

// 一次保存最多连搬几个学年（防止历史上堆了好几个老学年时，一次请求里反复写 R2）。
// 单个学年内部照样是「先写 R2 → 校验 → 守恒核对 → 再改主行」，任何一步失败立即停。
export async function archiveOnce(env, DB_ID) {
  const results = [];
  for (let i = 0; i < 3; i++) {
    const step = await archiveStep(env, DB_ID);
    if (!step) break;              // 没有可搬的
    results.push(step);
    if (!step.ok) break;           // 出错就停，剩下的下次保存再说
  }
  if (!results.length) return null;
  if (results.length === 1) return results[0];
  const okAll = results.every(r => r.ok);
  return {
    ok: okAll,
    terms: results.filter(r => r.ok).map(r => r.term),
    steps: results,
    error: okAll ? undefined : (results.filter(r => !r.ok)[0] || {}).error
  };
}

