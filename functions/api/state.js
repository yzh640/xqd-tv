// GET  /api/state  —— 管理员拉取整份数据
// PUT  /api/state  —— 管理员提交整份数据
// 鉴权：请求头 x-admin-token 必须是 /api/admin 签发的有效会话
// 绑定：D1 变量名 DB，表 state(id, json, updated_at)、admin_sessions(token, device_id, at, expires_at)
// 会话到期后保留 10 秒宽限，让前端弹「继续工作」；超过宽限一律 401。
// 写回：整份 state 用「json 原文 + 条件更新」提交，冲突就重读重合并；服务端是唯一合并方。

import { readSettledState } from './_poll.js';
import { DB_ID, json } from './_lib.js';
import { archiveOnce } from './_cold.js';

const APP_BUILD = '20261126-414';
const MAX_CAS = 6;

function unauthorized() {
  return json({ error: 'unauthorized' }, 401);
}

async function validToken(request, env) {
  const token = String(request.headers.get('x-admin-token') || '').trim();
  if (!token) return false;
  try {
    const row = await env.DB.prepare('SELECT token, expires_at FROM admin_sessions WHERE token = ?').bind(token).first();
    if (!row) return false;
    if (row.expires_at) {
      const exp = Date.parse(String(row.expires_at));
      if (!Number.isFinite(exp) || Date.now() > exp + 10000) return false;
    }
    // at 同时作为「最后活跃时间」：后台每次拉取/提交都会刷新，
    // 这样管理员满 8 台时，挤掉的是最近最少活跃的会话。
    try {
      await env.DB.prepare('UPDATE admin_sessions SET at = ? WHERE token = ?')
        .bind(new Date().toISOString().slice(0, 19).replace('T', ' '), token).run();
    } catch (e) { }
    return true;
  } catch (e) {
    return false;
  }
}

function checkEnv(env) {
  if (!env.ADMIN_KEY) return json({ error: '服务端未配置 ADMIN_KEY，先在 Cloudflare 里设置口令' }, 500);
  if (!env.DB) return json({ error: '服务端未绑定 D1 数据库（变量名应为 DB）' }, 500);
  return null;
}

