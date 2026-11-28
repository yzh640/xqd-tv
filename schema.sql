-- 文体部工作台 · 云端版建表脚本
-- 用法：npx wrangler@latest d1 execute wtb-desk --remote --file=schema.sql

-- 整份台账（一个部门一条记录，id 固定为 main）
CREATE TABLE IF NOT EXISTS state (
  id TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 成员端单设备登录：每人只保留一个有效令牌
CREATE TABLE IF NOT EXISTS member_sessions (
  person_id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  at TEXT NOT NULL
);

-- 管理员设备会话：每个登录设备一条，最多 8 条
CREATE TABLE IF NOT EXISTS admin_sessions (
  token TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  at TEXT NOT NULL,
  expires_at TEXT,
  device_label TEXT
);

-- 值日现场照片：照片本体存 R2，D1 只留元数据与旧数据的兼容列
CREATE TABLE IF NOT EXISTS duty_photos (
  id TEXT PRIMARY KEY,
  shift_id TEXT NOT NULL,
  person_id TEXT NOT NULL,
  day TEXT NOT NULL,
  mime TEXT NOT NULL,
  data TEXT NOT NULL,
  at TEXT NOT NULL,
  r2_key TEXT,
  size INTEGER
);

CREATE INDEX IF NOT EXISTS idx_duty_photos_shift
  ON duty_photos (shift_id, at);

-- 照片超过 3GB 时按日期清理两年前的旧照片
CREATE INDEX IF NOT EXISTS idx_duty_photos_day
  ON duty_photos (day, at);
