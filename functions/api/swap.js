// POST /api/swap  { name, sid, token, date, reason }  —— 成员申请调班（不指定接班人，由管理员定）
// 只能申请自己名下、且还没过去的班次
// 绑定：D1 变量名 DB
// 并发安全：与签到/投票一致，用「json 原文 + 条件更新」提交，冲突就重读重算。

import { checkMemberSession } from './_member.js';
import { DB_ID, json, findPerson, stamp } from './_lib.js';

const MAX_CAS = 10;

function uid(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function todayISO() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const date = String(body.date || '').trim();
  const reason = String(body.reason || '').trim().slice(0, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: '要换的日期不对' }, 400);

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

    if (date < todayISO()) return json({ ok: false, error: '这一班已经过去了，换不了了' }, 400);

    // 必须是本人名下的班
    const shifts = ((state.duty && state.duty.weeks) || []).reduce((all, w) => all.concat(w.shifts || []), []);
    const mine = shifts.filter(s => s.date === date && s.personId === me.id)[0];
    if (!mine) return json({ ok: false, error: '这一天不是你值班' }, 400);

    state.swaps = state.swaps || [];
    const dup = state.swaps.filter(s => s.personId === me.id && s.date === date && s.status === '待审批')[0];
    if (dup) return json({ ok: false, error: '这一天的申请已经在等审批了，别重复提交' }, 409);

    const sw = {
      id: uid('sw'), personId: me.id, name: me.name, at: stamp(),
      date, reason, status: '待审批', reply: '', handledAt: ''
    };
    state.swaps.unshift(sw);

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json({ ok: true, id: sw.id, at: sw.at });
    }
    // 条件更新失败：别人刚改过 state，重读后重新判断
  }

  return json({ ok: false, error: '调班申请冲突，请重试' }, 409);
}