// 后台拿到的可能是旧快照。这里把「旧数据里已有、成员刚写入」的内容补回来，
// 后台自己的修改仍然以传入的 state 为准。
function mergeOldIntoNew(state, oldState) {
  // 兜底：前端异常或旧版本提交了缺字段的 state 时，不能把整块数据写成 undefined。
  // 只有字段确实缺失才补旧值；空数组、单条删除仍按用户操作保留。
  if (!Array.isArray(state.people)) state.people = Array.isArray(oldState.people) ? oldState.people : [];
  if (!Array.isArray(state.meetings)) state.meetings = Array.isArray(oldState.meetings) ? oldState.meetings : [];
  if (!Array.isArray(state.swaps)) state.swaps = Array.isArray(oldState.swaps) ? oldState.swaps : [];
  if (!Array.isArray(state.reports)) state.reports = Array.isArray(oldState.reports) ? oldState.reports : [];
  if (!state.duty || typeof state.duty !== 'object') state.duty = oldState.duty || { weeks: [] };
  if (!state.meta || typeof state.meta !== 'object') state.meta = oldState.meta || {};
  if (!state.peoplePage && oldState.peoplePage) state.peoplePage = oldState.peoplePage;

  // 「增量提交」：客户端只发改动过的实体，缺的那些一律按「没动」处理、从旧数据补回。
  // 全量提交（老版本客户端）没有这个标记，行为完全不变。标记本身不写进库。
  const isDelta = !!state.__delta;
  delete state.__delta;

  // 人员资料合并：后台的旧快照不能把另一台设备刚改过的姓名、部门、角色、
  // 在岗状态顶回去。删除时间戳同时挡住旧快照把已删除的人重新写回来。
  const oldMeta = oldState.meta || {};
  const deletedPeople = {};
  [oldMeta.deletedPeople || {}, (state.meta && state.meta.deletedPeople) || {}].forEach(src => {
    Object.keys(src).forEach(id => {
      if (String(src[id] || '') > String(deletedPeople[id] || '')) deletedPeople[id] = src[id];
    });
  });
  if (state.meta) state.meta.deletedPeople = deletedPeople;
  if (state.people.length) {
    state.people = state.people.filter(p => {
      if (!p || !p.id) return true;
      const delAt = String(deletedPeople[p.id] || '');
      if (!delAt) return true;
      const changedAt = String(p.updatedAt || '');
      return changedAt && changedAt > delAt;
    });
  }
  // 活动删除标记（同人员删除标记）：旧快照不能把刚删掉的活动带回来
  const deletedMeetings = {};
  [oldMeta.deletedMeetings || {}, (state.meta && state.meta.deletedMeetings) || {}].forEach(src => {
    Object.keys(src).forEach(id => {
      if (String(src[id] || '') > String(deletedMeetings[id] || '')) deletedMeetings[id] = src[id];
    });
  });
  if (state.meta) state.meta.deletedMeetings = deletedMeetings;

  // 默认学年（meta.term）只往前走：8 月一到各端自己会推到新学年，
  // 另一台设备的旧快照不能把它顶回旧值。各设备看哪个学年存在本机，不影响这里。
  const termNew = String((state.meta && state.meta.term) || '');
  const termOld = String(oldMeta.term || '');
  if (/^20\d\d$/.test(termOld) && (!/^20\d\d$/.test(termNew) || termOld > termNew)) {
    if (state.meta) state.meta.term = termOld;
  }
  // 切换记录取并集，留最近 30 条（老数据里有就保留，没有也不影响）
  const termLog = [];
  const termSeen = {};
  [oldMeta.termLog || [], (state.meta && state.meta.termLog) || []].forEach(list => {
    (list || []).forEach(e => {
      if (!e || !e.at) return;
      const k = String(e.at) + '|' + String(e.from || '') + '|' + String(e.to || '');
      if (termSeen[k]) return;
      termSeen[k] = 1;
      termLog.push(e);
    });
  });
  termLog.sort((a, b) => (String(a.at) < String(b.at) ? 1 : -1));
  if (termLog.length > 30) termLog.length = 30;
  if (state.meta) state.meta.termLog = termLog;
  // 部门信息是按学年各存一份的：按学年 / 部门逐项合并，用各自 updatedAt 比谁更新。
  // 每台设备的快照都带着全量 termDepts，不能整块「后提交的赢」，否则 A 改 2026、
  // B（旧快照）改 2027 时，B 会把 A 的 2026 改动用旧值盖掉。
  const tdNew = (state.meta && state.meta.termDepts) || {};
  const tdOld = oldMeta.termDepts || {};
  const tdMerge = {};
  const tdYears = Array.from(new Set(
    Object.keys(tdOld).concat(Object.keys(tdNew))
  )).filter(y => /^20\d\d$/.test(y));
  tdYears.forEach(y => {
    const dOld = tdOld[y] || {};
    const dNew = tdNew[y] || {};
    const dset = tdMerge[y] = {};
    Array.from(new Set(Object.keys(dOld).concat(Object.keys(dNew)))).forEach(d => {
      const a = dNew[d];
      const b = dOld[d];
      if (!a) { if (b) dset[d] = b; return; }
      if (!b) { dset[d] = a; return; }
      const atA = String(a.updatedAt || '');
      const atB = String(b.updatedAt || '');
      if (atA && atB) { dset[d] = atA >= atB ? a : b; }
      else if (atB && !atA) { dset[d] = b; }   // 服务器那版已带时间戳，旧快照没带，保服务器的
      else if (atA && !atB) { dset[d] = a; }   // 本次提交带时间戳，比旧无戳的更新
      else { dset[d] = a; }                    // 两边都没时间戳，沿用「本次提交优先」
    });
  });
  if (state.meta && Object.keys(tdMerge).length) state.meta.termDepts = tdMerge;
  // 归档学年索引按学年合并：旧设备快照没带或带的是旧版 coldTerms，不能把服务器刚写进去的
  // 归档索引抹掉，否则下一次归档会以为 R2 里没有旧包而整包覆盖，丢掉历史学年。
  const coldOld = oldMeta.coldTerms || {};
  const coldNew = (state.meta && state.meta.coldTerms) || {};
  const coldMerge = {};
  [coldOld, coldNew].forEach(src => {
    Object.keys(src || {}).forEach(t => {
      if (!/^20\d\d$/.test(t)) return;
      const e = src[t];
      if (!e || typeof e !== 'object') return;
      const cur = coldMerge[t];
      if (!cur) { coldMerge[t] = e; return; }
      const atE = String(e.movedAt || ''), atC = String(cur.movedAt || '');
      const cntE = Number(e.people || 0) + Number(e.meetings || 0) + Number(e.dutyWeeks || 0);
      const cntC = Number(cur.people || 0) + Number(cur.meetings || 0) + Number(cur.dutyWeeks || 0);
      if (atE > atC || (atE === atC && cntE >= cntC)) coldMerge[t] = e;
    });
  });
  if (state.meta) state.meta.coldTerms = coldMerge;
  const oldPeople = {};
  (oldState.people || []).forEach(p => { if (p && p.id) oldPeople[p.id] = p; });
  (state.people || []).forEach(p => {
    const op = oldPeople[p.id];
    if (!op) return;
    const oldAt = String(op.updatedAt || '');
    const newAt = String(p.updatedAt || '');
    if (oldAt && (!newAt || oldAt > newAt)) {
      Object.keys(op).forEach(k => { p[k] = op[k]; });
    }
  });

  // 名单追加：另一台设备刚加的人，旧快照里没有，补回来；有删除标记的不补。
  // 不补的话，A 刚加的人会被 B（还没刷新）的下一次保存整块抹掉。
  const newPeopleIds = new Set((state.people || []).map(p => p && p.id).filter(Boolean));
  (oldState.people || []).forEach(op => {
    if (!op || !op.id || newPeopleIds.has(op.id)) return;
    const delAt = String(deletedPeople[op.id] || '');
    if (delAt && String(op.updatedAt || '') <= delAt) return;
    state.people.push(op);
    newPeopleIds.add(op.id);
  });

  // 人员历史快照（姓名 / 部门随时间）：两边按日期合并；同一天冲突时以合并后的
  // 人员当前部门 / 姓名对应的那条为准，带 at 时间戳的取较新，避免旧快照把当天刚改的部门顶回去。
  const peopleLogRaw = {};
  [oldMeta.peopleLog || {}, (state.meta && state.meta.peopleLog) || {}].forEach(src => {
    Object.keys(src || {}).forEach(id => {
      const days = peopleLogRaw[id] = peopleLogRaw[id] || {};
      (src[id] || []).forEach(e => {
        if (!e || !e.d) return;
        const list = days[e.d] = days[e.d] || [];
        const sig = JSON.stringify([e.name || '', e.dept || '', e.at || '']);
        if (!list.some(x => JSON.stringify([x.name || '', x.dept || '', x.at || '']) === sig)) list.push(e);
      });
    });
  });
  const finalPeople = {};
  state.people.forEach(p => { if (p && p.id) finalPeople[p.id] = p; });
  function latestOf(list) {
    const timed = list.filter(e => e.at).sort((a, b) => (String(a.at) < String(b.at) ? 1 : -1));
    return timed.length ? timed[0] : list[list.length - 1];
  }
  const peopleLog = {};
  Object.keys(peopleLogRaw).forEach(id => {
    const days = peopleLogRaw[id];
    peopleLog[id] = Object.keys(days).sort().map(d => {
      const list = days[d];
      if (list.length === 1) return list[0];
      const fp = finalPeople[id];
      if (fp) {
        const curDept = /台长/.test(fp.role || '') ? 'station' : (fp.dept || 'wenti');
        const exact = list.filter(e => e.dept === curDept && e.name === fp.name);
        if (exact.length) return latestOf(exact);
        const sameDept = list.filter(e => e.dept === curDept);
        if (sameDept.length) return latestOf(sameDept);
      }
      return latestOf(list);
    });
  });
  if (state.meta) state.meta.peopleLog = peopleLog;

  // 报名合并：signups 取「旧 ∪ 新」再去掉 removedSignups 里的人
  const oldMeets = {};
  (oldState.meetings || []).forEach(m => { oldMeets[m.id] = m; });
  // 活动基本字段合并：两台设备同时改同一活动时，旧快照不能把服务器上更新的
  // 标题/日期/地点/部门/归档等基本内容顶回去。以 updatedAt 较新的那版为基准；
  // 签到、请假、投票、报名等成员写的内容仍在后面的步骤里逐项合并。
  const oldNewerMeets = {};
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om) return;
    const oldAt = String(om.updatedAt || '');
    const newAt = String(m.updatedAt || '');
    if (oldAt && (!newAt || oldAt > newAt)) {
      ['title', 'type', 'date', 'start', 'end', 'endDate', 'place', 'host', 'recorder',
       'dept', 'timeMode', 'archived', 'archivedAt', 'unarchivedAt', 'code', 'agenda', 'decisions'].forEach(k => {
        m[k] = om[k];
      });
      // 应到名单、项目结构（名称/人数/时间/指派人）属于后台改的内容，旧快照不能把它们顶回旧版；
      // 报名和 removedSignups 仍在下面的项目合并里取并集，不会丢成员的操作。
      if (Array.isArray(om.expected)) m.expected = om.expected.slice();
      else if (om.expected) m.expected = om.expected;
      oldNewerMeets[m.id] = 1;
      m.updatedAt = oldAt;
    }
  });
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om) return;
    if (oldNewerMeets[m.id]) {
      // 服务器那版（旧快照）更新：项目和指派以它为准，仅把两边的报名名单取并集。
      const newProjs = {};
      (m.projects || []).forEach(p => { if (p && p.id) newProjs[p.id] = p; });
      m.projects = (om.projects || []).map(op => {
        const cp = JSON.parse(JSON.stringify(op));
        const np = newProjs[op.id];
        const removed = Array.from(new Set([].concat(op.removedSignups || [], (np && np.removedSignups) || [])));
        const keep = [];
        [].concat(op.signups || [], (np && np.signups) || []).forEach(id => {
          if (!id) return;
          if (keep.indexOf(id) < 0 && removed.indexOf(id) < 0) keep.push(id);
        });
        cp.signups = keep;
        cp.removedSignups = removed;
        return cp;
      });
      return;
    }
    const oldProjs = {};
    (om.projects || []).forEach(p => { oldProjs[p.id] = p; });
    (m.projects || []).forEach(p => {
      const op = oldProjs[p.id];
      if (!op) return;
      const removed = Array.from(new Set([].concat(op.removedSignups || [], p.removedSignups || [])));
      const incoming = p.signups || [];
      const keep = [];
      [].concat(op.signups || [], incoming).forEach(id => {
        if (keep.indexOf(id) < 0 && removed.indexOf(id) < 0) keep.push(id);
      });
      p.signups = keep;
      // 删除标记以服务端为准：后台的旧快照不能把已取消的人复活
      p.removedSignups = removed;
    });
    // 已有活动没有「删除整个项目」的入口，旧数据里独有、这次快照没有的项目
    // 只能是另一台设备刚加的，补回来（否则一台旧页面保存就会把新项目丢掉）。
    const haveProj = new Set((m.projects || []).map(p => p && p.id).filter(Boolean));
    (om.projects || []).forEach(op => {
      if (!op || !op.id || haveProj.has(op.id)) return;
      m.projects = m.projects || [];
      m.projects.push(JSON.parse(JSON.stringify(op)));
      haveProj.add(op.id);
    });
  });

  // 项目参与人必须能签到、请假：后台旧快照漏掉成员报名时补写进应到名单。
  // 只补当前快照里仍在项目里的参与人，不重新加入已经删除的项目或已取消报名的人。
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om) return;
    const ids = (m.expected || []).map(x => (typeof x === 'string' ? x : (x && x.id) || '')).filter(Boolean);
    const add = id => { if (id && ids.indexOf(id) < 0) ids.push(id); };
    (m.projects || []).forEach(p => {
      (p.assigned || []).concat(p.signups || []).forEach(add);
    });
    m.expected = ids;
  });

  // 请假申请合并：后台旧快照不能覆盖成员刚提交的请假理由；若后台快照比申请旧，补回请假出勤
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om) return;
    const oldLeaves = om.leaves || {};
    const newLeaves = m.leaves || {};
    const oldCancels = om.leaveCancels || {};
    const newCancels = m.leaveCancels || {};
    const mergedCancels = {};
    Object.keys(oldCancels).forEach(id => { mergedCancels[id] = oldCancels[id]; });
    Object.keys(newCancels).forEach(id => {
      const a = mergedCancels[id], b = newCancels[id];
      if (!a || String((b && b.at) || '') >= String((a && a.at) || '')) mergedCancels[id] = b;
    });
    m.leaveCancels = mergedCancels;
    const merged = {};
    Object.keys(oldLeaves).forEach(id => {
      const lv = oldLeaves[id], c = mergedCancels[id];
      // 已取消、且取消时间不早于这次请假的旧快照，不再复活
      if (c && String((lv && lv.at) || '') <= String((c && c.at) || '')) return;
      merged[id] = lv;
    });
    Object.keys(newLeaves).forEach(id => {
      const a = merged[id], b = newLeaves[id], c = mergedCancels[id];
      if (c && String((b && b.at) || '') <= String((c && c.at) || '')) return;
      if (!a || String((b && b.at) || '') >= String((a && a.at) || '')) merged[id] = b;
    });
    m.leaves = merged;
    m.attendance = m.attendance || {};
    Object.keys(oldLeaves).forEach(id => {
      const lv = oldLeaves[id], c = mergedCancels[id];
      if (c && String((lv && lv.at) || '') <= String((c && c.at) || '')) return;
      if (!m.attendance[id] && String((lv && lv.at) || '') > String(m.updatedAt || '')) {
        m.attendance[id] = 'leave';
      }
    });
  });

  // 签到合并：后台可能是成员签到前打开的旧快照。按人比较 signStamp，
  // 谁的最后一次变更更新，就用谁的考勤和签到时间。管理员手动改考勤也会写 signStamp，
  // 因此旧快照不会把成员刚签的到覆盖掉，管理员自己的修改也不会被旧数据顶回去。
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om) return;
    const oldStamp = om.signStamp || {};
    const newStamp = m.signStamp || {};
    const keys = new Set([].concat(Object.keys(oldStamp), Object.keys(newStamp)));
    m.attendance = m.attendance || {};
    m.signAt = m.signAt || {};
    m.signStamp = m.signStamp || {};
    keys.forEach(id => {
      const a = String(oldStamp[id] || '');
      const b = String(newStamp[id] || '');
      if (!a && !b) return;
      if (a >= b) {
        // 服务端（或成员端）最后一次变更更新：保留旧考勤
        if (om.attendance && om.attendance[id]) m.attendance[id] = om.attendance[id];
        else delete m.attendance[id];
        if (om.signAt && om.signAt[id]) m.signAt[id] = om.signAt[id];
        else delete m.signAt[id];
        if (a) m.signStamp[id] = a;
        else delete m.signStamp[id];
      } else {
        // 后台这次保存时的考勤更新：保留新值
        if (m.attendance[id]) { /* already there */ } else delete m.attendance[id];
        if (m.signAt[id]) { /* already there */ } else delete m.signAt[id];
        if (b) m.signStamp[id] = b;
      }
    });
  });

  // 时间投票合并：投票与结算由成员端写入，后台旧快照不能覆盖。
  // 投票结束后，管理员可以手动调整时间；以较新的 manualAdjustedAt 为准。
  (state.meetings || []).forEach(m => {
    const om = oldMeets[m.id];
    if (!om || !om.schedulePoll) return;
    const oldPoll = om.schedulePoll;
    const newPoll = m.schedulePoll || {};
    m.schedulePoll = oldPoll;
    m.timeMode = 'poll';
    const oldAdj = String(oldPoll.manualAdjustedAt || '');
    const newAdj = String(newPoll.manualAdjustedAt || '');
    // 管理员“提前结束投票”会把新状态改成 closed，而旧快照仍是 open。
    // 这种「旧开新关」必须接受新状态，否则按钮的效果会在下一次保存时被旧快照吞掉。
    if (newPoll.status === 'closed' && oldPoll.status !== 'closed') {
      m.schedulePoll = Object.assign({}, oldPoll, newPoll);
      // 保留两边已投的票，避免旧票或这次刚投的票在合并时丢失。
      m.schedulePoll.votes = Object.assign({}, oldPoll.votes || {}, newPoll.votes || {});
      if (m.schedulePoll.result) {
        if (m.schedulePoll.result.date) m.date = m.schedulePoll.result.date;
        if (m.schedulePoll.result.start) m.start = m.schedulePoll.result.start;
        if (m.schedulePoll.result.end) m.end = m.schedulePoll.result.end;
      }
    } else if (newAdj && newAdj > oldAdj && newPoll.result) {
      m.schedulePoll = Object.assign({}, oldPoll, {
        result: newPoll.result,
        resultOptionId: newPoll.resultOptionId || '',
        manualAdjustedAt: newAdj
      });
      if (oldPoll.status !== 'closed' && newPoll.status === 'closed') {
        m.schedulePoll.status = 'closed';
        m.schedulePoll.closeReason = newPoll.closeReason || 'deadline';
        m.schedulePoll.closedAt = newPoll.closedAt || newAdj;
      }
      if (m.schedulePoll.result.date) m.date = m.schedulePoll.result.date;
      if (m.schedulePoll.result.start) m.start = m.schedulePoll.result.start;
      if (m.schedulePoll.result.end) m.end = m.schedulePoll.result.end;
    } else if (oldPoll.status === 'closed' && oldPoll.result) {
      if (oldPoll.result.date) m.date = oldPoll.result.date;
      if (oldPoll.result.start) m.start = oldPoll.result.start;
      if (oldPoll.result.end) m.end = oldPoll.result.end;
    }
  });

  // 值日记录合并：后台旧快照既不能覆盖成员后来提交的记录、管理员已确认的结果，
  // 也不能抹掉另一台设备刚排的班（personId）、刚加的班次、调班 / 交接记录。
  const oldShiftById = {};
  const oldWeeks = (oldState.duty && oldState.duty.weeks) || [];
  oldWeeks.forEach(w => {
    (w.shifts || []).forEach(sh => { if (sh && sh.id) oldShiftById[sh.id] = sh; });
  });
  ((state.duty && state.duty.weeks) || []).forEach(w => {
    (w.shifts || []).forEach(sh => {
      if (!sh || !sh.id) return;
      const os = oldShiftById[sh.id];
      if (!os) return;
      const nps = String(sh.personSetAt || '');
      const ops = String(os.personSetAt || '');
      // 排班人：带 personSetAt 的按时间较新的那份为准（可据此区分「主动换人 / 清空」和「旧视图没这格」）；
      // 老数据没有时间戳时，按「新空、旧有人」补回，避免旧视图丢排班。
      let useOldPid = false;
      if (nps && ops) useOldPid = ops > nps;
      else if (!nps && ops) useOldPid = true;
      let personTouched = false;
      if (useOldPid) {
        sh.personId = os.personId;
        if (ops) sh.personSetAt = ops;
      } else {
        personTouched = !!(nps && (!ops || nps >= ops));
        if (!nps && !ops && !String(sh.personId || '') && String(os.personId || '')) {
          sh.personId = os.personId;
        }
      }
      // 值日完成状态：后台这次主动换人 / 清空时以新快照为准（已清空），不把上一任 done 顶回来；
      // 否则（旧视图）按 confirmed / at 取更新的那份，保住成员提交的记录。
      if (!personTouched && os.done) {
        if (!sh.done) sh.done = os.done;
        else if (!sh.done.confirmed && (os.done.confirmed || String(os.done.at || '') > String(sh.done.at || ''))) sh.done = os.done;
      }
      // 调班 / 交接记录：旧快照独有的补回来，避免后台旧视图把它们吞掉。
      ['swaps', 'handovers'].forEach(k => {
        const arr = Array.isArray(sh[k]) ? sh[k] : [];
        const oldArr = Array.isArray(os[k]) ? os[k] : [];
        const sig = x => (x && (x.id || (String(x.fromId || '') + '|' + String(x.toId || '') + '|' + String(x.at || '')))) || '';
        const seen = new Set(arr.map(sig));
        oldArr.forEach(x => { const s2 = sig(x); if (s2 && !seen.has(s2)) { arr.push(x); seen.add(s2); } });
        sh[k] = arr;
      });
    });
  });
  // 旧快照里整周还在、但这周内某个班次在新快照里没有：补回来（另一台设备刚加的班）。
  oldWeeks.forEach(w => {
    if (!w) return;
    const match = ((state.duty && state.duty.weeks) || []).filter(x =>
      x && String(x.start || '') === String(w.start || '') &&
      String(x.dept || 'wenti') === String(w.dept || 'wenti'))[0];
    if (!match) return; // 整周被新快照删掉，尊重删除
    const has = new Set(((match.shifts) || []).map(sh => sh && sh.id));
    (w.shifts || []).forEach(sh => {
      if (!sh || !sh.id || has.has(sh.id)) return;
      match.shifts = match.shifts || [];
      match.shifts.push(sh);
      has.add(sh.id);
    });
  });
  // 增量提交时，本次没带上的整周默认当成「没动」、从旧数据补回来（排班周大多只新增或修改）；
  // 只有显式列在 deletedWeeks 里的周才按「这次删掉了」处理，不补回。
  // （全量提交仍保持上面的「整周缺失 = 主动删除」语义，老客户端不受影响。）
  if (isDelta) {
    state.duty = state.duty || { weeks: [] };
    state.duty.weeks = state.duty.weeks || [];
    const deletedWeeks = new Set(
      (Array.isArray(state.deletedWeeks) ? state.deletedWeeks : [])
        .map(k => String(k || ''))
        .filter(Boolean)
    );
    delete state.deletedWeeks;
    const hasWeek = new Set(state.duty.weeks.map(w => w ? String(w.start || '') + '|' + String(w.dept || 'wenti') : ''));
    oldWeeks.forEach(w => {
      if (!w || !w.start) return;
      const k = String(w.start) + '|' + String(w.dept || 'wenti');
      if (hasWeek.has(k)) return;
      if (deletedWeeks.has(k)) return;
      state.duty.weeks.push(w);
      hasWeek.add(k);
    });
    state.duty.weeks.sort((a, b) => (String(a && a.start || '') < String(b && b.start || '') ? -1 : 1));
  }

  // 调班申请与异常上报：成员是直接 unshift 进 state 的。后台旧快照里没有的，补回来；
  // 同一条记录如果另一台设备已经处理过，按 handledAt/at 取较新的那份，避免回退状态。
  ['swaps', 'reports'].forEach(key => {
    const oldList = Array.isArray(oldState[key]) ? oldState[key] : [];
    const newList = Array.isArray(state[key]) ? state[key] : [];
    const byId = new Map(newList.map(x => [x && x.id, x]).filter(x => x[0]));
    const stampOf = x => String((x && (x.handledAt || x.at)) || '');
    oldList.forEach(o => {
      if (!o || !o.id) return;
      const cur = byId.get(o.id);
      if (!cur) {
        newList.push(o);
        return;
      }
      if (stampOf(o) > stampOf(cur)) Object.assign(cur, o);
    });
    state[key] = newList;
  });

  // 日志：新的在前、旧的补在后，按「时间 + 设备 + 动作」去重，最多留 200 条。
  // 增量提交只带新产生的那几条，靠这里把旧日志接回去，不会因为只发增量而清空台账。
  {
    const oldLogs = Array.isArray(oldState.logs) ? oldState.logs : [];
    const newLogs = Array.isArray(state.logs) ? state.logs : [];
    const seen = new Set();
    const merged = [];
    [newLogs, oldLogs].forEach(list => {
      list.forEach(e => {
        if (!e || !e.at) return;
        const k = String(e.at) + '|' + String(e.device || '') + '|' + String(e.action || '');
        if (seen.has(k)) return;
        seen.add(k);
        merged.push(e);
      });
    });
    merged.sort((a, b) => (String(a.at) < String(b.at) ? 1 : -1));
    state.logs = merged.slice(0, 200);
  }

  // 活动追加：旧快照里没有这场（另一台设备刚建），补回来；有删除标记的不补
  const newMeetIds = new Set((state.meetings || []).map(m => m && m.id).filter(Boolean));
  (oldState.meetings || []).forEach(om => {
    if (!om || !om.id || newMeetIds.has(om.id)) return;
    const delAt = String(deletedMeetings[om.id] || '');
    if (delAt && String(om.updatedAt || '') <= delAt) return;
    state.meetings.push(om);
    newMeetIds.add(om.id);
  });

  // 人员资料（在岗状态、部门、角色）变化不得回写旧活动名单或考勤。
  // 台长是否计入全台活动由读取接口按当前名单动态判定，不再修改已保存的活动数据。
  ensureHostInExpected(state);
}

