#!/usr/bin/env node
/**
 * Local-only domain administration for the mail panel.
 *
 * The Cloudflare API token is read from cf_token.txt (repo root, git-ignored) and never sent to the
 * Worker or stored in Cloudflare. This script talks to the Cloudflare API and
 * to the panel's D1 database directly.
 *
 * Usage:
 *   node scripts/domain-admin.mjs list
 *   node scripts/domain-admin.mjs add example.com
 *   node scripts/domain-admin.mjs refresh example.com
 *   node scripts/domain-admin.mjs cleanup-mx example.com
 *   node scripts/domain-admin.mjs disable example.com
 *   node scripts/domain-admin.mjs rules example.net
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const tokenFile = process.env.CF_TOKEN_FILE || path.resolve(root, 'cf_token.txt');
const wranglerFile = path.resolve(root, 'wrangler.toml');

// --json 只在 runner 调用时出现；人工在终端跑不带它，输出与旧版完全一致。
const JSON_MODE = process.argv.includes('--json');

// 位置参数（剔除 --json，允许它出现在命令前后任意位置）
function cliArgs() {
  return process.argv.slice(2).filter((a) => a !== '--json');
}

// 带结构化错误码的 Error：message 保持原中文，供人工模式输出。
// 注意用 ownAdminError 标记，避免把 Node/undici 自带的 err.code（如 ENOENT）当成业务 code。
function fail(code, params, message) {
  const err = new Error(message);
  err.ownAdminError = true;
  err.code = code;
  err.params = params;
  return err;
}

// 失败 JSON：error_code / error_params 给不出时省略（JSON.stringify 会丢掉 undefined）
function failurePayload(e) {
  const positional = cliArgs();
  const payload = {
    v: 1,
    ok: false,
    domain: String(positional[1] || '').trim().toLowerCase(),
  };
  if (e?.ownAdminError && e.code) payload.error_code = e.code;
  if (e?.ownAdminError && e.params) payload.error_params = e.params;
  payload.message = e?.message ? String(e.message) : String(e);
  return payload;
}

function readToken() {
  const raw = fs.readFileSync(tokenFile, 'utf8');
  const m = raw.match(/(?<![A-Za-z0-9_.\-])[A-Za-z0-9_.\-]{40,}(?![A-Za-z0-9_.\-])/);
  if (!m) throw new Error('cf_token.txt 中找不到 Cloudflare API Token');
  return m[0];
}

function readConfig() {
  const s = fs.readFileSync(wranglerFile, 'utf8');
  const db = s.match(/database_id\s*=\s*"([^"]+)"/)?.[1];
  const worker = s.match(/WORKER_NAME\s*=\s*"([^"]+)"/)?.[1] || 'mail-panel';
  const account = s.match(/CF_ACCOUNT_ID\s*=\s*"([^"]+)"/)?.[1] || '';
  return { db, worker, account };
}

let token;
let cfg;
try {
  token = readToken();
  cfg = readConfig();
  if (!cfg.db) throw new Error('wrangler.toml 中找不到 database_id');
} catch (e) {
  // 人工模式下重新抛出，表现为和以前一样的未捕获错误 + 退出码 1
  if (JSON_MODE) {
    console.log(JSON.stringify(failurePayload(e)));
    process.exit(1);
  }
  throw e;
}
const base = 'https://api.cloudflare.com/client/v4';

async function cf(pathname, { method = 'GET', body } = {}) {
  const res = await fetch(base + pathname, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok || !data?.success) {
    const msg = (data?.errors || []).map((e) => e.message).join('；') || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data.result;
}

let accountId = cfg.account;
async function getAccountId() {
  if (accountId) return accountId;
  const accounts = await cf('/accounts?per_page=50');
  if (!accounts?.length) throw new Error('Token 没有可访问的账号');
  accountId = accounts[0].id;
  return accountId;
}

async function d1(sql, params = []) {
  const acct = await getAccountId();
  const res = await fetch(`${base}/accounts/${acct}/d1/database/${cfg.db}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const msg = (data?.errors || []).map((e) => e.message).join('；') || `D1 HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data.result?.[0]?.results || [];
}

function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) {
    throw fail('invalid_domain', { name: String(input ?? '') }, '域名格式不正确');
  }
  return s;
}

const isCfMx = (content) => String(content || '').toLowerCase().endsWith('.mx.cloudflare.net');

async function getZone(name) {
  const zones = await cf(`/zones?name=${encodeURIComponent(name)}&per_page=5`);
  return (zones || []).find((z) => z.name.toLowerCase() === name) || null;
}

async function createZone(name) {
  const acct = await getAccountId();
  return cf('/zones', { method: 'POST', body: { name, account: { id: acct }, jump_start: false } });
}

async function routing(zoneId) {
  try {
    return await cf(`/zones/${zoneId}/email/routing`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function enableRouting(zoneId, name) {
  const current = await routing(zoneId);
  if (current?.enabled) return current;
  let lastErr = null;
  // The deprecated /enable endpoint works for the apex domain and adds MX/SPF.
  try {
    await cf(`/zones/${zoneId}/email/routing/enable`, { method: 'POST' });
  } catch (e) {
    lastErr = e;
  }
  let after = await routing(zoneId);
  if (!after?.enabled) {
    // The /dns endpoint is mainly for subdomains; try it without a body too.
    try {
      await cf(`/zones/${zoneId}/email/routing/dns`, { method: 'POST' });
    } catch (e) {
      lastErr = e;
    }
    after = await routing(zoneId);
  }
  if (!after?.enabled && lastErr) throw lastErr;
  return after;
}

async function catchAll(zoneId) {
  try {
    return await cf(`/zones/${zoneId}/email/routing/rules/catch_all`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function setCatchAll(zoneId) {
  return cf(`/zones/${zoneId}/email/routing/rules/catch_all`, {
    method: 'PUT',
    body: {
      name: 'Catch-all',
      enabled: true,
      matchers: [{ type: 'all' }],
      actions: [{ type: 'worker', value: [cfg.worker] }],
    },
  });
}

async function mxRecords(zoneId) {
  return (await cf(`/zones/${zoneId}/dns_records?type=MX&per_page=200`)) || [];
}

async function upsertDomain({ zoneId, name, status, catchAllOn, nameservers, error }) {
  const existing = await d1('SELECT id FROM domains WHERE zone_id = ?', [zoneId]);
  const now = Math.floor(Date.now() / 1000);
  if (existing.length) {
    await d1(
      `UPDATE domains SET name=?, status=?, catch_all=?, nameservers=?, last_checked_at=?, last_error=? WHERE zone_id=?`,
      [name, status, catchAllOn ? 1 : 0, JSON.stringify(nameservers || []), now, error || null, zoneId],
    );
  } else {
    await d1(
      `INSERT INTO domains (id, zone_id, name, status, catch_all, nameservers, created_at, last_checked_at, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomBytes(12).toString('base64url'), zoneId, name, status, catchAllOn ? 1 : 0, JSON.stringify(nameservers || []), now, now, error || null],
    );
  }
}

async function refreshZone(name, { cleanup = false } = {}) {
  const zone = await getZone(name);
  if (!zone) throw fail('zone_not_found', { name }, `Cloudflare 中找不到域名 ${name}`);
  const nameservers = zone.name_servers || [];
  if (zone.status !== 'active') {
    await upsertDomain({ zoneId: zone.id, name, status: 'pending', catchAllOn: 0, nameservers, error: 'ns_not_active' });
    return { zone, status: 'pending', nameservers, staleMx: [], catchAllOn: false, error: 'ns_pending' };
  }

  let mx = await mxRecords(zone.id);
  if (cleanup) {
    const stale = mx.filter((x) => !isCfMx(x.content));
    for (const x of stale) {
      await cf(`/zones/${zone.id}/dns_records/${x.id}`, { method: 'DELETE' });
    }
    mx = await mxRecords(zone.id);
  }

  let r = null;
  try {
    r = await enableRouting(zone.id, name);
  } catch (e) {
    if (/Non-Cloudflare MX/i.test(e.message)) {
      const staleMx = mx.filter((x) => !isCfMx(x.content));
      const error = 'non_cf_mx:' + staleMx.map((x) => x.content).join(', ');
      await upsertDomain({ zoneId: zone.id, name, status: 'misconfigured', catchAllOn: 0, nameservers, error });
      return { zone, status: 'misconfigured', nameservers, staleMx, catchAllOn: false, error };
    }
    throw e;
  }

  mx = await mxRecords(zone.id);
  const staleMx = mx.filter((x) => !isCfMx(x.content));
  const ca = await setCatchAll(zone.id);
  const catchAllOn = !!ca?.enabled;

  let status = 'ready';
  let error = null;
  if (!r?.enabled) { status = 'misconfigured'; error = 'routing_off'; }
  else if (staleMx.length) { status = 'misconfigured'; error = 'non_cf_mx:' + staleMx.map((x) => x.content).join(', '); }
  else if (!catchAllOn) { status = 'misconfigured'; error = 'catch_all_off'; }

  await upsertDomain({ zoneId: zone.id, name, status, catchAllOn, nameservers, error });
  return { zone, status, nameservers, staleMx, catchAllOn, error, routing: r, catchAll: ca };
}

// 结构化结果：语言无关，前端按 code 翻译
function resultPayload(name, r) {
  return {
    v: 1,
    ok: true,
    domain: name,
    status: r.status,
    catch_all: !!r.catchAllOn,
    nameservers: Array.isArray(r.nameservers) ? r.nameservers : [],
    stale_mx: Array.isArray(r.staleMx)
      ? r.staleMx.map((x) => ({ priority: x.priority, content: x.content }))
      : [],
    issue: r.error || null,
  };
}

function printResult(name, r) {
  if (JSON_MODE) {
    console.log(JSON.stringify(resultPayload(name, r)));
    return;
  }
  console.log(`域名: ${name}`);
  console.log(`状态: ${r.status}`);
  console.log(`catch-all: ${r.catchAllOn ? '开' : '关'}`);
  if (r.nameservers?.length) console.log(`NS: ${r.nameservers.join(', ')}`);
  if (r.staleMx?.length) console.log(`旧 MX: ${r.staleMx.map((x) => `${x.priority} ${x.content}`).join(', ')}`);
  if (r.error) console.log(`问题: ${r.error}`);
  console.log('');
}

async function main() {
  const [cmd, arg] = cliArgs();
  if (!cmd) {
    console.log('用法: node scripts/domain-admin.mjs <list|add|refresh|cleanup-mx|disable|rules> [domain]');
    process.exit(1);
  }
  if (cmd === 'list') {
    const rows = await d1('SELECT name, status, catch_all, last_error, last_checked_at FROM domains ORDER BY name');
    console.table(rows);
    return;
  }
  if (!arg) throw fail('missing_domain', undefined, '缺少域名参数');
  const name = normalizeDomain(arg);

  if (cmd === 'rules') {
    const zone = await getZone(name);
    if (!zone) throw fail('zone_not_found', { name }, `Cloudflare 中找不到域名 ${name}`);
    const rules = (await cf(`/zones/${zone.id}/email/routing/rules?per_page=200`)) || [];
    for (const r of rules) {
      console.log(`- ${r.name || '(未命名)'} enabled=${r.enabled}`);
      console.log(`  matchers: ${JSON.stringify(r.matchers)}`);
      console.log(`  actions:  ${JSON.stringify(r.actions)}`);
    }
    return;
  }

  if (cmd === 'add') {
    let zone = await getZone(name);
    if (!zone) {
      zone = await createZone(name);
      if (!JSON_MODE) console.log(`已在 Cloudflare 创建域名 ${name}`);
    }
    const r = await refreshZone(name, { cleanup: false });
    printResult(name, r);
    // JSON_MODE 下不能打印任何提示，否则会污染那一行 JSON
    if (!JSON_MODE && r.status === 'pending') {
      console.log('请到域名注册商把 NS 改成上面的地址，生效后再运行 refresh。');
    } else if (!JSON_MODE && r.staleMx?.length) {
      console.log('检测到旧 MX。确认旧邮件服务器不再使用后，运行：');
      console.log(`  node scripts/domain-admin.mjs cleanup-mx ${name}`);
    }
    return;
  }

  if (cmd === 'refresh') {
    const r = await refreshZone(name, { cleanup: false });
    printResult(name, r);
    return;
  }

  if (cmd === 'cleanup-mx') {
    const r = await refreshZone(name, { cleanup: true });
    printResult(name, r);
    return;
  }

  if (cmd === 'disable') {
    const zone = await getZone(name);
    if (!zone) throw fail('zone_not_found', { name }, `Cloudflare 中找不到域名 ${name}`);
    const ca = await catchAll(zone.id);
    if (ca) {
      await cf(`/zones/${zone.id}/email/routing/rules/catch_all`, {
        method: 'PUT',
        body: { name: ca.name || 'Catch-all', enabled: false, matchers: [{ type: 'all' }], actions: ca.actions?.length ? ca.actions : [{ type: 'drop' }] },
      });
    }
    const now = Math.floor(Date.now() / 1000);
    await d1('UPDATE domains SET status=?, catch_all=0, last_checked_at=? WHERE zone_id=?', ['disabled', now, zone.id]);
    if (JSON_MODE) {
      console.log(JSON.stringify(resultPayload(name, {
        status: 'disabled',
        catchAllOn: false,
        nameservers: zone.name_servers || [],
        staleMx: [],
        error: null,
      })));
    } else {
      console.log(`已停用 ${name} 的 catch-all（不会删除 DNS 记录）`);
    }
    return;
  }

  throw fail('unknown_command', { cmd }, `未知命令: ${cmd}`);
}

main().catch((e) => {
  if (JSON_MODE) {
    console.log(JSON.stringify(failurePayload(e)));
    process.exit(1);
  }
  console.error('错误:', e.message);
  process.exit(1);
});
