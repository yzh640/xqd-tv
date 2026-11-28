// GET /api/cold?term=2024  —— 读一个已经归档的学年（只读）
// 鉴权：x-admin-token（后台会话）或 x-admin-key（口令直连）
// 数据来自 R2 的 state/term-<学年>.json，不碰主行。

import { json } from './_lib.js';
import { readColdTerm, curTermNow } from './_cold.js';

const APP_BUILD = '20261126-385';

function normKey(v) { return String(v || '').replace(/\s+/g, '').toLowerCase(); }

async function authorized(request, env) {
  const token = String(request.headers.get('x-admin-token') || '').trim();
  if (token) {
    try {
      const row = await env.DB.prepare('SELECT token, expires_at FROM admin_sessions WHERE token = ?').bind(token).first();
      if (!row) return false;
      const exp = Date.parse(String(row.expires_at || ''));
      if (Number.isFinite(exp) && Date.now() > exp + 10000) return false;
      return true;
    } catch (e) { return false; }
  }
  const key = String(request.headers.get('x-admin-key') || '');
  if (!key) return false;
  return normKey(key) === normKey(env.ADMIN_KEY);
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定 D1' }, 500);
  if (!env.PHOTOS) return json({ ok: false, error: '服务端未绑定 R2，读不到归档学年' }, 500);
  if (!(await authorized(request, env))) return json({ ok: false, error: 'unauthorized' }, 401);

  const url = new URL(request.url);
  const term = String(url.searchParams.get('term') || '').trim();
  if (!/^20\d\d$/.test(term)) return json({ ok: false, error: 'term 参数应为四位学年，例如 2024' }, 400);

  const pack = await readColdTerm(env, term);
  if (!pack) return json({ ok: false, error: '没有找到 ' + term + ' 学年的归档，可能还没归档或键名不对' }, 404);
  return json({ ok: true, build: APP_BUILD, term, currentTerm: curTermNow(), cold: pack });
}