// 只保证每场活动的主持人在应到名单里；这是创建活动时就定下的字段，
// 与人员后续改名、停用、删除、换部门无关。
function ensureHostInExpected(state) {
  (state.meetings || []).forEach(m => {
    if (!m || !m.host) return;
    const ids = (m.expected || []).map(id => typeof id === 'string' ? id : (id && id.id)).filter(Boolean);
    if (ids.indexOf(m.host) < 0) ids.push(m.host);
    m.expected = ids;
  });
}

export async function onRequestGet({ request, env, waitUntil }) {
  const bad = checkEnv(env);
  if (bad) return bad;
  if (!(await validToken(request, env))) return unauthorized();

  // 版本号必须先读、放在 readSettledState 之前：两次查询之间若发生投票结算或并发写，
  // 后读会把「旧 state + 新 ETag」一起返回，前端下一轮 304 就长期停在旧数据。
  // 先读最多让 ETag 偶尔偏旧、下次多拉一次整份，绝不会出现 stale 视图。
  let ver = '';
  try {
    const row = await env.DB.prepare('SELECT updated_at FROM state WHERE id = ?').bind(DB_ID).first();
    ver = 'W/"' + String((row && row.updated_at) || 'none') + '-' + APP_BUILD + '"';
  } catch (e) { ver = ''; }

  const state = await readSettledState(env);
  if (!state) return json({ state: null, build: APP_BUILD });
  const inm = String(request.headers.get('if-none-match') || '');
  if (ver && inm && inm.indexOf(ver.slice(2)) >= 0) {
    return new Response(null, { status: 304, headers: { etag: ver, 'cache-control': 'no-store' } });
  }

  const res = json({ state, build: APP_BUILD });
  if (ver) {
    res.headers.set('etag', ver);
    res.headers.set('cache-control', 'no-store');
  }

  // 惰性归档：只要有人打开后台（GET /api/state），就顺手检查一次要不要搬老学年，
  // 不必等到管理员再点保存。放在这次响应返回之后跑（waitUntil），不拖慢读取；
  // 不满足搬运门槛时只是内存里算一遍、返回 null，没有写操作。
  if (waitUntil) {
    try {
      waitUntil(archiveOnce(env, DB_ID).catch(function () { return null; }));
    } catch (e) { }
  }
  return res;
}

