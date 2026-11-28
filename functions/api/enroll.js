// POST /api/enroll  { name, sid, meetingId, projectId, action: 'join' | 'cancel' }
// 成员自助报名 / 取消报名拍摄任务的项目
// 规则：同一场活动一个人只能占一个项目；指定的人不能自己取消；名额满了不能再报
// 绑定：D1 变量名 DB

import { checkMemberSession } from './_member.js';
import { DB_ID, json, readState, findPerson, chiefsOfTerm, termOfDateStr } from './_lib.js';
import { expectedIds } from './_poll.js';

// 北京时间 YYYY-MM-DDTHH:MM，用来和活动日期比较
function nowCN() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16);
}

function nextDay(day) {
  const t = Date.parse(day + 'T00:00:00+08:00');
  if (isNaN(t)) return day;
  return new Date(t + 86400000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ ok: false, error: '请求体不是合法 JSON' }, 400);
  }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const meetingId = String(body.meetingId || '').trim();
  const projectId = String(body.projectId || '').trim();
  const action = String(body.action || 'join');
  if (!name || !sid || !meetingId || !projectId) return json({ ok: false, error: '参数不全' }, 400);

  // 并发安全：读整份 state 后，用「json 原文 + 条件更新」提交；
  // 若期间别人改过 state（包括抢走最后一个名额），条件不成立就重读重算，避免覆盖。
  for (var attempt = 0; attempt < 5; attempt++) {
    const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
    if (!row) return json({ ok: false, error: '还没有任何数据' }, 404);

    let state;
    try { state = JSON.parse(row.json); } catch (e) { return json({ ok: false, error: '数据格式异常' }, 500); }

    const people = state.people || [];
    const me = findPerson(people, name, sid, (state.meta && state.meta.term) || '');
    if (!me) return json({ ok: false, error: '名单里没有这个名字' }, 404);
    if (me.miss) return json({ ok: false, error: me.miss === 'sid' ? '姓名和学号对不上' : '名单里没有这个名字' }, 400);
    if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

    const auth = await checkMemberSession(env, me, token);
    if (!auth.ok) return json({ ok: false, error: auth.error, kicked: true }, auth.status);

    const m = (state.meetings || []).find(x => x.id === meetingId || x.code === meetingId);
    if (!m) return json({ ok: false, error: '活动不存在或已删除' }, 404);
    const mDept = m.dept || 'wenti';
    const myDept = me.dept || 'wenti';
    if (mDept !== 'station' && mDept !== myDept) {
      return json({ ok: false, error: '这是别的部门的活动，你只能报本部门和全台的活动' }, 403);
    }
    if (m.type !== '拍摄任务') return json({ ok: false, error: '这个活动没有项目可报名' }, 400);
    if (m.archived) return json({ ok: false, error: '活动已归档' }, 403);

    const p = m.schedulePoll;
    const pollPending = !!(p && !p.result && !p.resultOptionId && !p.manualAdjustedAt);
    const day = m.endDate || m.date || '';
    const st = String(m.start || '').slice(0, 5);
    const en = String(m.end || '23:59').slice(0, 5);
    // 结束早于开始、又没有明确结束日期：跨天活动，结束点在次日，不能一整天都判成已结束
    const endDay = (!m.endDate && st && en && en <= st && day) ? nextDay(day) : day;
    if (!pollPending && day && nowCN() >= (endDay + 'T' + en)) return json({ ok: false, error: '活动已经结束，不能再改报名' }, 403);

    const project = (m.projects || []).find(p => p.id === projectId);
    if (!project) return json({ ok: false, error: '项目不存在' }, 404);
    project.assigned = project.assigned || [];
    project.signups = project.signups || [];
    project.removedSignups = project.removedSignups || [];

    const inAssigned = project.assigned.indexOf(me.id) >= 0;
    const inSignups = project.signups.indexOf(me.id) >= 0;

    if (action === 'cancel') {
      if (!inSignups) {
        return json({ ok: false, error: inAssigned ? '这个项目是管理员指定的，要取消请找管理员' : '你没有报名这个项目' }, 403);
      }
      project.signups.splice(project.signups.indexOf(me.id), 1);
      if (project.removedSignups.indexOf(me.id) < 0) project.removedSignups.push(me.id);
    } else {
      if (inAssigned || inSignups) return json({ ok: false, error: '你已经在这个项目里了' }, 409);
      const other = (m.projects || []).find(p =>
        p.id !== project.id &&
        ((p.assigned || []).indexOf(me.id) >= 0 || (p.signups || []).indexOf(me.id) >= 0)
      );
      if (other) return json({ ok: false, error: `你已经报了「${other.name}」，同一个活动只能参加一个项目` }, 409);
      if (project.assigned.length + project.signups.length >= (project.need || 0)) {
        return json({ ok: false, error: '这个项目名额已满' }, 409);
      }
      project.signups.push(me.id);
      const ri = project.removedSignups.indexOf(me.id);
      if (ri >= 0) project.removedSignups.splice(ri, 1);
    }

    // 报名/取消只调整项目参与人，不能重算整场应到名单。
    // 原来的实现会用项目参与人覆盖 m.expected，导致手工加入的人、历史应到人
    // 和已经产生的考勤被一起裁掉；这里只做「补人」，永不删人。
    const ids = expectedIds(m);
    const addExpected = id => { if (id && ids.indexOf(id) < 0) ids.push(id); };
    addExpected(m.host);
    (m.projects || []).forEach(p => {
      (p.assigned || []).concat(p.signups || []).forEach(addExpected);
    });
    if ((m.dept || 'wenti') === 'station') {
      chiefsOfTerm(people, termOfDateStr(m.date), (state.meta && state.meta.term) || '').forEach(p => addExpected(p.id));
    }
    m.expected = ids;
    m.updatedAt = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json({
        ok: true,
        action: action,
        projectId: project.id,
        taken: project.assigned.length + project.signups.length,
        need: project.need || 0
      });
    }
    // 条件更新失败：说明 state 在这几毫秒内被别的请求改过，重新读一遍再判断
  }

  return json({ ok: false, error: '报名冲突，请重试' }, 409);
}
