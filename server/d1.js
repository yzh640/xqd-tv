// 用 Node 22 自带的 SQLite 模拟 Cloudflare D1 的最小接口。
// 只实现项目里实际用到的 prepare / bind / first / all / run。
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

class LocalStatement {
  constructor(db, sql) {
    this.sql = sql;
    this.params = [];
    this.stmt = db.prepare(sql);
  }
  bind(...params) {
    this.params = params.map(v => (v === undefined ? null : v));
    return this;
  }
  first() {
    const row = this.stmt.get(...this.params);
    return row === undefined ? null : row;
  }
  all() {
    const rows = this.stmt.all(...this.params);
    return { results: rows, success: true, meta: {} };
  }
  run() {
    const r = this.stmt.run(...this.params);
    return {
      success: true,
      meta: { changes: Number(r.changes || 0), last_row_id: String(r.lastInsertRowid || '') }
    };
  }
}

export class LocalD1 {
  constructor(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec('PRAGMA foreign_keys = ON;');
  }
  prepare(sql) {
    return new LocalStatement(this.db, sql);
  }
  close() {
    try { this.db.close(); } catch (e) { }
  }
}
