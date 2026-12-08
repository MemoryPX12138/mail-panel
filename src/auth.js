import {
  b64urlDecode,
  b64urlEncode,
  base32Decode,
  base32Encode,
  enc,
  getClientIp,
  getUserAgent,
  hmacSha256,
  nowSec,
  pbkdf2,
  randomBytes,
  randomToken,
  safeEqualString,
  toHex,
  truncate,
} from './util.js';

export const SESSION_COOKIE_PROD = '__Host-mail_session';
export const SESSION_COOKIE_DEV = 'mail_session';
export const SESSION_COOKIE = SESSION_COOKIE_PROD;
export const SESSION_TTL = 12 * 60 * 60; // 12 hours

export function sessionCookieName(env) {
  return env && String(env.DEV_INSECURE_COOKIES) === '1' ? SESSION_COOKIE_DEV : SESSION_COOKIE_PROD;
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

export function validatePassword(pw) {
  const s = String(pw || '');
  if (s.length < 12) return { code: 'pw_short', message: '密码至少需要 12 个字符' };
  if (s.length > 200) return { code: 'pw_long', message: '密码过长' };
  if (!/[a-zA-Z]/.test(s) || !/[0-9]/.test(s)) return { code: 'pw_chars', message: '密码需要同时包含字母和数字' };
  return null;
}

export async function hashPassword(password, iterations = 12000) {
  const salt = b64urlEncode(randomBytes(16));
  const hash = await pbkdf2(password, salt, iterations);
  return { hash, salt, iter: iterations };
}

export async function verifyPassword(user, password) {
  if (!user || !user.password_hash || !user.password_salt) return false;
  const hash = await pbkdf2(password, user.password_salt, Number(user.password_iter) || 12000);
  return safeEqualString(hash, user.password_hash);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export function sessionCookie(env, sessionId, maxAge = SESSION_TTL) {
  const name = sessionCookieName(env);
  const secure = name === SESSION_COOKIE_PROD ? '; Secure' : '';
  return `${name}=${encodeURIComponent(sessionId)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

export function clearSessionCookie(env) {
  const name = sessionCookieName(env);
  const secure = name === SESSION_COOKIE_PROD ? '; Secure' : '';
  return `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
}

export async function createSession(env, userId, request) {
  const id = randomToken(32);
  const csrf = randomToken(32);
  const now = nowSec();
  const expires = now + SESSION_TTL;
  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, csrf, created_at, expires_at, ip, ua)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, userId, csrf, now, expires, getClientIp(request), getUserAgent(request))
    .run();
  return { id, csrf, expires };
}

export async function getSession(env, request) {
  const cookieHeader = request.headers.get('Cookie') || '';
  const cookieName = sessionCookieName(env);
  const m = cookieHeader.match(new RegExp(`(?:^|;\\s*)${cookieName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]+)`));
  if (!m) return null;
  let sessionId;
  try {
    sessionId = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  if (!sessionId || sessionId.length > 200) return null;
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.csrf, s.expires_at, s.totp_pending,
            u.id, u.email, u.name, u.role, u.totp_enabled, u.totp_last_step, u.totp_skipped_at,
            u.disabled, u.created_at, u.last_login_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(sessionId, nowSec())
    .first();
  if (!row || row.disabled) return null;
  if (row.expires_at - nowSec() < SESSION_TTL / 2) {
    const next = nowSec() + SESSION_TTL;
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE id = ?').bind(next, sessionId).run();
    row.expires_at = next;
  }
  return {
    session: { id: row.session_id, csrf: row.csrf, expires_at: row.expires_at, totp_pending: row.totp_pending },
    user: {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      totp_enabled: row.totp_enabled,
      totp_last_step: row.totp_last_step,
      totp_skipped_at: row.totp_skipped_at ?? null,
      created_at: row.created_at,
      last_login_at: row.last_login_at,
    },
  };
}

export async function deleteSession(env, sessionId) {
  if (!sessionId) return;
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
}

// ---------------------------------------------------------------------------
// Short-lived login challenge (between password and TOTP step)
// ---------------------------------------------------------------------------

async function signChallenge(userId, secret) {
  const payload = b64urlEncode(enc.encode(JSON.stringify({ uid: userId, exp: nowSec() + 300, n: randomToken(8) })));
  const sig = b64urlEncode(await hmacSha256(secret, payload));
  return `${payload}.${sig}`;
}

export async function makeLoginChallenge(userId, secret) {
  return signChallenge(userId, secret);
}

export async function readLoginChallenge(challenge, secret) {
  const parts = String(challenge || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expect = b64urlEncode(await hmacSha256(secret, payload));
  if (!safeEqualString(sig, expect)) return null;
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(b64urlDecode(payload)));
  } catch {
    return null;
  }
  if (!data || !data.uid || !data.exp || data.exp < nowSec()) return null;
  return data;
}