export async function onRequestPut({ request, env }) {
  const bad = checkEnv(env);
  if (bad) return bad;
  if (!(await validToken(request, env))) return unauthorized();

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: '请求体不是合法 JSON' }, 400);
  }
  const baseState = body && body.state;
  if (!baseState || !baseState.meta) return json({ error: '缺少 state.meta，拒绝写入' }, 400);

  for (let attempt = 0; attempt < MAX_CAS; attempt++) {
    let state;
    try {
      state = JSON.parse(JSON.stringify(baseState));
    } catch (e) {
      return json({ error: '请求体不是合法 JSON' }, 400);
    }

    let oldJson = null;
    try {
      const oldRow = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
      if (oldRow) {
        oldJson = oldRow.json;
        mergeOldIntoNew(state, JSON.parse(oldJson));
      }
    } catch (e) {
      return json({ error: '读取当前数据失败，请重试' }, 500);
    }

    const text = JSON.stringify(state);
    if (text.length > 4_000_000) return json({ error: '数据过大' }, 413);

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

    if (result.success && Number(result.meta && result.meta.changes) > 0) {
      // 主行写成功之后才判断「要不要把最老的学年搬去 R2」。
      // archiveOnce 内部是「先写 R2 → 回读校验 → 条数守恒核对 → 再 CAS 改主行」，失败整笔中止。
      let archive = null;
      try {
        archive = await archiveOnce(env, DB_ID);
      } catch (e) {
        archive = { error: '归档过程出错（主行未改动）：' + String((e && e.message) || '') };
      }
      return json({ ok: true, bytes: text.length, build: APP_BUILD, archive: archive || null });
    }
    // 条件更新失败：别人刚改过 state，重读后重新合并
  }

  return json({ ok: false, error: '保存冲突，请重试', code: 'conflict' }, 409);
}
