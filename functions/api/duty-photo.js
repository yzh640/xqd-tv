// POST /api/duty-photo  { name, sid, token, shiftId, dataUrl } —— 值日人当天上传现场照片
// GET  /api/duty-photo?shiftId=...  —— 返回该班次的照片列表
// GET  /api/duty-photo?id=...       —— 返回照片本身
// 照片本体存 R2（绑定变量 PHOTOS），D1 只存元数据；旧数据 data 列保留兼容
// 绑定：D1 变量名 DB；R2 变量名 PHOTOS

import { checkMemberSession } from './_member.js';
import { DB_ID, json, readState, findPerson, stamp } from './_lib.js';

const MAX_PHOTOS = 3;
const MAX_BYTES = 900 * 1024;
// R2 免费额度是 10GB 存储；这里保守卡在 3GB，给后续增长留余量。
// 超过 3GB 时，从「两年前」以前的照片开始删，直到回到 3GB 以内。
// 不足两年的照片永远不会被这条规则删掉。
const MAX_TOTAL_BYTES = 3 * 1024 * 1024 * 1024;
const KEEP_YEARS = 2;
const PRUNE_BATCH = 1;
const R2_PREFIX = 'duty/';
const PHOTO_CACHE = 'private, max-age=31536000, immutable';

function todayCN() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function twoYearsAgoCN() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  d.setUTCFullYear(d.getUTCFullYear() - KEEP_YEARS);
  return d.toISOString().slice(0, 10);
}

function r2KeyFor(id) {
  return R2_PREFIX + id;
}

// 清理只删 day 早于两年前的旧照片；删到总量不超过 MAX_TOTAL_BYTES 或没有可删的为止。
// 先把 R2 对象删掉再删 D1 元数据，避免留下只占空间、没人引用的孤儿对象。
export async function pruneOldPhotos(env, maxBytes = MAX_TOTAL_BYTES) {
  try {
    let total = 0;
    const sum = await env.DB.prepare(
      'SELECT COALESCE(SUM(COALESCE(size, LENGTH(data))), 0) AS bytes FROM duty_photos'
    ).first();
    total = Number(sum && sum.bytes) || 0;
    if (total <= maxBytes) return 0;

    const cutoff = twoYearsAgoCN();
    let removed = 0;
    for (let i = 0; i < 20 && total > maxBytes; i++) {
      const old = await env.DB.prepare(
        'SELECT id, r2_key FROM duty_photos WHERE day < ? ORDER BY day ASC, at ASC, id ASC LIMIT ' + PRUNE_BATCH
      ).bind(cutoff).all();
      const row = (old && old.results && old.results[0]) || null;
      if (!row) break;

      if (row.r2_key) {
        if (!env.PHOTOS) break;
        try {
          await env.PHOTOS.delete(row.r2_key);
        } catch (e) {
          break;
        }
      }

      const del = await env.DB.prepare('DELETE FROM duty_photos WHERE id = ?').bind(row.id).run();
      if (!del.success || !del.meta || Number(del.meta.changes) < 1) break;
      removed++;

      const after = await env.DB.prepare(
        'SELECT COALESCE(SUM(COALESCE(size, LENGTH(data))), 0) AS bytes FROM duty_photos'
      ).first();
      total = Number(after && after.bytes) || 0;
    }
    return removed;
  } catch (e) {
    return 0;
  }
}

