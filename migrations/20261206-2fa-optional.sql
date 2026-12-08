-- 2FA 分级：普通用户可跳过，管理员强制。
-- 已存在的库执行一次即可；新库由 schema.sql 直接建好此列。
-- 注意：D1/SQLite 的 ALTER TABLE ADD COLUMN 没有 IF NOT EXISTS，重复执行会报错。
ALTER TABLE users ADD COLUMN totp_skipped_at INTEGER;
