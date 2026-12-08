#!/usr/bin/env node
/**
 * Local domain request runner.
 *
 * Runs on your own machine/NAS, holds the Cloudflare API token locally (cf_token.txt), and
 * polls the panel's D1 domain_requests queue. It never exposes the token to
 * the Worker or to the internet.
 *
 * Start with systemd:
 *   systemctl enable --now mail-panel-runner
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const tokenFile = process.env.CF_TOKEN_FILE || path.resolve(root, 'cf_token.txt');
const wranglerFile = path.resolve(root, 'wrangler.toml');
const intervalMs = Number(process.env.RUNNER_INTERVAL_MS || 5000);

function readConfig() {
  const s = fs.readFileSync(wranglerFile, 'utf8');
  const db = s.match(/database_id\s*=\s*"([^"]+)"/)?.[1];
  const account = s.match(/CF_ACCOUNT_ID\s*=\s*"([^"]+)"/)?.[1] || '';
  return { db, account };
}
const cfg = readConfig();
if (!cfg.db) throw new Error('wrangler.toml 中找不到 database_id');

function readToken() {
  const raw = fs.readFileSync(tokenFile, 'utf8');
  const m = raw.match(/(?<![A-Za-z0-9_.\-])[A-Za-z0-9_.\-]{40,}(?![A-Za-z0-9_.\-])/);
  if (!m) throw new Error('cf_token.txt 中找不到 Token');
  return m[0];
}
const token = readToken();

// CF_ACCOUNT_ID 没填时，用 Token 自己查一次 /accounts（与 domain-admin.mjs 一致）。
let accountId = cfg.account;
async function getAccountId() {
  if (accountId) return accountId;
  const res = await fetch('https://api.cloudflare.com/client/v4/accounts?per_page=50', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error((data?.errors || []).map((e) => e.message).join('；') || `查询 Cloudflare 账号失败（HTTP ${res.status}）`);
  }
  const accounts = data.result || [];
  if (!accounts.length) throw new Error('Token 没有可访问的 Cloudflare 账号');
  accountId = accounts[0].id;
  return accountId;
}

async function d1(sql, params = []) {
  const acct = await getAccountId();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/d1/database/${cfg.db}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error((data?.errors || []).map((e) => e.message).join('；') || `D1 HTTP ${res.status}`);
  }
  return data.result?.[0]?.results || [];
}

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function heartbeat() {
  const now = Math.floor(Date.now() / 1000);
  await d1(
    `INSERT INTO settings (key, value) VALUES ('runner_last_seen', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [String(now)],
  );
  await d1(
    `INSERT INTO settings (key, value) VALUES ('runner_host', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [os.hostname()],
  );
}

async function maybeCleanup() {
  const now = Math.floor(Date.now() / 1000);
  const last = await d1("SELECT value FROM settings WHERE key = 'last_cleanup'");
  if (last[0] && now - Number(last[0].value) < 86400) return;
  const ret = await d1("SELECT value FROM settings WHERE key = 'retention_days'");
  const days = Math.max(1, Number(ret[0]?.value) || 90);
  const cutoff = now - days * 86400;
  await d1('DELETE FROM messages WHERE received_at < ?', [cutoff]);
  await d1('DELETE FROM sessions WHERE expires_at < ?', [now]);
  await d1('DELETE FROM login_attempts WHERE created_at < ?', [now - 7 * 86400]);
  await d1('DELETE FROM audit_log WHERE created_at < ?', [now - 180 * 86400]);
  await d1("INSERT INTO settings (key, value) VALUES ('last_cleanup', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [String(now)]);
  log(`cleanup done (retention ${days} days)`);
}

function runCli(action, domain) {
  return new Promise((resolve) => {
    const args = [path.join(root, 'scripts', 'domain-admin.mjs'), action, domain, '--json'];
    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, CF_TOKEN_FILE: tokenFile },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, 180000);
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out: out.slice(-6000), err: err.slice(-3000) });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(e) });
    });
  });
}

// 从输出里取最后一行「能 JSON.parse 且 v === 1」的对象；取不到返回 null。
// 旧版脚本 / 进程崩溃时返回 null，调用方退回中文文本，绝不写坏值。
function pickJson(...chunks) {
  for (const chunk of chunks) {
    const lines = String(chunk || '').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (!line.startsWith('{') || !line.endsWith('}')) continue;
      try {
        const obj = JSON.parse(line);
        if (obj && typeof obj === 'object' && obj.v === 1) return obj;
      } catch { /* 不是 JSON，继续往上找 */ }
    }
  }
  return null;
}

async function processOnce() {
  const rows = await d1(
    "SELECT id, action, domain FROM domain_requests WHERE status = 'pending' ORDER BY created_at LIMIT 3",
  );
  for (const req of rows) {
    const now = Math.floor(Date.now() / 1000);
    await d1(
      "UPDATE domain_requests SET status = 'running', updated_at = ? WHERE id = ? AND status = 'pending'",
      [now, req.id],
    );
    log(`running ${req.action} ${req.domain} (${req.id})`);
    const result = await runCli(req.action, req.domain);
    const parsed = pickJson(result.out, result.err);
    // 退出码为准；若脚本明确回了 ok:false，也算失败
    const ok = result.code === 0 && parsed?.ok !== false;
    const message = parsed
      ? JSON.stringify(parsed)
      : (ok ? result.out : `${result.out}\n${result.err}`).trim().slice(-4000) || (ok ? '完成' : `退出码 ${result.code}`);
    await d1(
      "UPDATE domain_requests SET status = ?, message = ?, updated_at = ? WHERE id = ?",
      [ok ? 'done' : 'error', message, Math.floor(Date.now() / 1000), req.id],
    );
    const hint = parsed
      ? `${parsed.status ? ` status=${parsed.status}` : ''}${parsed.error_code ? ` code=${parsed.error_code}` : ''}`
      : ' (text)';
    log(`${ok ? 'done' : 'error'} ${req.action} ${req.domain}${hint}`);
  }
}

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { stopping = true; log('stopping'); });
}

log(`mail-panel runner started; token file ${tokenFile}`);
while (!stopping) {
  try {
    await heartbeat();
    await maybeCleanup();
    await processOnce();
  } catch (e) {
    log('loop error:', e.message);
  }
  await new Promise((r) => setTimeout(r, intervalMs));
}
log('runner stopped');
