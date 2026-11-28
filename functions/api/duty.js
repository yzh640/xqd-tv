// POST /api/duty  { name, sid, token, shiftId, text }  —— 成员记录当天的值日情况
// 校验姓名+学号+登录会话与当天排班人，写入 state.duty.weeks[].shifts[].done
// 管理员在轮值表里看到记录，并写文字反馈确认
// 绑定：D1 变量名 DB
// 并发安全：用「json 原文 + 条件更新」提交，冲突就重读重算。

import { checkMemberSession } from './_member.js';
import { DB_ID, json, findPerson, stamp } from './_lib.js';

const MAX_CAS = 10;

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const shiftId = String(body.shiftId || '').trim();
  const text = String(body.text || '').trim();
  if (!shiftId) return json({ ok: false, error: '缺少值班记录' }, 400);
  if (!text) return json({ ok: false, error: '写一下今天的值日情况' }, 400);
  if (text.length > 300) return json({ ok: false, error: '内容太长了，收在 300 字以内' }, 400);

  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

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

    let shift = null;
    ((state.duty && state.duty.weeks) || []).forEach(w => {
      (w.shifts || []).forEach(s => {
        if (!shift && s.id === shiftId) { shift = s; }
      });
    });
    if (!shift) return json({ ok: false, error: '找不到这条值班记录' }, 404);
    if (shift.personId !== me.id) return json({ ok: false, error: '这一天不是你的班' }, 403);
    if (shift.date !== today) return json({ ok: false, error: '只能提交当天的值日记录' }, 400);
    if (shift.done && shift.done.confirmed) return json({ ok: false, error: '管理员已确认，不能再改了' }, 400);

    shift.done = {
      at: stamp(),
      text: text,
      confirmed: false,
      reply: ''
    };

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json({ ok: true, at: shift.done.at });
    }
    // 条件更新失败：别人刚改过 state，重读后重新提交
  }

  return json({ ok: false, error: '值日记录提交冲突，请重试' }, 409);
}
