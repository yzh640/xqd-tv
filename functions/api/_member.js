// 成员写接口共用的会话校验：
// 只认 /api/member 登录时签发的 token，不引入密码，也不改变现有登录方式。
export async function checkMemberSession(env, me, token) {
  const t = String(token || '').trim();
  if (!t) return { ok: false, status: 401, kicked: true, error: '登录状态已失效，请重新登录' };
  try {
    const row = await env.DB.prepare(
      'SELECT token FROM member_sessions WHERE person_id = ?'
    ).bind(me.id).first();
    if (!row || String(row.token) !== t) {
      return { ok: false, status: 401, kicked: true, error: '账号已在另一台设备登录' };
    }
  } catch (e) {
    return { ok: false, status: 401, kicked: true, error: '登录状态校验失败，请重新登录' };
  }
  return { ok: true };
}