function b64bytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);
  const url = new URL(request.url);

  const id = String(url.searchParams.get('id') || '').trim();
  if (id) {
    let row;
    try {
      row = await env.DB.prepare('SELECT mime, data, r2_key FROM duty_photos WHERE id = ?').bind(id).first();
    } catch (e) {
      return json({ ok: false, error: '照片存储还没初始化' }, 500);
    }
    if (!row) return json({ ok: false, error: '照片不存在' }, 404);

    if (row.r2_key) {
      if (!env.PHOTOS) return json({ ok: false, error: '照片存储未绑定' }, 500);
      try {
        const obj = await env.PHOTOS.get(row.r2_key);
        if (!obj) return json({ ok: false, error: '照片不存在' }, 404);
        const headers = new Headers();
        headers.set('content-type', (obj.httpMetadata && obj.httpMetadata.contentType) || row.mime || 'image/jpeg');
        headers.set('cache-control', PHOTO_CACHE);
        headers.set('content-disposition', 'inline');
        if (obj.httpEtag) headers.set('etag', obj.httpEtag);
        if (obj.size != null) headers.set('content-length', String(obj.size));
        return new Response(obj.body, { headers });
      } catch (e) {
        return json({ ok: false, error: '照片读取失败' }, 500);
      }
    }

    // 兼容迁移前的旧照片：还在 D1 里的 base64
    if (!row.data) return json({ ok: false, error: '照片不存在' }, 404);
    try {
      return new Response(b64bytes(row.data), {
        headers: {
          'content-type': row.mime || 'image/jpeg',
          'cache-control': PHOTO_CACHE,
          'content-disposition': 'inline'
        }
      });
    } catch (e) {
      return json({ ok: false, error: '照片数据损坏' }, 500);
    }
  }

  const shiftId = String(url.searchParams.get('shiftId') || '').trim();
  if (!shiftId) return json({ ok: false, error: '缺少值班记录' }, 400);
  let rows;
  try {
    const res = await env.DB.prepare(
      'SELECT id, at FROM duty_photos WHERE shift_id = ? ORDER BY at ASC, id ASC'
    ).bind(shiftId).all();
    rows = (res && res.results) || [];
  } catch (e) {
    return json({ ok: false, error: '照片存储还没初始化' }, 500);
  }
  return json({ ok: true, photos: rows.map(r => ({ id: r.id, at: r.at })) });
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: '服务端未绑定数据库' }, 500);
  if (!env.PHOTOS) return json({ ok: false, error: '照片存储未绑定' }, 500);

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: '请求体不是合法 JSON' }, 400); }

  const name = String(body.name || '').trim();
  const sid = String(body.sid || '').trim();
  const token = String(body.token || '').trim();
  const shiftId = String(body.shiftId || '').trim();
  const dataUrl = String(body.dataUrl || '');
  if (!shiftId) return json({ ok: false, error: '缺少值班记录' }, 400);

  const parsed = dataUrl.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!parsed) return json({ ok: false, error: '照片格式不支持，请用相机重拍' }, 400);
  const mime = parsed[1].toLowerCase() === 'jpg' ? 'image/jpeg' : 'image/' + parsed[1].toLowerCase();
  const b64 = parsed[2];
  if (b64.length * 3 / 4 > MAX_BYTES) return json({ ok: false, error: '照片太大了，请压缩后再传' }, 400);
  try { atob(b64); } catch (e) { return json({ ok: false, error: '照片数据不完整' }, 400); }

  const state = await readState(env);
  if (!state) return json({ ok: false, error: '还没有任何数据' }, 404);

  const me = findPerson(state.people || [], name, sid, (state.meta && state.meta.term) || '');
  if (!me) return json({ ok: false, error: '名单里没有这个名字' }, 404);
  if (me.miss) return json({ ok: false, error: me.miss === 'sid' ? '姓名和学号对不上' : '名单里没有这个名字' }, 400);
  if (me.active === false) return json({ ok: false, error: '这个账号已停用' }, 403);

  const auth = await checkMemberSession(env, me, token);
  if (!auth.ok) return json({ ok: false, error: auth.error, kicked: true }, auth.status);

  let shift = null;
  ((state.duty && state.duty.weeks) || []).forEach(w => {
    (w.shifts || []).forEach(s => {
      if (!shift && s.id === shiftId) shift = s;
    });
  });
  if (!shift) return json({ ok: false, error: '找不到这条值班记录' }, 404);
  if (shift.personId !== me.id) return json({ ok: false, error: '这一天不是你的班' }, 403);
  if (shift.date !== todayCN()) return json({ ok: false, error: '只有值日当天才能拍照上传' }, 400);
  if (shift.done && shift.done.confirmed) return json({ ok: false, error: '管理员已确认，不能再改了' }, 400);

  const id = 'dp_' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36));
  const key = r2KeyFor(id);
  const at = stamp();
  const bytes = b64bytes(b64);

  try {
    await env.PHOTOS.put(key, bytes, {
      httpMetadata: { contentType: mime, cacheControl: PHOTO_CACHE },
      customMetadata: { shiftId: shiftId, day: shift.date }
    });
  } catch (e) {
    return json({ ok: false, error: '照片上传失败，请重试' }, 500);
  }

  // 计数与插入放在同一条语句里，避免并发上传时两张请求都看到「还差一张」而超过 3 张。
  let ins;
  try {
    ins = await env.DB.prepare(
      'INSERT INTO duty_photos (id, shift_id, person_id, day, mime, data, r2_key, size, at) ' +
      'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? ' +
      'WHERE (SELECT COUNT(*) FROM duty_photos WHERE shift_id = ?) < ?'
    ).bind(id, shiftId, me.id, shift.date, mime, '', key, bytes.length, at, shiftId, MAX_PHOTOS).run();
  } catch (e) {
    try { await env.PHOTOS.delete(key); } catch (e2) {}
    return json({ ok: false, error: '照片记录写入失败' }, 500);
  }

  if (!ins.success || !ins.meta || Number(ins.meta.changes) < 1) {
    try { await env.PHOTOS.delete(key); } catch (e2) {}
    return json({ ok: false, error: '这一班最多上传 3 张照片' }, 400);
  }

  // 上传成功后顺手清理超过 3GB 的、两年前的旧照片；清理失败不影响这次上传。
  await pruneOldPhotos(env);

  return json({ ok: true, id: id, at: at });
}
