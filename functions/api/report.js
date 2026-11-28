// POST /api/report  { name, sid, token, text }  —— 成员上报异常
// 校验姓名+学号+登录会话，写入 state.reports（状态：待处理），由管理员填处理结果
// 绑定：D1 变量名 DB
// 并发安全：用「json 原文 + 条件更新」提交，冲突就重读重算。

import { checkMemberSession } from './_member.js';
import { DB_ID, json, findPerson, stamp } from './_lib.js';

const MAX_CAS = 10;

function uid(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const text = String(body.text || '').trim();
  if (!text) return json({ ok: false, error: '写点内容再提交' }, 400);
  if (text.length > 800) return json({ ok: false, error: '内容太长了，收在 800 字以内' }, 400);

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

    state.reports = state.reports || [];
    const rep = {
      id: uid('rp'), personId: me.id, name: me.name, at: stamp(),
      text, status: '未处理', reply: '', handledAt: ''
    };
    state.reports.unshift(rep);

    const oldJson = row.json;
    const nextJson = JSON.stringify(state);
    const upd = await env.DB.prepare(
      'UPDATE state SET json = ?, updated_at = ? WHERE id = ? AND json = ?'
    ).bind(nextJson, new Date().toISOString(), DB_ID, oldJson).run();

    if (upd.success && upd.meta && Number(upd.meta.changes) > 0) {
      return json({ ok: true, id: rep.id, at: rep.at });
    }
    // 条件更新失败：别人刚改过 state，重读后重新提交
  }

  return json({ ok: false, error: '上报冲突，请重试' }, 409);
}
