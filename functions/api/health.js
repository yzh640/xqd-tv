// GET /api/health —— 部署自检：只看"有没有配好"，不返回任何口令内容
// 返回 { adminKey: 是否已设口令, db: 是否绑定数据库, r2: 是否绑定照片桶, tables: 表名, rows: 台账行数 }
import { readState } from './_lib.js';

const DEFAULT_DEPTS = {
  station: '电视台',
  wenti: '电视台 / 文体部',
  xw: '电视台 / 影讯部',
  jx: '电视台 / 影像部'
};

export async function onRequestGet({ env }) {
  const info = {
    ok: true,
    build: '20261126-430',
    adminKey: !!env.ADMIN_KEY,
    db: !!env.DB,
    r2: !!env.PHOTOS,
    turnstile: false, // 人机验证已移除，保留字段让旧版页面直接跳过
    tables: null,
    rows: null,
    stationName: null,
    depts: null,
    now: new Date().toISOString()
  };

  if (env.DB) {
    try {
      const r = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
      info.tables = (r.results || []).map(x => x.name);
    } catch (e) {
      info.tables = 'error: ' + (e && e.message ? e.message : String(e));
    }
    try {
      const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM state').first();
      info.rows = c ? c.n : null;
    } catch (e) {
      info.rows = 'error: ' + (e && e.message ? e.message : String(e));
    }
    try {
      const state = await readState(env);
      const meta = (state && state.meta) || {};
      const dm = meta.depts || {};
      const legacyOrg = String(meta.org || '').trim();
      const legacyStation = legacyOrg ? (legacyOrg.split(/[·\/]/)[0] || '').trim() : '';
      info.stationName = String((dm.station && dm.station.org) || legacyStation || DEFAULT_DEPTS.station).trim();
      info.depts = ['station', 'wenti', 'xw', 'jx'].map(id => ({
        id,
        name: id === 'station'
          ? '全台'
          : String((dm[id] && dm[id].org) || (id === 'wenti' ? legacyOrg : '') || DEFAULT_DEPTS[id]).trim()
      }));
    } catch (e) {
      info.stationName = null;
      info.depts = null;
    }
  }

  return new Response(JSON.stringify(info), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