// ---------------------------------------------------------------------------
// TOTP (RFC 6238, SHA-1, 6 digits, 30s)
// ---------------------------------------------------------------------------

export function generateTotpSecret() {
  return base32Encode(randomBytes(20));
}

export async function totpCode(secret, step) {
  const keyBytes = base32Decode(secret);
  if (!keyBytes.length) throw new Error('invalid TOTP secret');
  const counter = new ArrayBuffer(8);
  const view = new DataView(counter);
  const high = Math.floor(step / 0x100000000);
  view.setUint32(0, high, false);
  view.setUint32(4, step >>> 0, false);
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counter));
  const offset = sig[sig.length - 1] & 0x0f;
  const bin =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(bin % 1000000).padStart(6, '0');
}

export function currentTotpStep() {
  return Math.floor(Date.now() / 30000);
}

export async function verifyTotp(secret, code, lastStep = 0) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return { ok: false, code: 'totp_format', reason: '格式错误' };
  const step = currentTotpStep();
  for (let s = step - 1; s <= step + 1; s++) {
    if (s <= lastStep) continue;
    const expected = await totpCode(secret, s);
    if (safeEqualString(c, expected)) return { ok: true, step: s };
  }
  return { ok: false, code: 'code_used', reason: '验证码错误或已使用' };
}

export function otpauthUrl(issuer, account, secret) {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Recovery codes
// ---------------------------------------------------------------------------

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRecoveryCodes(count = 10) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    let raw = '';
    const bytes = randomBytes(8);
    for (const b of bytes) raw += RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length];
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export async function hashRecoveryCode(code, secret) {
  const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return toHex(await hmacSha256(secret, `recovery:${normalized}`));
}

export async function consumeRecoveryCode(env, userId, code, secret) {
  const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.length !== 8) return false;
  const hash = await hashRecoveryCode(normalized, secret);
  const rows = await env.DB.prepare(
    'SELECT id, code_hash FROM recovery_codes WHERE user_id = ? AND used_at IS NULL',
  )
    .bind(userId)
    .all();
  for (const row of rows.results || []) {
    if (safeEqualString(row.code_hash, hash)) {
      await env.DB.prepare('UPDATE recovery_codes SET used_at = ? WHERE id = ?').bind(nowSec(), row.id).run();
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// Login rate limiting
// ---------------------------------------------------------------------------

export async function checkLoginRate(env, email, ip) {
  const since = nowSec() - 15 * 60;
  const byEmail = await env.DB.prepare(
    'SELECT COUNT(*) AS c FROM login_attempts WHERE success = 0 AND email = ? AND created_at > ?',
  )
    .bind(String(email || '').toLowerCase(), since)
    .first();
  const byIp = await env.DB.prepare(
    'SELECT COUNT(*) AS c FROM login_attempts WHERE success = 0 AND ip = ? AND created_at > ?',
  )
    .bind(ip, since)
    .first();
  if ((byEmail?.c || 0) >= 8) return { ok: false, code: 'rate_email', reason: '该邮箱失败次数过多，请 15 分钟后再试' };
  if ((byIp?.c || 0) >= 30) return { ok: false, code: 'rate_ip', reason: '该 IP 失败次数过多，请 15 分钟后再试' };
  return { ok: true };
}

export async function recordLoginAttempt(env, email, ip, success) {
  await env.DB.prepare('INSERT INTO login_attempts (email, ip, success, created_at) VALUES (?, ?, ?, ?)')
    .bind(String(email || '').toLowerCase(), ip, success ? 1 : 0, nowSec())
    .run();
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export async function audit(env, userId, action, detail, request) {
  try {
    await env.DB.prepare(
      'INSERT INTO audit_log (id, user_id, action, detail, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind(
        randomToken(12),
        userId || null,
        truncate(action, 100),
        detail == null ? null : truncate(typeof detail === 'string' ? detail : JSON.stringify(detail), 2000),
        request ? getClientIp(request) : null,
        nowSec(),
      )
      .run();
  } catch {
    // audit must never break the request
  }
}
