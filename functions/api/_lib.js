// 后端公共小工具：整份 state 的读取、JSON 响应、成员定位、北京时间戳
// 说明：这些函数此前在多个 functions/api/*.js 里各复制一份，行为需保持一致。

export const DB_ID = 'main';

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

// 登录用 Turnstile 校验：token 一次有效，必须由服务端向 Cloudflare 换取结果。
export async function verifyTurnstile(request, env, token) {
  if (!env.TURNSTILE_SECRET) {
    // NAS / 内网自托管可以显式关闭人机验证；Cloudflare 线上没有这个开关时仍按未配置处理。
    if (env.ALLOW_NO_TURNSTILE) return { ok: true };
    return { ok: false, error: '人机验证未配置，请联系管理员' };
  }
  const value = String(token || '').trim();
  if (!value) return { ok: false, error: '请先完成人机验证' };

  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', value);
  const remoteip = request.headers.get('CF-Connecting-IP');
  if (remoteip) form.append('remoteip', remoteip);

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form
    });
    const data = await res.json();
    if (!data || data.success !== true) {
      return { ok: false, error: '人机验证未通过，请重试' };
    }
    if (data.action && data.action !== 'login') {
      return { ok: false, error: '人机验证未通过，请重试' };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: '人机验证服务暂不可用，请重试' };
  }
}

export async function readState(env) {
  const row = await env.DB.prepare('SELECT json FROM state WHERE id = ?').bind(DB_ID).first();
  if (!row) return null;
  try { return JSON.parse(row.json); } catch (e) { return null; }
}

// 返回找到的人；找不到时返回 { miss: 'name' | 'sid' }，保持各接口原有的错误区分。
/* 名单匹配：同名的人在不同学年各有一条记录，这里要挑对那一条。
   优先「当前学年那条」，其次「在岗那条」，再看学年更新的——否则旧学年那条被停用，
   会把新学期重新在岗的人一起判成「账号已停用」。 */
export function findPerson(people, name, sid, term) {
  if (!name || !sid) return null;
  const same = people.filter(p => p.name === name);
  if (!same.length) return { miss: 'name' };
  const sidOk = same.filter(p => String(p.sid || '') === sid);
  if (!sidOk.length) return { miss: 'sid' };
  const t = /^20\d\d$/.test(String(term || '')) ? String(term) : '';
  const pick = sidOk.slice().sort((a, b) => {
    const ca = (t && String(a.term || '') === t) ? 1 : 0;
    const cb = (t && String(b.term || '') === t) ? 1 : 0;
    if (ca !== cb) return cb - ca;
    const aa = a.active === false ? 0 : 1;
    const ab = b.active === false ? 0 : 1;
    if (aa !== ab) return ab - aa;
    return String(b.term || '') < String(a.term || '') ? -1 : 1;
  })[0];
  return pick || { miss: 'sid' };
}

/* 日期落在哪个学年（8 月 1 日起算），返回学年起始年 'YYYY' */
export function termOfDateStr(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})/);
  if (!m) return '';
  const y = Number(m[1]), mo = Number(m[2]);
  return mo >= 8 ? String(y) : String(y - 1);
}
/* 某学年的在岗台长：老记录没写 term 的按 fallbackTerm（全台默认学年）算。
   活动日期无效时用 fallbackTerm 兜底，避免把跨所有学年的台长都算进一场活动。 */
export function chiefsOfTerm(people, term, fallbackTerm) {
  const t = String(term || fallbackTerm || '');
  return (people || []).filter(p => {
    if (!p || p.active === false || !/台长/.test(p.role || '')) return false;
    if (!t) return false;
    const pt = String(p.term || '') || String(fallbackTerm || '');
    return pt === t;
  });
}

/* ---- 签到后免二次登录的票据 ----
   签到成功时由服务端签发（只对某个 personId 有效、10 分钟内有效）。
   成员端拿到它就能直接换登录令牌，不需要再填姓名+学号、也不再走人机验证：
   走完签到校验这件事本身，就充当了一次无感人机验证。 */
function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function ticketSecret(env) {
  return String((env && (env.SIGN_KEY || env.ADMIN_KEY)) || '').trim();
}
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return b64url(new Uint8Array(sig));
}
export async function issueAttendTicket(env, personId) {
  const secret = ticketSecret(env);
  if (!secret || !personId) return '';
  const exp = Math.floor(Date.now() / 1000) + 600;
  try { return personId + '|' + exp + '|' + await hmac(secret, 'attend-login:' + personId + ':' + exp); }
  catch (e) { return ''; }
}
export async function verifyAttendTicket(env, personId, ticket) {
  const secret = ticketSecret(env);
  if (!secret) return { ok: false, error: '服务端未配置签到密钥' };
  const raw = String(ticket || '').trim();
  if (!raw) return { ok: false, error: '缺少签到凭证' };
  const parts = raw.split('|');
  if (parts.length < 3) return { ok: false, error: '签到凭证格式不对' };
  const sig = parts.pop();
  const exp = parts.pop();
  const id = parts.join('|');
  if (personId && id !== personId) return { ok: false, error: '签到凭证和人员对不上' };
  const expNum = Number(exp) || 0;
  if (!expNum || Math.floor(Date.now() / 1000) > expNum) return { ok: false, error: '签到凭证已过期，重新扫一次签到码' };
  let expect = '';
  try { expect = await hmac(secret, 'attend-login:' + id + ':' + exp); } catch (e) { return { ok: false, error: '校验失败' }; }
  if (!expect || expect.length !== sig.length) return { ok: false, error: '签到凭证无效' };
  let out = 0;
  for (let i = 0; i < expect.length; i++) out |= expect.charCodeAt(i) ^ sig.charCodeAt(i);
  if (out !== 0) return { ok: false, error: '签到凭证无效' };
  return { ok: true, id };
}

export function stamp() {
  const t = new Date(Date.now() + 8 * 3600 * 1000);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}
