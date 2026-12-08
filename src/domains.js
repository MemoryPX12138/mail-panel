import { AppError } from './errors.js';
import { CFError } from './cf.js';
import { audit } from './auth.js';
import { normalizeDomain, nowSec, randomToken, truncate } from './util.js';

const CF_MX_SUFFIX = '.mx.cloudflare.net';

function isCloudflareMx(content) {
  return String(content || '').toLowerCase().endsWith(CF_MX_SUFFIX);
}

export async function getDomainById(env, id) {
  return env.DB.prepare('SELECT * FROM domains WHERE id = ?').bind(id).first();
}

export async function getDomainByName(env, name) {
  return env.DB.prepare('SELECT * FROM domains WHERE name = ?').bind(name).first();
}

export async function listDomains(env) {
  const res = await env.DB.prepare('SELECT * FROM domains ORDER BY name').all();
  return res.results || [];
}

export async function listDomainsForUser(env, user) {
  if (user.role === 'admin') return listDomains(env);
  const res = await env.DB.prepare(
    `SELECT DISTINCT d.* FROM domains d
      WHERE d.id IN (SELECT domain_id FROM user_domains WHERE user_id = ?)
         OR d.id IN (SELECT domain_id FROM user_addresses WHERE user_id = ?)
      ORDER BY d.name`,
  )
    .bind(user.id, user.id)
    .all();
  return res.results || [];
}

export async function addDomain(env, cf, rawName, userId, request) {
  const name = normalizeDomain(rawName);
  if (!name) throw new AppError('域名格式不正确，请输入例如 example.com', 400, 'bad_domain');
  const existing = await getDomainByName(env, name);
  if (existing) return { domain: existing, existed: true, nameservers: existing.nameservers ? JSON.parse(existing.nameservers) : [] };

  let zone = null;
  let created = false;
  try {
    zone = await cf.zoneByName(name);
    if (!zone) {
      zone = await cf.createZone(name);
      created = true;
    }
  } catch (e) {
    if (e instanceof CFError) throw new AppError(`Cloudflare API：${e.message}`, 502, 'cf_api', { message: e.message });
    throw e;
  }

  const id = randomToken(12);
  const nameservers = zone.name_servers || [];
  await env.DB.prepare(
    `INSERT INTO domains (id, zone_id, name, status, catch_all, nameservers, created_at, added_by, last_checked_at)
     VALUES (?, ?, ?, 'pending', 0, ?, ?, ?, ?)`,
  )
    .bind(id, zone.id, name, JSON.stringify(nameservers), nowSec(), userId || null, nowSec())
    .run();

  await audit(env, userId, 'domain.add', { name, zone_id: zone.id, created, status: zone.status }, request);
  const domain = await getDomainById(env, id);

  if (zone.status === 'active') {
    return refreshDomain(env, cf, domain, userId, request);
  }
  return {
    domain,
    created,
    nameservers,
    needs_ns: true,
    message: created
      ? '域名已添加到 Cloudflare，请到域名注册商把 NS 改成下面列出的地址，生效后再点“刷新状态”。'
      : '域名已存在，但状态不是 active，请检查 Cloudflare 中的域名状态。',
  };
}

export async function refreshDomain(env, cf, domain, userId, request) {
  if (!domain) throw new AppError('域名不存在', 404, 'domain_not_found');
  let zone;
  try {
    zone = await cf.zone(domain.zone_id);
  } catch (e) {
    await env.DB.prepare('UPDATE domains SET status=?, last_error=?, last_checked_at=? WHERE id=?')
      .bind('misconfigured', truncate(e.message, 500), nowSec(), domain.id)
      .run();
    throw new AppError(`读取域名失败：${e.message}`, 502, 'domain_read_failed', { message: e.message });
  }

  const nameservers = zone.name_servers || [];
  let status = 'pending';
  let error = null;
  let catchAllOn = 0;
  let staleMx = [];

  if (zone.status !== 'active') {
    status = 'pending';
    error = 'ns_not_active';
  } else {
    try {
      const routing = await cf.enableEmailRouting(domain.zone_id, domain.name);
      const enabled = !!routing?.enabled;

      const mx = await cf.dnsRecords(domain.zone_id, 'MX');
      staleMx = mx.filter((r) => !isCloudflareMx(r.content));

      const catchAll = await cf.setCatchAllWorker(domain.zone_id, env.WORKER_NAME || 'mail-panel');
      catchAllOn = catchAll?.enabled ? 1 : 0;

      if (!enabled) {
        status = 'misconfigured';
        error = 'routing_off';
      } else if (staleMx.length) {
        status = 'misconfigured';
        error = `non_cf_mx:${staleMx.map((r) => r.content).join(', ')}`;
      } else if (!catchAllOn) {
        status = 'misconfigured';
        error = 'catch_all_off';
      } else {
        status = 'ready';
      }
    } catch (e) {
      status = 'misconfigured';
      error = e.message;
    }
  }

  await env.DB.prepare(
    `UPDATE domains SET status=?, catch_all=?, nameservers=?, last_checked_at=?, last_error=? WHERE id=?`,
  )
    .bind(status, catchAllOn, JSON.stringify(nameservers), nowSec(), error ? truncate(error, 1000) : null, domain.id)
    .run();

  await audit(env, userId, 'domain.refresh', { name: domain.name, status, error }, request);
  const updated = await getDomainById(env, domain.id);
  return { domain: updated, nameservers, stale_mx: staleMx.map((r) => ({ id: r.id, content: r.content, priority: r.priority })) };
}

export async function cleanupStaleMx(env, cf, domain, userId, request) {
  const mx = await cf.dnsRecords(domain.zone_id, 'MX');
  const stale = mx.filter((r) => !isCloudflareMx(r.content));
  for (const r of stale) {
    await cf.deleteDnsRecord(domain.zone_id, r.id);
  }
  await audit(env, userId, 'domain.cleanup_mx', { name: domain.name, deleted: stale.map((r) => r.content) }, request);
  return refreshDomain(env, cf, domain, userId, request);
}

export async function disableDomain(env, cf, domain, userId, request) {
  try {
    await cf.setCatchAllEnabled(domain.zone_id, false);
  } catch (e) {
    throw new AppError(`停用 catch-all 失败：${e.message}`, 502, 'catchall_disable_failed', { message: e.message });
  }
  await env.DB.prepare('UPDATE domains SET status=?, catch_all=0, last_checked_at=? WHERE id=?')
    .bind('disabled', nowSec(), domain.id)
    .run();
  await audit(env, userId, 'domain.disable', { name: domain.name }, request);
  return getDomainById(env, domain.id);
}

export async function removeDomain(env, domain, userId, request) {
  await env.DB.prepare('DELETE FROM user_domains WHERE domain_id = ?').bind(domain.id).run();
  await env.DB.prepare('DELETE FROM user_addresses WHERE domain_id = ?').bind(domain.id).run();
  await env.DB.prepare('DELETE FROM domains WHERE id = ?').bind(domain.id).run();
  await audit(env, userId, 'domain.remove', { name: domain.name }, request);
}
