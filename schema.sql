-- Mail panel schema (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',          -- admin | user
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_iter INTEGER NOT NULL DEFAULT 12000,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_last_step INTEGER NOT NULL DEFAULT 0,
  totp_skipped_at INTEGER,                    -- Unix 秒；NULL = 没跳过（需要提示绑定）/ 已启用 2FA 后清空
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  csrf TEXT NOT NULL,
  totp_pending TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT,
  ua TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_recovery_user ON recovery_codes(user_id);

CREATE TABLE IF NOT EXISTS domains (
  id TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',     -- pending | ready | misconfigured | disabled
  catch_all INTEGER NOT NULL DEFAULT 0,
  nameservers TEXT,
  created_at INTEGER NOT NULL,
  added_by TEXT,
  last_checked_at INTEGER,
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS user_domains (
  user_id TEXT NOT NULL,
  domain_id TEXT NOT NULL,
  PRIMARY KEY (user_id, domain_id)
);

CREATE TABLE IF NOT EXISTS user_addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  domain_id TEXT NOT NULL,
  pattern TEXT NOT NULL,                      -- SQL LIKE pattern, escaped (e.g. foo%, foo\_bar)
  pattern_display TEXT NOT NULL DEFAULT '',   -- human readable (e.g. foo*, foo_bar)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_useraddr_user ON user_addresses(user_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  domain_id TEXT NOT NULL,
  rcpt TEXT NOT NULL,
  mail_from TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  code TEXT,
  text_body TEXT,
  html_body TEXT,
  links TEXT,
  raw_size INTEGER NOT NULL DEFAULT 0,
  message_id TEXT,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_domain_time ON messages(domain_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_rcpt ON messages(rcpt, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_time ON messages(received_at);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(created_at DESC);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT,
  ip TEXT,
  success INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_time ON login_attempts(created_at);


CREATE TABLE IF NOT EXISTS domain_requests (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,                    -- add | refresh | cleanup-mx | disable
  domain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | running | done | error
  message TEXT,
  result TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_domain_requests_status ON domain_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_domain_requests_domain ON domain_requests(domain, created_at DESC);
