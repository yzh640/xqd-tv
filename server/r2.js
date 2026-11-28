// 本地文件系统模拟 R2。key 直接映射到 data/photos 下的相对路径。
import fs from 'node:fs';
import path from 'node:path';

function safeKey(key) {
  const raw = String(key || '').replace(/\\/g, '/');
  const parts = raw.split('/').filter(Boolean);
  if (!parts.length || parts.some(p => p === '..' || p === '.')) throw new Error('非法对象 key');
  return parts.join('/');
}

export class LocalR2 {
  constructor(root) {
    this.root = path.resolve(root);
    fs.mkdirSync(this.root, { recursive: true });
  }
  file(key) {
    const rel = safeKey(key);
    const abs = path.resolve(this.root, rel);
    if (abs !== this.root && !abs.startsWith(this.root + path.sep)) throw new Error('对象路径越界');
    return abs;
  }
  async put(key, value, options = {}) {
    const file = this.file(key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = Buffer.isBuffer(value) ? value : Buffer.from(value);
    fs.writeFileSync(file, buf);
    const meta = {
      size: buf.length,
      contentType: (options.httpMetadata && options.httpMetadata.contentType) || 'application/octet-stream',
      at: new Date().toISOString()
    };
    fs.writeFileSync(file + '.meta.json', JSON.stringify(meta), 'utf8');
    return { key: safeKey(key), size: buf.length, etag: 'local-' + buf.length };
  }
  async get(key) {
    const file = this.file(key);
    if (!fs.existsSync(file)) return null;
    const buf = fs.readFileSync(file);
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(file + '.meta.json', 'utf8')); } catch (e) { }
    const ext = path.extname(file).toLowerCase();
    const byExt = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
    return {
      body: buf,
      size: buf.length,
      httpMetadata: { contentType: meta.contentType || byExt[ext] || 'application/octet-stream' },
      httpEtag: 'local-' + buf.length,
      uploaded: new Date(fs.statSync(file).mtimeMs)
    };
  }
  async delete(key) {
    const file = this.file(key);
    try { fs.unlinkSync(file); } catch (e) { }
    try { fs.unlinkSync(file + '.meta.json'); } catch (e) { }
  }
}
