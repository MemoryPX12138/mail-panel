#!/usr/bin/env node
/**
 * Seed the LOCAL D1 database with demo data for UI/beautification work.
 *
 * Only touches the local preview DB (wrangler d1 --local). Never use --remote.
 *
 *   node scripts/seed-demo.mjs
 *
 * Re-running is safe: it clears demo rows (domains/messages/requests/users
 * except the admin) and re-inserts a fixed dataset.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const ADMIN_EMAIL = 'admin@test.local';
const ADMIN_PASSWORD = 'PreviewMail2026!';
const USER_EMAIL = 'user@test.local';
const USER_PASSWORD = 'PreviewUser2026!';

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

// Same algorithm as src/auth.js (PBKDF2-SHA256, 12000 iterations, 32 bytes).
function hashPassword(password, iterations = 12000) {
  const salt = b64url(crypto.randomBytes(16));
  const hash = b64url(crypto.pbkdf2Sync(password, Buffer.from(salt, 'base64url'), iterations, 32, 'sha256'));
  return { hash, salt, iterations };
}

const now = () => Math.floor(Date.now() / 1000);
const esc = (v) => (v == null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
const escJson = (v) => esc(JSON.stringify(v));

const t = now();

const domains = [
  { id: 'dom_brand', zone_id: 'zone_brand', name: 'brandmail.com', status: 'ready', catch_all: 1 },
  { id: 'dom_shop', zone_id: 'zone_shop', name: 'shopmail.net', status: 'ready', catch_all: 1 },
  { id: 'dom_dev', zone_id: 'zone_dev', name: 'devmail.io', status: 'pending', catch_all: 0 },
];

const messages = [
  {
    id: 'msg_01', domain_id: 'dom_brand', rcpt: 'openai-7f3k2@brandmail.com',
    from: 'OpenAI <noreply@tm.openai.com>', subject: 'Your OpenAI verification code',
    code: '482913', age: 60 * 3,
    text: 'Hi there,\n\nYour verification code is 482913. It will expire in 10 minutes.\n\nIf you did not request this code, you can safely ignore this email.\n\n— The OpenAI Team',
    html: '<div style="font-family:sans-serif"><h2>Verify your email</h2><p>Your verification code is <b>482913</b>. It expires in 10 minutes.</p><p style="color:#888">If you did not request this code, ignore this email.</p></div>',
    links: ['https://platform.openai.com/verify?token=abc123'],
    size: 9821,
  },
  {
    id: 'msg_02', domain_id: 'dom_shop', rcpt: 'gh-9x2m1@shopmail.net',
    from: 'GitHub <noreply@github.com>', subject: '[GitHub] Please verify your device',
    code: '918273', age: 60 * 47,
    text: 'Hey there,\n\nA sign in attempt requires further verification because we did not recognize your device.\n\nYour one-time code is: 918273\n\nThanks,\nThe GitHub Team',
    html: '',
    links: ['https://github.com/settings/sessions'],
    size: 6440,
  },
  {
    id: 'msg_03', domain_id: 'dom_brand', rcpt: 'reg-a1b2c3@brandmail.com',
    from: 'Steam Support <noreply@steampowered.com>', subject: 'Steam 帐户验证码',
    code: 'K7QM9P', age: 60 * 60 * 5,
    text: '您好：\n\n您的 Steam 令牌验证码为 K7QM9P，请在 5 分钟内使用。\n\n如果您没有请求此验证码，请忽略此邮件。',
    html: '',
    links: [],
    size: 5120,
  },
  {
    id: 'msg_04', domain_id: 'dom_shop', rcpt: 'paypal-q8w7e6@shopmail.net',
    from: 'PayPal <service@paypal.com>', subject: 'Confirm your email address',
    code: '123456', age: 60 * 60 * 26,
    text: 'Hello,\n\nPlease confirm your email address to activate your PayPal account.\n\nConfirmation code: 123456\n\nThis code expires in 24 hours.',
    html: '<html><body><p>Hello,</p><p>Please confirm your email address.</p><p>Confirmation code: <strong>123456</strong></p><p>This code expires in 24 hours.</p></body></html>',
    links: ['https://www.paypal.com/confirm?code=123456', 'https://www.paypal.com/help'],
    size: 15320,
  },
  {
    id: 'msg_05', domain_id: 'dom_brand', rcpt: 'newsletter@brandmail.com',
    from: 'Hacker News <digest@mail.ycombinator.com>', subject: 'Weekly digest: 30 stories',
    code: null, age: 60 * 60 * 50,
    text: 'This week on Hacker News:\n\n1. Show HN: I built a mail panel\n2. Ask HN: How do you handle verification codes?\n3. ...',
    html: '',
    links: ['https://news.ycombinator.com/item?id=1'],
    size: 24100,
  },
  {
    id: 'msg_06', domain_id: 'dom_shop', rcpt: 'no-reply-test@shopmail.net',
    from: 'Cloudflare <noreply@notify.cloudflare.com>', subject: 'Your zone is now active',
    code: null, age: 60 * 60 * 72,
    text: 'Your website is now active on Cloudflare.\n\nYou can now enable Email Routing, Workers and more.',
    html: '<p>Your website is now <b>active</b> on Cloudflare.</p>',
    links: ['https://dash.cloudflare.com/'],
    size: 8100,
  },
  {
    id: 'msg_07', domain_id: 'dom_brand', rcpt: 'x9q2@brandmail.com',
    from: 'Discord <noreply@discord.com>', subject: 'Your Discord verification code',
    code: 'A4F2G9', age: 60 * 60 * 96,
    text: 'Hey,\n\nYour verification code is A4F2G9\n\nThis code will expire in 10 minutes.',
    html: '',
    links: [],
    size: 4520,
  },
];

const users = [
  { id: 'usr_admin', email: ADMIN_EMAIL, name: '预览管理员', role: 'admin', password: ADMIN_PASSWORD },
  { id: 'usr_user', email: USER_EMAIL, name: '预览用户', role: 'user', password: USER_PASSWORD },
];

const statements = [];
statements.push('DELETE FROM messages;');
statements.push('DELETE FROM domain_requests;');
statements.push('DELETE FROM user_addresses;');
statements.push('DELETE FROM user_domains;');
statements.push('DELETE FROM sessions;');
statements.push('DELETE FROM recovery_codes;');
statements.push('DELETE FROM audit_log;');
statements.push('DELETE FROM login_attempts;');
statements.push('DELETE FROM domains;');
statements.push(`DELETE FROM users WHERE email NOT IN (${esc(ADMIN_EMAIL)}, ${esc(USER_EMAIL)});`);

for (const d of domains) {
  statements.push(
    `INSERT OR REPLACE INTO domains (id, zone_id, name, status, catch_all, nameservers, created_at, last_checked_at, last_error)
     VALUES (${esc(d.id)}, ${esc(d.zone_id)}, ${esc(d.name)}, ${esc(d.status)}, ${d.catch_all},
             ${escJson(['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'])}, ${t - 86400 * 30}, ${t - 300},
             ${d.status === 'pending' ? esc('等待域名注册商修改 NS 生效') : 'NULL'});`,
  );
}

for (const u of users) {
  const { hash, salt, iterations } = hashPassword(u.password);
  statements.push(
    `INSERT INTO users (id, email, name, role, password_hash, password_salt, password_iter, totp_enabled, created_at, last_login_at)
     VALUES (${esc(u.id)}, ${esc(u.email)}, ${esc(u.name)}, ${esc(u.role)}, ${esc(hash)}, ${esc(salt)}, ${iterations}, 0,
             ${t - 86400 * 20}, ${t - 3600})
     ON CONFLICT(email) DO UPDATE SET name = excluded.name, role = excluded.role,
       password_hash = excluded.password_hash, password_salt = excluded.password_salt,
       password_iter = excluded.password_iter, totp_enabled = 0, totp_secret = NULL,
       totp_skipped_at = NULL, disabled = 0;`,
  );
}

// Demo user: grant on one whole domain + a prefix rule on the other, to show the permission view.
statements.push(`INSERT INTO user_domains (user_id, domain_id) VALUES ('usr_user', 'dom_shop');`);
statements.push(
  `INSERT INTO user_addresses (id, user_id, domain_id, pattern, pattern_display, created_at)
   VALUES ('addr_demo', 'usr_user', 'dom_brand', 'reg-%', 'reg-*', ${t - 86400 * 5});`,
);

for (const m of messages) {
  statements.push(
    `INSERT INTO messages (id, domain_id, rcpt, mail_from, subject, code, text_body, html_body, links, raw_size, message_id, received_at)
     VALUES (${esc(m.id)}, ${esc(m.domain_id)}, ${esc(m.rcpt)}, ${esc(m.from)}, ${esc(m.subject)},
             ${m.code ? esc(m.code) : 'NULL'}, ${esc(m.text)}, ${esc(m.html)}, ${escJson(m.links)},
             ${m.size}, ${esc(`<${m.id}@demo.local>`)}, ${t - m.age});`,
  );
}

const requests = [
  { id: 'req_done', action: 'refresh', domain: 'brandmail.com', status: 'done', age: 60 * 12,
    message: '域名: brandmail.com\n状态: ready\ncatch-all: 开\nNS: ada.ns.cloudflare.com, bob.ns.cloudflare.com' },
  { id: 'req_err', action: 'cleanup-mx', domain: 'shopmail.net', status: 'error', age: 60 * 40,
    message: '错误: Invalid Input: must be a subdomains of shopmail.net' },
  { id: 'req_run', action: 'add', domain: 'devmail.io', status: 'running', age: 30, message: null },
];
for (const r of requests) {
  statements.push(
    `INSERT INTO domain_requests (id, action, domain, status, message, created_at, updated_at, created_by)
     VALUES (${esc(r.id)}, ${esc(r.action)}, ${esc(r.domain)}, ${esc(r.status)}, ${r.message ? esc(r.message) : 'NULL'},
             ${t - r.age}, ${t - r.age + 5}, 'usr_admin');`,
  );
}

const audit = [
  ['login.success', '{"email":"admin@test.local"}', 120],
  ['2fa.enabled', '{}', 600],
  ['domain.request', '{"action":"refresh","domain":"brandmail.com"}', 720],
  ['domain.refresh', '{"name":"brandmail.com","status":"ready"}', 725],
  ['user.create', '{"email":"user@test.local","role":"user"}', 3600],
  ['user.grants', '{"userId":"usr_user","domains":1,"addresses":1}', 3500],
  ['message.delete', '{"id":"msg_old","rcpt":"old@brandmail.com"}', 9000],
];
audit.forEach(([action, detail, age], i) => {
  statements.push(
    `INSERT INTO audit_log (id, user_id, action, detail, ip, created_at)
     VALUES ('aud_${i}', 'usr_admin', ${esc(action)}, ${esc(detail)}, '203.0.113.10', ${t - age});`,
  );
});

statements.push(`INSERT INTO settings (key, value) VALUES ('panel_name', '邮件收件箱') ON CONFLICT(key) DO UPDATE SET value = excluded.value;`);
statements.push(`INSERT INTO settings (key, value) VALUES ('retention_days', '90') ON CONFLICT(key) DO UPDATE SET value = excluded.value;`);
statements.push(`INSERT INTO settings (key, value) VALUES ('last_cleanup', '${t - 3600}') ON CONFLICT(key) DO UPDATE SET value = excluded.value;`);

const sqlFile = path.join(root, '.demo-seed.sql');
fs.writeFileSync(sqlFile, statements.join('\n'), { mode: 0o600 });

const res = spawnSync('npx', ['wrangler', 'd1', 'execute', 'mail_panel', '--local', '--file', sqlFile], {
  cwd: root,
  stdio: 'inherit',
});
fs.unlinkSync(sqlFile);

if (res.status !== 0) {
  console.error('seed failed');
  process.exit(res.status || 1);
}

console.log('');
console.log('本地演示数据已写入（仅 local D1）');
console.log(`管理员: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
console.log(`普通用户: ${USER_EMAIL} / ${USER_PASSWORD}`);
console.log(`域名: ${domains.map((d) => d.name).join(', ')}`);
console.log(`邮件: ${messages.length} 封`);
