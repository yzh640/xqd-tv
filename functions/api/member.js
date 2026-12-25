// GET /api/member?name=xxx&sid=xxx
// 成员端读取：姓名+学号核对通过后，下发本人可见的数据
//   · 会议安排（不含签到码/二维码）
//   · 本周与下周轮值表（只给日期和人名，不给内部 id）
//   · 我提交的调班申请与异常上报的处理进度
// 绑定：D1 变量名 DB

import { readSettledState, tallyPoll, voteOptionIds, expectedIds, nowCN } from './_poll.js';
import { DB_ID, json, readState, findPerson, chiefsOfTerm, termOfDateStr } from './_lib.js';

const APP_BUILD = '20261126-436';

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

function dayName(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getUTCDay()];
}

function addDaysISO(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function mondayISO(iso) {
  const d = new Date(iso + 'T00:00:00Z');
  const day = d.getUTCDay();
  return addDaysISO(iso, day === 0 ? -6 : 1 - day);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);
  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }
  const name = String((body && body.name) || '').trim();
  const sid = String((body && body.sid) || '').trim();
  if (!name || !sid) return json({ ok: false, error: '请填姓名和学号' }, 400);

  const state = await readState(env);
  if (!state) return json({ ok: false, error: '还没有任何数据' }, 404);
  const people = state.people || [];
  const me = findPerson(people, name, sid, (state.meta && state.meta.term) || '');
  if (!me) return json({ ok: false, error: '名单里没有这个名字' }, 404);
  if (me.miss) return json({ ok: false, error: me.miss === 'sid' ? '姓名和学号对不上' : '名单里没有这个名字' }, 400);
  if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

  // 新设备登录成功即覆盖该成员此前的令牌，旧设备随后会被挤下线。
  const token = newToken();
  await saveSession(env, me.id, token);
  return json({ ok: true, token });
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  const url = new URL(request.url);
  const name = (url.searchParams.get('name') || '').trim();
  const sid = (url.searchParams.get('sid') || '').trim();
  if (!name || !sid) return json({ ok: false, error: '请填姓名和学号' }, 400);

  const state = await readSettledState(env);
  if (!state) return json({ ok: false, error: '还没有任何数据' }, 404);

  const people = state.people || [];
  const me = findPerson(people, name, sid, (state.meta && state.meta.term) || '');
  if (!me) return json({ ok: false, error: '名单里没有这个名字' }, 404);
  if (me.miss) return json({ ok: false, error: me.miss === 'sid' ? '姓名和学号对不上' : '名单里没有这个名字' }, 400);
  if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

  // 成员端单设备登录：每次登录生成一个令牌；新设备登录会覆盖旧令牌。
  // 旧设备带着旧令牌再来读取时返回 401，由前端退回登录页。
  const token = (url.searchParams.get('token') || '').trim();
  if (!token) return json({ ok: false, kicked: true, error: '请重新登录' }, 401);
  const session = await readSession(env, me.id);
  if (!session || String(session.token) !== token) {
    return json({ ok: false, kicked: true, error: '账号已在另一台设备登录' }, 401);
  }

  const byId = id => people.filter(p => p.id === id)[0] || { name: '（已移除）' };

  // 部门显示统一读部门信息里的全称；全台仍显示“全台”。
  // 部门信息是按学年各存一份的：当前学年没有就沿用更早最近一年，最后退回老配置。
  const DEPT_FULL_DEFAULT = {
    wenti: '电视台 / 文体部',
    xw: '电视台 / 影讯部',
    jx: '电视台 / 影像部'
  };
  const metaTerm = String((state.meta && state.meta.term) || '');
  const termDepts = (state.meta && state.meta.termDepts) || {};
  const termDeptOf = id => {
    const bucket = termDepts[metaTerm] || {};
    if (bucket[id]) return bucket[id];
    const years = Object.keys(termDepts).filter(k => /^20\d\d$/.test(k)).sort();
    let prev = '';
    years.forEach(k => { if (k < metaTerm) prev = k; });
    if (prev && termDepts[prev] && termDepts[prev][id]) return termDepts[prev][id];
    return ((state.meta && state.meta.depts) || {})[id] || {};
  };
  const deptLabel = id => {
    id = id || 'wenti';
    if (id === 'station') return '全台';
    const dm = termDeptOf(id) || {};
    const legacy = id === 'wenti' ? String((state.meta && state.meta.org) || '').trim() : '';
    return String(dm.org || legacy || DEPT_FULL_DEFAULT[id] || '文体部').trim() || '文体部';
  };
  const stationName = (() => {
    const dm = termDeptOf('station') || {};
    const legacyOrg = String((state.meta && state.meta.org) || '').trim();
    const legacyStation = legacyOrg ? (legacyOrg.split(/[·\/]/)[0] || '').trim() : '';
    return String(dm.org || legacyStation || '电视台').trim() || '电视台';
  })();
  const isChief = /台长/.test(me.role || '');

  // 应到口径：活动保存的应到 + 主持人 + 全台活动所属学年的在岗台长（与签到/报名/管理端一致）
  const effectiveExpectedIds = m => {
    const ids = expectedIds(m).slice();
    const add = id => { if (id && ids.indexOf(id) < 0) ids.push(id); };
    add(m.host);
    if ((m.dept || '') === 'station') {
      chiefsOfTerm(state.people || [], termOfDateStr(m.date), metaTerm).forEach(p => add(p.id));
    }
    return ids;
  };
  // 活动可见范围：应到名单内、项目指定/已报名的人可见；拍摄任务还有空位时，
  // 同部门的人也能看到去报名（报名后会自动进入应到名单）。已归档或已结束的活动不下发。
  const expectsMe = m => effectiveExpectedIds(m).indexOf(me.id) >= 0;
  const joinsProject = m => (m.projects || []).some(p =>
    (p.assigned || []).indexOf(me.id) >= 0 || (p.signups || []).indexOf(me.id) >= 0);
  const meetingEnded = m => {
    // 没有确定时间的活动无法签到，也不该一直挂在成员的「待参加」里，按结束处理。
    if (!m.date) return true;
    // 时间投票还没有最终结果时，m.date/m.end 只是第一个候选时段，不能据此判定活动已结束
    const poll = m.schedulePoll;
    if (poll && !poll.result && !poll.resultOptionId && !poll.manualAdjustedAt) return false;
    const end = String(m.end || '23:59').slice(0, 5);
    return nowCN() >= `${m.date}T${end}`;
  };
  const hasOpenSignup = m => m.type === '拍摄任务' && !m.archived && !meetingEnded(m) &&
    (m.projects || []).some(p => ((p.assigned || []).length + (p.signups || []).length) < (p.need || 0));
  const visibleToMe = m => {
    if (!m || m.archived || meetingEnded(m)) return false;
    if (expectsMe(m) || joinsProject(m)) return true;
    return hasOpenSignup(m);
  };

  const meetingStarted = m => {
    if (!m || !m.date) return false;
    const poll = m.schedulePoll;
    if (poll && !poll.result && !poll.resultOptionId && !poll.manualAdjustedAt) return false;
    const r = poll && poll.result;
    const day = (r && r.date) || m.date;
    const start = String((r && r.start) || m.start || '00:00').slice(0, 5);
    return nowCN() >= `${day}T${start}`;
  };
  const hostAutoSigned = m => m.host === me.id && meetingStarted(m) &&
    !((m.attendance || {})[me.id]);

  // 活动：只给公开信息，不下发 code / expected / attendance 细节
  const myDept = me.dept || 'wenti';
  const meetings = (state.meetings || [])
    .filter(m => {
      const dept = m.dept || 'wenti';
      // 本部门、全台活动正常下发；本人已被列入应到名单或已报名项目的
      // 跨部门旧活动也下发，避免人员换部门后看不到自己仍要参加的场次。
      const inScope = dept === myDept || dept === 'station' || expectsMe(m) || joinsProject(m);
      return inScope && visibleToMe(m);
    })
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map(m => ({
      id: m.id,
      title: m.title,
      type: m.type || '',
      dept: m.dept || 'wenti',
      deptName: deptLabel(m.dept || 'wenti'),
      date: m.date,
      start: m.start || '',
      end: m.end || '',
      place: m.place || '',
      host: byId(m.host).name,
      isHost: m.host === me.id,
      archived: !!m.archived,
      listed: expectsMe(m),
      mine: expectsMe(m) && ((m.attendance || {})[me.id] || '') !== 'leave',
      signed: ['present', 'late'].indexOf(((m.attendance || {})[me.id]) || '') >= 0 || hostAutoSigned(m),
      leave: (function () {
        const lv = (m.leaves || {})[me.id];
        if (lv) return { reason: lv.reason || '', at: lv.at || '' };
        return ((m.attendance || {})[me.id] === 'leave') ? { reason: '', at: '' } : null;
      })(),
      projects: (m.projects || []).map(p => {
        const assigned = p.assigned || [];
        const signups = p.signups || [];
        const joined = assigned.indexOf(me.id) >= 0 || signups.indexOf(me.id) >= 0;
        return {
          id: p.id,
          name: p.name,
          need: p.need || 0,
          date: p.date || m.date,
          start: p.start || '',
          end: p.end || '',
          place: p.place || '',
          taken: assigned.length + signups.length,
          joined,
          role: assigned.indexOf(me.id) >= 0 ? '指定' : joined ? '报名' : ''
        };
      }),
      poll: (function () {
        const p = m.schedulePoll;
        if (!p) return null;
        const voters = effectiveExpectedIds(m).filter(id => id !== m.host && ((m.attendance || {})[id] || '') !== 'leave');
        // 展示票数必须和总人数同一口径：主持人、已请假的人、不在应到名单里的历史票都不计入。
        const tallyExcluded = Object.keys(p.votes || {}).filter(id => voters.indexOf(id) < 0);
        const tally = tallyPoll(p, tallyExcluded);
        const my = m.host === me.id ? null : (p.votes || {})[me.id];
        const comments = voters.map(id => {
          const v = (p.votes || {})[id];
          if (!v || !v.comment) return null;
          return { name: byId(id).name || '', text: v.comment };
        }).filter(Boolean);
        const myIds = my ? voteOptionIds(my) : [];
        return {
          status: p.status || 'open',
          open: (p.status || 'open') === 'open',
          deadline: p.deadline || '',
          duration: p.duration || null,
          closeReason: p.closeReason || '',
          resultOptionId: p.resultOptionId || '',
          result: p.result || null,
          total: voters.length,
          voted: voters.filter(id => {
            const v = (p.votes || {})[id];
            return voteOptionIds(v).length > 0 || !!(v && String(v.otherTime || '').trim());
          }).length,
          myVote: myIds[0] || '',
          myOptionIds: myIds,
          myOtherTime: my ? (my.otherTime || '') : '',
          myComment: my ? (my.comment || '') : '',
          comments: comments,
          options: (p.options || []).map(o => ({
            id: o.id, date: o.date || '', start: o.start || '', end: o.end || '',
            votes: tally[o.id] || 0
          }))
        };
      })(),
      myProject: (m.projects || []).filter(p =>
        (p.assigned || []).indexOf(me.id) >= 0 || (p.signups || []).indexOf(me.id) >= 0
      ).map(p => p.id)[0] || ''
    }));

  // 轮值：全台共用一张表，一周 7 天各一名干事；成员都看得见，取本周与下周
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const weekStarts = [mondayISO(today), addDaysISO(mondayISO(today), 7)];
  const storedWeeks = (state.duty && state.duty.weeks) || [];
  const weeks = weekStarts.map(start => {
    const matched = storedWeeks.filter(x => x && x.start === start);
    let w;
    if (matched.length === 1) {
      w = matched[0];
    } else {
      // 同一周残留多条旧记录时按 personSetAt 合并出当天最新班次（与后台 weekView 口径一致）
      w = { start: start, end: addDaysISO(start, 6), shifts: [] };
      matched.forEach(rec => {
        (rec.shifts || []).forEach(sh => {
          if (!sh || !sh.date) return;
          const idx = w.shifts.findIndex(x => x.date === sh.date);
          if (idx < 0) { w.shifts.push(sh); return; }
          const cur = w.shifts[idx];
          const ct = String(cur.personSetAt || ''), st = String(sh.personSetAt || '');
          let useSh = false;
          if (ct && st) useSh = st > ct;
          else if (st) useSh = true;
          else if (ct) useSh = false;
          else useSh = !cur.personId && !!sh.personId;
          if (useSh) w.shifts[idx] = sh;
        });
      });
    }
    const byDate = {};
    (w.shifts || []).forEach(s => { byDate[s.date] = s; });
    return {
      dept: 'station',
      deptName: '全台',
      start: start,
      end: addDaysISO(start, 6),
      shifts: Array.from({ length: 7 }, (_, i) => {
        const date = addDaysISO(start, i);
        const s = byDate[date];
        if (!s) {
          return { date: date, day: dayName(date), name: '', dept: '', role: '', mine: false, shiftId: '', done: null };
        }
        const p = s.personId ? byId(s.personId) : {};
        const isMine = s.personId === me.id;
        return {
          date: date,
          day: dayName(date),
          name: p.name || '',
          dept: p.dept || '',
          role: p.role || '',
          mine: isMine,
          shiftId: isMine ? (s.id || '') : '',
          done: isMine ? (s.done || null) : null
        };
      })
    };
  });

  const reports = (state.reports || [])
    .filter(r => r.personId === me.id)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map(r => ({ id: r.id, at: r.at, text: r.text, status: r.status || '未处理', reply: r.reply || '' }));

  // 成员端公开：所有还没处理完成的上报，便于其他人确认问题是否已经报过。
  const pendingReports = (state.reports || [])
    .filter(r => String(r.status || '未处理') !== '处理完成')
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map(r => {
      const p = r.personId ? byId(r.personId) : { name: r.name || '（已移除）' };
      const dept = p.dept || r.dept || 'wenti';
      return {
        id: r.id,
        at: r.at || '',
        text: r.text || '',
        status: String(r.status || '未处理'),
        reply: r.reply || '',
        mine: (r.personId && r.personId === me.id) || (!r.personId && r.name === me.name),
        name: p.name || r.name || '（已移除）',
        dept,
        deptName: deptLabel(dept),
        role: p.role || ''
      };
    });

  const swaps = (state.swaps || [])
    .filter(s => s.personId === me.id)
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .map(s => ({ id: s.id, at: s.at, date: s.date, reason: s.reason || '', status: s.status || '待审批', reply: s.reply || '' }));

  return json({
    ok: true,
    build: APP_BUILD,
    token,
    me: {
      id: me.id, name: me.name, role: me.role || '', group: me.group || '', sid: String(me.sid || ''),
      dept: myDept, deptName: isChief ? stationName : deptLabel(myDept), isChief
    },
    org: isChief ? stationName : deptLabel(myDept),
    meetings,
    weeks,
    reports,
    pendingReports,
    swaps,
    now: new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ')
  });
}
