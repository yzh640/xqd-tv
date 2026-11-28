// 文体部工作台 · NAS / 本地运行入口
// 复用 Cloudflare Functions 的业务代码，只把 D1 和 R2 换成 Node 本地实现。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LocalD1 } from './d1.js';
import { LocalR2 } from './r2.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const FUNCTIONS_DIR = path.join(ROOT, 'functions', 'api');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const DB_FILE = path.join(DATA_DIR, 'xqd-tv.sqlite');
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const PORT = Number(process.env.PORT || 8080);

const APIS = new Set([
  'admin', 'state', 'member', 'meet', 'sign', 'leave', 'enroll', 'poll',
  'report', 'swap', 'duty', 'duty-photo', 'import', 'health'
]);
const MODULE_CACHE = new Map();

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
}

function initializeDatabase(db) {
  if (!fs.existsSync(DB_FILE)) {
    // 空库也要能启动：执行 schema.sql 建表。
    const schema = fs.readFileSync(path.join(ROOT, 'schema.sql'), 'utf8');
    db.db.exec(schema);
    console.log('已创建空数据库；请把导出的 state 数据导入，或从已有 data/xqd-tv.sqlite 启动。');
  }
}

function loadAdminKey() {
  const fromEnv = String(process.env.ADMIN_KEY || '').trim();
  if (fromEnv) return fromEnv;
  const keyFile = path.join(DATA_DIR, 'admin_key.txt');
  if (fs.existsSync(keyFile)) return fs.readFileSync(keyFile, 'utf8').trim();
  const generated = crypto.randomBytes(9).toString('base64url').slice(0, 12);
  fs.writeFileSync(keyFile, generated + '\n', { mode: 0o600 });
  console.log('首次启动已生成管理员口令，保存在 ' + keyFile);
  console.log('管理员口令：' + generated);
  return generated;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
};

function staticPath(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch (e) { return null; }
  if (decoded === '/') decoded = '/index.html';
  const aliases = {
    '/admin': '/admin.html',
    '/login': '/login.html',
    '/sign': '/sign.html',
    '/privacy': '/privacy.html',
    '/m': '/m.html'
  };
  if (aliases[decoded]) decoded = aliases[decoded];
  const abs = path.resolve(PUBLIC_DIR, '.' + decoded);
  if (abs !== PUBLIC_DIR && !abs.startsWith(PUBLIC_DIR + path.sep)) return null;
  return abs;
}

function sendFile(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    'content-type': type,
    'cache-control': ext === '.html' ? 'no-store' : 'public, max-age=3600'
  });
  res.end(body);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function responseToNode(res, response) {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    res.setHeader(key, value);
  });
  return response.arrayBuffer().then(buf => {
    res.end(Buffer.from(buf));
  });
}

ensureDataDir();
const db = new LocalD1(DB_FILE);
initializeDatabase(db);
const photos = new LocalR2(PHOTO_DIR);
const adminKey = loadAdminKey();

const env = {
  DB: db,
  PHOTOS: photos,
  ADMIN_KEY: adminKey,
  LOCAL_MODE: '1',
  ALLOW_NO_TURNSTILE: process.env.ALLOW_NO_TURNSTILE || '1',
  ...(process.env.TURNSTILE_SECRET ? { TURNSTILE_SECRET: process.env.TURNSTILE_SECRET } : {})
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      const name = pathname.slice(5).replace(/^\//, '').split('/')[0];
      if (!APIS.has(name)) {
        res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '接口不存在' }));
        return;
      }
      const handlerName = 'onRequest' + req.method.charAt(0) + req.method.slice(1).toLowerCase();
      let mod = MODULE_CACHE.get(name);
      if (!mod) {
        // 进程内缓存模块；不要用带时间戳的 URL 每次重导入，否则长跑会把
        // 每个请求的模块实例都留在内存里，最终把 NAS 内存耗尽。
        mod = await import(pathToFileURL(path.join(FUNCTIONS_DIR, name + '.js')).href);
        MODULE_CACHE.set(name, mod);
      }
      const handler = mod[handlerName];
      if (typeof handler !== 'function') {
        res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: '方法不支持' }));
        return;
      }
      const body = (req.method === 'GET' || req.method === 'HEAD') ? undefined : await readBody(req);
      const headers = new Headers();
      Object.keys(req.headers).forEach(k => {
        const v = req.headers[k];
        if (Array.isArray(v)) v.forEach(x => headers.append(k, x));
        else if (v !== undefined) headers.set(k, String(v));
      });
      const request = new Request(url.toString(), {
        method: req.method,
        headers,
        body: body && body.length ? body : undefined
      });
      const response = await handler({ request, env });
      await responseToNode(res, response);
      return;
    }

    const file = staticPath(pathname);
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    sendFile(res, file);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    }
    res.end(JSON.stringify({ ok: false, error: '服务端异常：' + (e && e.message ? e.message : String(e)) }));
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`文体部工作台已启动：http://0.0.0.0:${PORT}`);
  console.log(`数据目录：${DATA_DIR}`);
});
