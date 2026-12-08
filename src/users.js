import { AppError } from './errors.js';
import { audit, hashPassword, validatePassword } from './auth.js';
import { isValidEmail, normalizeEmail, nowSec, randomToken, truncate } from './util.js';
import { normalizeAddressPattern } from './messages.js';

const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generatePassword(length = 18) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += PASSWORD_ALPHABET[b % PASSWORD_ALPHABET.length];
  // Guarantee letters + digits for the password policy.
  return `${out.slice(0, length - 2)}7a`;
}

export async function listUsers(env) {
  const rows = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.totp_enabled, u.totp_skipped_at, u.disabled,
            u.created_at, u.last_login_at,
            (SELECT COUNT(*) FROM user_domains ud WHERE ud.user_id = u.id) AS domain_count,
            (SELECT COUNT(*) FROM user_addresses ua WHERE ua.user_id = u.id) AS address_count
       FROM users u ORDER BY u.created_at`,
  ).all();
  return rows.results || [];
}

export async function getUserById(env, id) {
  return env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
}

export async function getUserByEmail(env, email) {
  return env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(normalizeEmail(email)).first();
}

export async function createUser(env, input, adminId, request) {
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) throw new AppError('邮箱格式不正确', 400, 'email_format');
  const existing = await getUserByEmail(env, email);
  if (existing) throw new AppError('该邮箱已存在', 400, 'email_exists');

  const role = input.role === 'admin' ? 'admin' : 'user';
  const password = input.password ? String(input.password) : generatePassword();
  const pwErr = validatePassword(password);
  if (pwErr) throw new AppError(pwErr.message, 400, pwErr.code);

  const iterations = Number(env.PBKDF2_ITERATIONS) || 12000;
  const { hash, salt, iter } = await hashPassword(password, iterations);
  const id = randomToken(12);
  await env.DB.prepare(
    `INSERT INTO users (id, email, name, role, password_hash, password_salt, password_iter, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, email, truncate(input.name || '', 100), role, hash, salt, iter, nowSec())
    .run();

  await audit(env, adminId, 'user.create', { email, role }, request);
  return { user: await getUserById(env, id), password };
}

export async function updateUser(env, id, input, adminId, request) {
  const user = await getUserById(env, id);
  if (!user) throw new AppError('用户不存在', 404, 'user_not_found');

  const fields = [];
  const binds = [];
  if (input.name !== undefined) {
    fields.push('name = ?');
    binds.push(truncate(String(input.name), 100));
  }
  if (input.role !== undefined) {
    const role = input.role === 'admin' ? 'admin' : 'user';
    if (user.role === 'admin' && role !== 'admin') {
      const admins = await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0").first();
      if ((admins?.c || 0) <= 1) throw new AppError('不能移除最后一个管理员', 400, 'last_admin');
    }
    fields.push('role = ?');
    binds.push(role);
  }
  if (input.disabled !== undefined) {
    if (user.id === adminId && input.disabled) throw new AppError('不能禁用自己', 400, 'disable_self');
    fields.push('disabled = ?');
    binds.push(input.disabled ? 1 : 0);
  }
  if (input.password) {
    const pwErr = validatePassword(input.password);
    if (pwErr) throw new AppError(pwErr.message, 400, pwErr.code);
    const iterations = Number(env.PBKDF2_ITERATIONS) || 12000;
    const { hash, salt, iter } = await hashPassword(String(input.password), iterations);
    fields.push('password_hash = ?', 'password_salt = ?', 'password_iter = ?');
    binds.push(hash, salt, iter);
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  }
  if (!fields.length) return user;

  binds.push(id);
  await env.DB.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).bind(...binds).run();
  await audit(env, adminId, 'user.update', { id, fields: Object.keys(input) }, request);
  return getUserById(env, id);
}

export async function deleteUser(env, id, adminId, request) {
  if (id === adminId) throw new AppError('不能删除自己', 400, 'delete_self');
  const user = await getUserById(env, id);
  if (!user) throw new AppError('用户不存在', 404, 'user_not_found');
  if (user.role === 'admin') {
    const admins = await env.DB.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0").first();
    if ((admins?.c || 0) <= 1) throw new AppError('不能删除最后一个管理员', 400, 'last_admin_delete');
  }
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM user_domains WHERE user_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM user_addresses WHERE user_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  await audit(env, adminId, 'user.delete', { id, email: user.email }, request);
}

export async function resetTotp(env, id, adminId, request) {
  const user = await getUserById(env, id);
  if (!user) throw new AppError('用户不存在', 404, 'user_not_found');
  await env.DB.prepare(
    'UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last_step = 0, totp_skipped_at = NULL WHERE id = ?',
  )
    .bind(id)
    .run();
  await env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  await audit(env, adminId, 'user.reset_2fa', { id, email: user.email }, request);
}

export async function getGrants(env, userId) {
  const domains = await env.DB.prepare('SELECT domain_id FROM user_domains WHERE user_id = ?').bind(userId).all();
  const addresses = await env.DB.prepare(
    'SELECT id, domain_id, pattern, pattern_display FROM user_addresses WHERE user_id = ? ORDER BY created_at',
  )
    .bind(userId)
    .all();
  return {
    domains: (domains.results || []).map((r) => r.domain_id),
    addresses: addresses.results || [],
  };
}

export async function setGrants(env, userId, input, adminId, request) {
  const user = await getUserById(env, userId);
  if (!user) throw new AppError('用户不存在', 404, 'user_not_found');

  const domainIds = Array.isArray(input.domains) ? [...new Set(input.domains.map(String))] : [];
  const addresses = Array.isArray(input.addresses) ? input.addresses : [];

  for (const id of domainIds) {
    const d = await env.DB.prepare('SELECT 1 AS ok FROM domains WHERE id = ?').bind(id).first();
    if (!d) throw new AppError(`域名不存在：${id}`, 400, 'grant_domain_not_found', { id });
  }

  const normalized = [];
  for (const a of addresses) {
    const domainId = String(a.domain_id || '');
    const d = await env.DB.prepare('SELECT 1 AS ok FROM domains WHERE id = ?').bind(domainId).first();
    if (!d) throw new AppError(`域名不存在：${domainId}`, 400, 'grant_domain_not_found', { id: domainId });
    const p = normalizeAddressPattern(a.pattern);
    if (!p) throw new AppError(`地址规则不合法：${a.pattern}`, 400, 'grant_address_invalid', { pattern: a.pattern });
    normalized.push({ domainId, ...p });
  }

  await env.DB.prepare('DELETE FROM user_domains WHERE user_id = ?').bind(userId).run();
  await env.DB.prepare('DELETE FROM user_addresses WHERE user_id = ?').bind(userId).run();

  for (const id of domainIds) {
    await env.DB.prepare('INSERT INTO user_domains (user_id, domain_id) VALUES (?, ?)').bind(userId, id).run();
  }
  for (const a of normalized) {
    await env.DB.prepare(
      'INSERT INTO user_addresses (id, user_id, domain_id, pattern, pattern_display, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(randomToken(10), userId, a.domainId, a.pattern, a.display, nowSec())
      .run();
  }

  await audit(env, adminId, 'user.grants', { userId, domains: domainIds.length, addresses: normalized.length }, request);
  return getGrants(env, userId);
}
