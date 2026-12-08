#!/usr/bin/env node
/**
 * Create the first admin user (or reset an existing user's password).
 *
 * Usage:
 *   node scripts/create-admin.mjs --email you@example.com --name "Admin" [--password "..." ] [--remote|--local]
 *
 * Without --remote/--local it only prints the SQL. With --remote it runs:
 *   npx wrangler d1 execute mail_panel --remote --file=<temp.sql>
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
function arg(name, fallback = '') {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  return args[i + 1] ?? fallback;
}
const email = String(arg('email', '')).trim().toLowerCase();
const name = String(arg('name', 'Admin')).trim() || 'Admin';
const password = String(arg('password', '')) || generatePassword(18);
const mode = args.includes('--remote') ? 'remote' : args.includes('--local') ? 'local' : 'print';
const iterations = Number(arg('iterations', '12000')) || 12000;

if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
  console.error('请提供合法的 --email');
  process.exit(1);
}
if (password.length < 12) {
  console.error('密码至少 12 位');
  process.exit(1);
}

function generatePassword(length) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  const bytes = crypto.randomBytes(length);
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${out.slice(0, length - 2)}7a`;
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

const salt = b64url(crypto.randomBytes(16));
const hash = b64url(crypto.pbkdf2Sync(password, Buffer.from(salt, 'base64url'), iterations, 32, 'sha256'));
const id = b64url(crypto.randomBytes(12));
const now = Math.floor(Date.now() / 1000);
const esc = (s) => String(s).replace(/'/g, "''");

const sql = `INSERT INTO users (id, email, name, role, password_hash, password_salt, password_iter, created_at)
VALUES ('${esc(id)}', '${esc(email)}', '${esc(name)}', 'admin', '${esc(hash)}', '${esc(salt)}', ${iterations}, ${now})
ON CONFLICT(email) DO UPDATE SET
  name = excluded.name,
  role = 'admin',
  password_hash = excluded.password_hash,
  password_salt = excluded.password_salt,
  password_iter = excluded.password_iter,
  totp_enabled = 0,
  totp_secret = NULL,
  totp_last_step = 0,
  totp_skipped_at = NULL,
  disabled = 0;

-- 重置凭据后让旧会话立即失效
DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email = '${esc(email)}');
`;

console.log(`邮箱: ${email}`);
console.log(`密码: ${password}`);
console.log(`角色: admin`);
console.log('');

if (mode === 'print') {
  console.log('--- SQL ---');
  console.log(sql);
  console.log('--- 运行方式 ---');
  console.log('npx wrangler d1 execute mail_panel --remote --file=admin.sql');
  process.exit(0);
}

const tmp = path.join(os.tmpdir(), `mail-panel-admin-${Date.now()}.sql`);
fs.writeFileSync(tmp, sql, { mode: 0o600 });
const cmd = ['wrangler', 'd1', 'execute', 'mail_panel', mode === 'remote' ? '--remote' : '--local', '--file', tmp];
const res = spawnSync('npx', cmd, { stdio: 'inherit', cwd: process.cwd() });
fs.unlinkSync(tmp);
if (res.status !== 0) {
  console.error('执行 wrangler 失败，请检查上面的输出。');
  process.exit(res.status || 1);
}
console.log('\n管理员已创建/更新。首次登录后必须绑定 TOTP 二级认证。');
