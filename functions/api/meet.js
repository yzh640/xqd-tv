// GET /api/meet?c=会议号  —— 成员扫码后读取这场会议的信息与名单（公开，只给姓名与签到状态）
// 公开名册不下发学号；签到核对由 /api/sign 在服务端完成。
// 绑定：D1 变量名 DB

// 以北京时间为准返回 "YYYY-MM-DD HH:MM"；活动结束即关闭签到，不依赖手机时间
import { DB_ID, json, readState, chiefsOfTerm, termOfDateStr } from './_lib.js';
function bjMinute() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}
// 次日日期（按北京时间）
function nextDay(day) {
  const t = Date.parse(day + 'T00:00:00+08:00');
  if (isNaN(t)) return day;
  return new Date(t + 86400000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
function meetEnded(m) {
  if (!m || !m.end) return false;
  // 时间投票还没出结果时，不能按第一个候选时段判断已结束
  const p = m.schedulePoll;
  if (p && !p.result && !p.resultOptionId && !p.manualAdjustedAt) return false;
  const day = m.endDate || m.date || '';
  if (!day) return false;
  const st = String(m.start || '').slice(0, 5);
  const en = String(m.end || '').slice(0, 5);
  // 结束早于开始、又没有明确结束日期：跨天活动，结束点在次日
  const endDay = (!m.endDate && st && en && en <= st) ? nextDay(day) : day;
  return bjMinute() > (endDay + ' ' + en);
}
function meetStarted(m) {
  if (!m || !m.date) return false;
  const p = m.schedulePoll;
  if (p && !p.result && !p.resultOptionId && !p.manualAdjustedAt) return false;
  const r = p && p.result;
  const day = (r && r.date) || m.date;
  const start = String((r && r.start) || m.start || '00:00').slice(0, 5);
  return bjMinute() >= (day + ' ' + start);
}
function expectedIds(m) {
  const ids = (m.expected || []).map(x => (typeof x === 'string' ? x : (x && x.id) || '')).filter(Boolean);
  const add = id => { if (id && ids.indexOf(id) < 0) ids.push(id); };
  add(m.host);
  return ids;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  const url = new URL(request.url);
  const code = (url.searchParams.get('c') || url.searchParams.get('code') || '').trim();
  if (!code) return json({ ok: false, error: '缺少会议号' }, 400);

  const state = await readState(env);
  if (!state) return json({ ok: false, error: '还没有任何数据' }, 404);

  const people = state.people || [];
  const m = (state.meetings || []).find(x => x.code === code);
  if (!m) return json({ ok: false, error: '会议不存在或已删除' }, 404);

  const DEPT_FULL_DEFAULT = { wenti: '电视台 / 文体部', xw: '电视台 / 影讯部', jx: '电视台 / 影像部' };
  const deptLabel = id => {
    id = id || 'wenti';
    if (id === 'station') return '全台';
    const mTerm = termOfDateStr(m && m.date);
    const tb = (state.meta && state.meta.termDepts) || {};
    const bucket = tb[mTerm] || (function(){ var ys = Object.keys(tb).filter(k=>/^20\d\d$/.test(k)).sort(); var pv=''; ys.forEach(k=>{ if(k<mTerm) pv=k; }); return (pv && tb[pv]) || {}; })();
    const dm = bucket[id] || ((state.meta && state.meta.depts) || {})[id] || {};
    const legacy = id === 'wenti' ? String((state.meta && state.meta.org) || '').trim() : '';
    return String(dm.org || legacy || DEPT_FULL_DEFAULT[id] || '文体部').trim() || '文体部';
  };

  const byId = id => people.find(p => p.id === id) || { id, name: '（已移除）' };
  const expIds = expectedIds(m);
  if ((m.dept || 'wenti') === 'station') {
    chiefsOfTerm(people, termOfDateStr(m.date), (state.meta && state.meta.term) || '').forEach(p => {
      if (expIds.indexOf(p.id) < 0) expIds.push(p.id);
    });
  }
  const started = meetStarted(m);
  const roster = expIds
    .map(id => {
      const at = (m.signAt || {})[id] || '';
      const st = (m.attendance || {})[id] || '';
      const pp = byId(id);
      const hostAuto = id === m.host && started && st !== 'leave';
      return { id, name: pp.name, signed: st === 'present' || st === 'late' || hostAuto, at: at || (hostAuto ? (m.start || '') : '') };
    });

  const ended = !!m.archived || meetEnded(m);

  return json({
    ok: true,
    ended,
    now: bjMinute(),
    meeting: {
      code: m.code,
      title: m.title,
      date: m.date,
      start: m.start,
      end: m.end,
      place: m.place,
      host: byId(m.host).name,
      archived: !!m.archived
    },
    org: deptLabel(m.dept || 'wenti'),
    roster,
    signedCount: roster.filter(r => r.signed).length
  });
}
