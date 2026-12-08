import QRCode from 'qrcode/lib/browser.js';

import { CFError } from './cf.js';
import { AppError } from './errors.js';
import {
  getDomainById,
  listDomains,
  listDomainsForUser,
  removeDomain,
} from './domains.js';
import {
  audit,
  checkLoginRate,
  clearSessionCookie,
  consumeRecoveryCode,
  createSession,
  deleteSession,
  generateRecoveryCodes,
  generateTotpSecret,
  getSession,
  hashPassword,
  hashRecoveryCode,
  makeLoginChallenge,
  otpauthUrl,
  readLoginChallenge,
  recordLoginAttempt,
  sessionCookie,
  validatePassword,
  verifyPassword,
  verifyTotp,
} from './auth.js';
import { deleteMessage, getMessage, getStats, listMessages } from './messages.js';
import {
  createUser,
  deleteUser,
  generatePassword,
  getGrants,
  getUserById,
  listUsers,
  resetTotp,
  setGrants,
  updateUser,
} from './users.js';
import { handleEmail } from './email.js';
import {
  getClientIp,
  isValidEmail,
  json,
  normalizeDomain,
  normalizeEmail,
  nowSec,
  randomToken,
  safeEqualString,
  truncate,
} from './util.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "connect-src 'self'; frame-src 'self' data: blob:; object-src 'none'; base-uri 'none'; " +
  "form-action 'self'; frame-ancestors 'none'";

function withSecurityHeaders(res) {
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', CSP);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

async function readJson(request) {
  const ct = request.headers.get('Content-Type') || '';
  if (!ct.toLowerCase().includes('application/json')) throw new AppError('请求格式错误（需要 JSON）', 415, 'bad_json');
  const text = await request.text();
  if (text.length > 2_000_000) throw new AppError('请求体过大', 413, 'too_large');
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError('JSON 解析失败', 400, 'parse_failed');
  }
}

async function requireUser(env, request) {
  const s = await getSession(env, request);
  if (!s) throw new AppError('未登录', 401, 'unauthorized');
  return s;
}

function isDevMode(env) {
  return String(env.DEV_INSECURE_COOKIES) === '1';
}

// 2FA 分级：管理员强制，普通用户可跳过稍后设置。
function twofaRequired(user) {
  return user.role === 'admin';
}

// 未启用 2FA 且（是管理员 或 从未跳过）时应提示绑定页。
function needs2faSetup(env, user) {
  if (isDevMode(env)) return false;
  if (user.totp_enabled) return false;
  return twofaRequired(user) || !user.totp_skipped_at;
}

function require2fa(env, user) {
  if (isDevMode(env)) return;
  if (user.role === 'admin' && !user.totp_enabled) {
    throw new AppError('请先完成二级认证设置', 403, 'needs_2fa');
  }
}

function requireAdmin(user) {
  if (user.role !== 'admin') throw new AppError('需要管理员权限', 403, 'forbidden');
}

async function requireCsrf(request, session, env) {
  const method = request.method.toUpperCase();
  const origin = request.headers.get('Origin');
  // 写操作必须带 Origin：浏览器同源 fetch 一定会带，缺失说明不是正常页面发起的请求。
  if (method !== 'GET' && method !== 'HEAD' && !origin) {
    throw new AppError('缺少 Origin 请求头', 403, 'bad_origin');
  }
  if (origin) {
    let host = '';
    try {
      host = new URL(origin).host;
    } catch {
      throw new AppError('Origin 校验失败', 403, 'bad_origin');
    }
    const allowed = new Set(
      String(env.PANEL_HOSTS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    );
    allowed.add(new URL(request.url).host);
    if (!allowed.has(host)) throw new AppError('Origin 校验失败', 403, 'bad_origin');
  }
  const token = request.headers.get('X-CSRF-Token') || '';
  if (!safeEqualString(token, session.csrf)) throw new AppError('CSRF 校验失败，请刷新页面', 403, 'csrf_failed');
}

async function getSettings(env) {
  const rows = await env.DB.prepare('SELECT key, value FROM settings').all();
  const map = Object.fromEntries((rows.results || []).map((r) => [r.key, r.value]));
  return {
    panel_name: map.panel_name || '邮件收件箱',
    retention_days: Math.max(1, Number(map.retention_days) || 90),
  };
}

async function setSetting(env, key, value) {
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
    .bind(key, String(value))
    .run();
}

async function runnerStatus(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'runner_last_seen'").first();
  const last = Number(row?.value) || 0;
  return { runner_last_seen: last, runner_online: last > 0 && nowSec() - last < 60 };
}

async function enqueueDomainRequest(env, action, domain, userId, request) {
  const existing = await env.DB.prepare(
    "SELECT id, action, domain, status, created_at FROM domain_requests WHERE domain = ? AND status IN ('pending','running') ORDER BY created_at DESC LIMIT 1",
  )
    .bind(domain)
    .first();
  if (existing) return { ...existing, duplicate: true };
  const id = randomToken(12);
  const now = nowSec();
  await env.DB.prepare(
    'INSERT INTO domain_requests (id, action, domain, status, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, action, domain, 'pending', now, now, userId || null)
    .run();
  await audit(env, userId, 'domain.request', { action, domain, id }, request);
  return { id, action, domain, status: 'pending', created_at: now };
}

async function domainCounts(env) {
  const rows = await env.DB.prepare('SELECT domain_id, COUNT(*) AS c FROM messages GROUP BY domain_id').all();
  return new Map((rows.results || []).map((r) => [r.domain_id, r.c]));
}

function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    totp_enabled: !!u.totp_enabled,
    totp_skipped_at: u.totp_skipped_at ?? null,
    disabled: !!u.disabled,
    created_at: u.created_at,
    last_login_at: u.last_login_at,
  };
}

function errorResponse(e) {
  if (e instanceof AppError) {
    return json({ error: e.message, code: e.code || '', params: e.params || undefined }, e.status);
  }
  if (e instanceof CFError) {
    return json({ error: `Cloudflare：${e.message}`, code: 'cf_error', params: { message: e.message } }, 502);
  }
  console.error('unhandled error', e);
  return json({ error: '服务器内部错误', code: 'server_error' }, 500);
}

// ---------------------------------------------------------------------------
// Dev-only auto login (disabled unless DEV_INSECURE_COOKIES=1)
// ---------------------------------------------------------------------------

async function handleDevLogin(request, env) {
  if (!isDevMode(env) || !env.DEV_LOGIN_TOKEN) return json({ error: 'Not Found', code: 'not_found' }, 404);
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || '';
  if (!safeEqualString(token, env.DEV_LOGIN_TOKEN)) return json({ error: 'Invalid token', code: 'bad_token' }, 403);
  const user = await env.DB.prepare("SELECT * FROM users WHERE role = 'admin' AND disabled = 0 ORDER BY created_at LIMIT 1").first();
  if (!user) return json({ error: 'No admin user', code: 'no_admin' }, 500);
  const session = await createSession(env, user.id, request);
  await audit(env, user.id, 'dev.login', {}, request);
  return new Response(null, { status: 302, headers: { location: '/', 'Set-Cookie': sessionCookie(env, session.id) } });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (path === '/api/health' && method === 'GET') {
    return json({ ok: true, time: nowSec() });
  }

  if (path === '/api/setup/status' && method === 'GET') {
    const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM users').first();
    return json({ needs_setup: (c?.c || 0) === 0 });
  }

  // ----- login -----------------------------------------------------------
  if (path === '/api/login' && method === 'POST') {
    const body = await readJson(request);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const ip = getClientIp(request);
    const rate = await checkLoginRate(env, email, ip);
    if (!rate.ok) return json({ error: rate.reason, code: rate.code }, 429);

    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    if (!user || user.disabled) {
      await recordLoginAttempt(env, email, ip, false);
      return json({ error: '邮箱或密码错误', code: 'bad_credentials' }, 401);
    }
    const ok = await verifyPassword(user, password);
    if (!ok) {
      await recordLoginAttempt(env, email, ip, false);
      await audit(env, user.id, 'login.failed', { email }, request);
      return json({ error: '邮箱或密码错误', code: 'bad_credentials' }, 401);
    }
    await recordLoginAttempt(env, email, ip, true);
    await env.DB.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowSec(), user.id).run();

    if (user.totp_enabled) {
      const challenge = await makeLoginChallenge(user.id, env.SESSION_SECRET);
      return json({ ok: true, totp_required: true, challenge });
    }
    const session = await createSession(env, user.id, request);
    // 登录响应不受 dev 绕过影响：未启用 2FA 仍提示绑定页，普通用户可以跳过。
    const required = twofaRequired(user);
    const needsSetup = required || !user.totp_skipped_at;
    await audit(env, user.id, 'login.success', { email, twofa_required: required }, request);
    return json(
      {
        ok: true,
        needs_2fa_setup: needsSetup,
        twofa_required: required,
        twofa_optional: !required,
        csrf: session.csrf,
        user: publicUser(user),
      },
      200,
      { 'Set-Cookie': sessionCookie(env, session.id) },
    );
  }

  if (path === '/api/login/totp' && method === 'POST') {
    const body = await readJson(request);
    const challenge = await readLoginChallenge(body.challenge, env.SESSION_SECRET);
    if (!challenge) return json({ error: '登录会话已过期，请重新输入密码', code: 'session_expired' }, 401);
    const user = await getUserById(env, challenge.uid);
    if (!user || user.disabled || !user.totp_enabled) return json({ error: '账号状态异常', code: 'account_state' }, 401);

    const code = String(body.code || '').trim();
    const ip = getClientIp(request);
    const rate = await checkLoginRate(env, user.email, ip);
    if (!rate.ok) return json({ error: rate.reason, code: rate.code }, 429);

    let ok = false;
    let usedRecovery = false;
    let step = 0;
    if (/^\d{6}$/.test(code.replace(/\s/g, ''))) {
      const r = await verifyTotp(user.totp_secret, code, Number(user.totp_last_step) || 0);
      ok = r.ok;
      step = r.step || 0;
    } else {
      ok = await consumeRecoveryCode(env, user.id, code, env.SESSION_SECRET);
      usedRecovery = ok;
    }
    if (!ok) {
      await recordLoginAttempt(env, user.email, ip, false);
      await audit(env, user.id, 'login.totp_failed', {}, request);
      return json({ error: '验证码错误或已使用', code: 'code_used' }, 401);
    }
    if (step) {
      await env.DB.prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').bind(step, user.id).run();
    }
    const session = await createSession(env, user.id, request);
    await audit(env, user.id, 'login.totp_success', { used_recovery: usedRecovery }, request);
    return json(
      { ok: true, used_recovery: usedRecovery, csrf: session.csrf, user: publicUser(user) },
      200,
      { 'Set-Cookie': sessionCookie(env, session.id) },
    );
  }

  if (path === '/api/logout' && method === 'POST') {
    const s = await requireUser(env, request);
    await requireCsrf(request, s.session, env);
    await deleteSession(env, s.session.id);
    await audit(env, s.user.id, 'logout', {}, request);
    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(env) });
  }

  // ----- current user ----------------------------------------------------
  if (path === '/api/me' && method === 'GET') {
    const s = await getSession(env, request);
    if (!s) return json({ error: '未登录' }, 401);
    // 管理员未启用 2FA 时只返回绑定页需要的最小字段，不泄露域名/邮件统计/面板设置。
    if (needs2faSetup(env, s.user) && twofaRequired(s.user)) {
      return json({
        user: publicUser(s.user),
        csrf: s.session.csrf,
        needs_2fa_setup: true,
        twofa_required: true,
        twofa_optional: false,
      });
    }
    const [settings, domains, counts, stats, runner] = await Promise.all([
      getSettings(env),
      listDomainsForUser(env, s.user),
      domainCounts(env),
      getStats(env, s.user),
      runnerStatus(env),
    ]);
    return json({
      user: publicUser(s.user),
      csrf: s.session.csrf,
      needs_2fa_setup: needs2faSetup(env, s.user),
      twofa_required: twofaRequired(s.user),
      twofa_optional: !twofaRequired(s.user),
      panel_name: settings.panel_name,
      retention_days: settings.retention_days,
      domain_management: true,
      runner_online: runner.runner_online,
      runner_last_seen: runner.runner_last_seen,
      domains: domains.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        catch_all: !!d.catch_all,
        message_count: counts.get(d.id) || 0,
      })),
      stats,
    });
  }

  if (path === '/api/account/profile' && method === 'POST') {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    await requireCsrf(request, s.session, env);
    const body = await readJson(request);
    const user = await getUserById(env, s.user.id);
    if (!user || !(await verifyPassword(user, body.current_password))) {
      throw new AppError('当前密码错误', 401, 'current_password');
    }
    const name = String(body.name || '').trim().slice(0, 100);
    const email = normalizeEmail(body.email);
    if (!isValidEmail(email)) throw new AppError('登录邮箱格式不正确', 400, 'bad_email');
    if (email !== user.email) {
      const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ? AND id <> ?').bind(email, user.id).first();
      if (existing) throw new AppError('该邮箱已被其他账号使用', 400, 'email_taken');
    }
    await env.DB.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').bind(name, email, user.id).run();
    await audit(env, s.user.id, 'account.profile', { name, email }, request);
    const updated = await getUserById(env, s.user.id);
    return json({ ok: true, user: publicUser(updated) });
  }

  if (path === '/api/account/password' && method === 'POST') {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    await requireCsrf(request, s.session, env);
    const body = await readJson(request);
    const user = await getUserById(env, s.user.id);
    if (!user || !(await verifyPassword(user, body.current_password))) {
      throw new AppError('当前密码错误', 401, 'current_password');
    }
    const pwErr = validatePassword(body.new_password);
    if (pwErr) throw new AppError(pwErr.message, 400, pwErr.code);
    const iterations = Number(env.PBKDF2_ITERATIONS) || 12000;
    const { hash, salt, iter } = await hashPassword(String(body.new_password), iterations);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, password_iter = ? WHERE id = ?')
      .bind(hash, salt, iter, s.user.id)
      .run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').bind(s.user.id, s.session.id).run();
    await audit(env, s.user.id, 'account.password', {}, request);
    return json({ ok: true });
  }

  // ----- 2FA -------------------------------------------------------------
  if (path === '/api/2fa/setup' && method === 'POST') {
    const s = await requireUser(env, request);
    await requireCsrf(request, s.session, env);
    if (s.user.totp_enabled) throw new AppError('二级认证已启用', 400, 'twofa_on');
    const secret = generateTotpSecret();
    await env.DB.prepare('UPDATE sessions SET totp_pending = ? WHERE id = ?').bind(secret, s.session.id).run();
    const otpauth = otpauthUrl('Mail Panel', s.user.email, secret);
    const qr = await QRCode.toString(otpauth, { type: 'svg', margin: 1, width: 220, errorCorrectionLevel: 'M' });
    return json({ secret, otpauth, qr });
  }

  if (path === '/api/2fa/enable' && method === 'POST') {
    const s = await requireUser(env, request);
    await requireCsrf(request, s.session, env);
    if (s.user.totp_enabled) throw new AppError('二级认证已启用', 400, 'twofa_on');
    const pending = await env.DB.prepare('SELECT totp_pending FROM sessions WHERE id = ?').bind(s.session.id).first();
    const secret = pending?.totp_pending;
    if (!secret) throw new AppError('请先获取二维码', 400, 'qr_required');
    const body = await readJson(request);
    const r = await verifyTotp(secret, body.code, 0);
    if (!r.ok) throw new AppError(r.reason || '验证码错误', 400, r.code || 'bad_code');

    await env.DB.prepare(
      'UPDATE users SET totp_secret = ?, totp_enabled = 1, totp_last_step = ?, totp_skipped_at = NULL WHERE id = ?',
    )
      .bind(secret, r.step, s.user.id)
      .run();
    await env.DB.prepare('UPDATE sessions SET totp_pending = NULL WHERE id = ?').bind(s.session.id).run();
    await env.DB.prepare('DELETE FROM recovery_codes WHERE user_id = ?').bind(s.user.id).run();

    const codes = generateRecoveryCodes(10);
    for (const code of codes) {
      const hash = await hashRecoveryCode(code, env.SESSION_SECRET);
      await env.DB.prepare('INSERT INTO recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)')
        .bind(randomToken(10), s.user.id, hash)
        .run();
    }
    await audit(env, s.user.id, '2fa.enabled', {}, request);
    return json({ ok: true, recovery_codes: codes });
  }

  // 普通用户「跳过，稍后设置」；管理员没有跳过入口（必须启用）。
  if (path === '/api/2fa/skip' && method === 'POST') {
    const s = await requireUser(env, request);
    await requireCsrf(request, s.session, env);
    if (s.user.role === 'admin') {
      throw new AppError('管理员账号必须启用二级认证', 403, 'admin_2fa_required');
    }
    if (s.user.totp_enabled) throw new AppError('二级认证已启用', 400, 'twofa_on');
    await env.DB.prepare('UPDATE users SET totp_skipped_at = ? WHERE id = ?').bind(nowSec(), s.user.id).run();
    await audit(env, s.user.id, '2fa.skipped', { email: s.user.email }, request);
    return json({ ok: true, twofa_required: false, twofa_optional: true });
  }

  // ----- inbox -----------------------------------------------------------
  if (path === '/api/domains' && method === 'GET') {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    const domains = await listDomainsForUser(env, s.user);
    const counts = await domainCounts(env);
    return json({
      domains: domains.map((d) => ({
        id: d.id,
        name: d.name,
        status: d.status,
        catch_all: !!d.catch_all,
        message_count: counts.get(d.id) || 0,
      })),
    });
  }

  if (path === '/api/messages' && method === 'GET') {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    const result = await listMessages(env, s.user, {
      domainId: url.searchParams.get('domain_id') || '',
      q: url.searchParams.get('q') || '',
      limit: url.searchParams.get('limit') || 50,
      offset: url.searchParams.get('offset') || 0,
    });
    return json(result);
  }

  const msgMatch = path.match(/^\/api\/messages\/([^/]+)$/);
  if (msgMatch) {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    const id = decodeURIComponent(msgMatch[1]);
    if (method === 'GET') {
      const row = await getMessage(env, s.user, id);
      return json({
        message: {
          ...row,
          links: (() => {
            try {
              return JSON.parse(row.links || '[]');
            } catch {
              return [];
            }
          })(),
        },
      });
    }
    if (method === 'DELETE') {
      await requireCsrf(request, s.session, env);
      const row = await deleteMessage(env, s.user, id);
      await audit(env, s.user.id, 'message.delete', { id, rcpt: row.rcpt }, request);
      return json({ ok: true });
    }
    return json({ error: 'Method Not Allowed', code: 'method_not_allowed' }, 405);
  }

  if (path === '/api/stats' && method === 'GET') {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    return json(await getStats(env, s.user));
  }

  // ----- admin -----------------------------------------------------------
  if (path.startsWith('/api/admin/')) {
    const s = await requireUser(env, request);
    require2fa(env, s.user);
    requireAdmin(s.user);
    if (method !== 'GET') await requireCsrf(request, s.session, env);

    if (path === '/api/admin/users' && method === 'GET') {
      return json({ users: (await listUsers(env)).map(publicUser) });
    }

    if (path === '/api/admin/users' && method === 'POST') {
      const body = await readJson(request);
      const result = await createUser(env, body, s.user.id, request);
      return json({ user: publicUser(result.user), password: result.password });
    }

    const userMatch = path.match(/^\/api\/admin\/users\/([^/]+)(\/reset-2fa|\/grants)?$/);
    if (userMatch) {
      const id = decodeURIComponent(userMatch[1]);
      const sub = userMatch[2] || '';
      if (!sub && method === 'PATCH') {
        const body = await readJson(request);
        const u = await updateUser(env, id, body, s.user.id, request);
        return json({ user: publicUser(u) });
      }
      if (!sub && method === 'DELETE') {
        await deleteUser(env, id, s.user.id, request);
        return json({ ok: true });
      }
      if (sub === '/reset-2fa' && method === 'POST') {
        await resetTotp(env, id, s.user.id, request);
        return json({ ok: true });
      }
      if (sub === '/grants' && method === 'GET') {
        return json(await getGrants(env, id));
      }
      if (sub === '/grants' && method === 'PUT') {
        const body = await readJson(request);
        return json(await setGrants(env, id, body, s.user.id, request));
      }
      return json({ error: 'Method Not Allowed', code: 'method_not_allowed' }, 405);
    }

    if (path === '/api/admin/domains' && method === 'GET') {
      const domains = await listDomains(env);
      const counts = await domainCounts(env);
      const pending = await env.DB.prepare(
        "SELECT domain, action, status, created_at FROM domain_requests WHERE status IN ('pending','running') ORDER BY created_at DESC",
      ).all();
      const pendingMap = new Map();
      for (const r of pending.results || []) if (!pendingMap.has(r.domain)) pendingMap.set(r.domain, r);
      const runner = await runnerStatus(env);
      return json({
        runner_online: runner.runner_online,
        runner_last_seen: runner.runner_last_seen,
        domains: domains.map((d) => ({
          ...d,
          nameservers: (() => {
            try {
              return JSON.parse(d.nameservers || '[]');
            } catch {
              return [];
            }
          })(),
          message_count: counts.get(d.id) || 0,
          pending_request: pendingMap.get(d.name) || null,
        })),
      });
    }

    if (path === '/api/admin/domains' && method === 'POST') {
      const body = await readJson(request);
      const name = normalizeDomain(body.name);
      if (!name) throw new AppError('域名格式不正确，请输入例如 example.com', 400, 'bad_domain');
      const existing = await env.DB.prepare('SELECT id FROM domains WHERE name = ?').bind(name).first();
      const req = await enqueueDomainRequest(env, existing ? 'refresh' : 'add', name, s.user.id, request);
      return json({
        request: req,
        code: req.duplicate ? 'domain.task_exists' : existing ? 'domain.queued_refresh' : 'domain.queued_add',
        message: req.duplicate ? '该域名已有任务在处理中' : existing ? '已提交刷新任务，等待本地执行器处理' : '已提交添加任务，等待本地执行器处理',
      });
    }

    if (path === '/api/admin/domain-requests' && method === 'GET') {
      const rows = await env.DB.prepare(
        'SELECT * FROM domain_requests ORDER BY created_at DESC LIMIT 50',
      ).all();
      const runner = await runnerStatus(env);
      return json({ requests: rows.results || [], ...runner });
    }

    const domMatch = path.match(/^\/api\/admin\/domains\/([^/]+)(\/refresh|\/cleanup-mx|\/disable)?$/);
    if (domMatch) {
      const id = decodeURIComponent(domMatch[1]);
      const sub = domMatch[2] || '';
      const domain = await getDomainById(env, id);
      if (!domain) throw new AppError('域名不存在', 404, 'domain_not_found');
      if (sub === '/refresh' && method === 'POST') {
        const req = await enqueueDomainRequest(env, 'refresh', domain.name, s.user.id, request);
        return json({ request: req, code: req.duplicate ? 'domain.task_exists' : 'domain.queued_refresh', message: req.duplicate ? '该域名已有任务在处理中' : '已提交刷新任务' });
      }
      if (sub === '/cleanup-mx' && method === 'POST') {
        const req = await enqueueDomainRequest(env, 'cleanup-mx', domain.name, s.user.id, request);
        return json({ request: req, code: req.duplicate ? 'domain.task_exists' : 'domain.queued_cleanup', message: req.duplicate ? '该域名已有任务在处理中' : '已提交清理旧 MX 任务' });
      }
      if (sub === '/disable' && method === 'POST') {
        const req = await enqueueDomainRequest(env, 'disable', domain.name, s.user.id, request);
        return json({ request: req, code: req.duplicate ? 'domain.task_exists' : 'domain.queued_disable', message: req.duplicate ? '该域名已有任务在处理中' : '已提交停用任务' });
      }
      if (!sub && method === 'DELETE') {
        await removeDomain(env, domain, s.user.id, request);
        return json({ ok: true });
      }
      return json({ error: 'Method Not Allowed', code: 'method_not_allowed' }, 405);
    }

    if (path === '/api/admin/audit' && method === 'GET') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 500);
      const rows = await env.DB.prepare(
        `SELECT a.*, u.email AS user_email FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
          ORDER BY a.created_at DESC LIMIT ?`,
      )
        .bind(limit)
        .all();
      return json({ events: rows.results || [] });
    }

    if (path === '/api/admin/settings' && method === 'GET') {
      const settings = await getSettings(env);
      const runner = await runnerStatus(env);
      return json({
        ...settings,
        worker_name: env.WORKER_NAME || 'mail-panel',
        account_id: env.CF_ACCOUNT_ID || '',
        domain_management: true,
        runner_online: runner.runner_online,
        runner_last_seen: runner.runner_last_seen,
      });
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      const body = await readJson(request);
      if (body.panel_name !== undefined) {
        const name = String(body.panel_name).trim().slice(0, 100) || '邮件收件箱';
        await setSetting(env, 'panel_name', name);
      }
      if (body.retention_days !== undefined) {
        const days = Math.floor(Number(body.retention_days));
        if (!Number.isFinite(days) || days < 1 || days > 3650) throw new AppError('保留天数需在 1-3650 之间', 400, 'bad_retention');
        await setSetting(env, 'retention_days', days);
      }
      await audit(env, s.user.id, 'settings.update', body, request);
      return json({ ok: true, ...(await getSettings(env)) });
    }

    return json({ error: 'Not Found', code: 'not_found' }, 404);
  }

  return json({ error: 'Not Found', code: 'not_found' }, 404);
}

// ---------------------------------------------------------------------------
// Entrypoints
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/dev-login') {
        return withSecurityHeaders(await handleDevLogin(request, env));
      }
      if (url.pathname.startsWith('/api/')) {
        return withSecurityHeaders(await handleApi(request, env, ctx));
      }
      if (url.pathname === '/health') {
        return withSecurityHeaders(json({ ok: true, time: nowSec() }));
      }
      // Static assets (public/index.html, /assets/app.js, /assets/app.css)
      const res = await env.ASSETS.fetch(request);
      return withSecurityHeaders(res);
    } catch (e) {
      return withSecurityHeaders(errorResponse(e));
    }
  },

  async email(message, env, ctx) {
    return handleEmail(message, env, ctx);
  },

  async scheduled(event, env, ctx) {
    const settings = await getSettings(env);
    const cutoff = nowSec() - settings.retention_days * 86400;
    await env.DB.prepare('DELETE FROM messages WHERE received_at < ?').bind(cutoff).run();
    await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowSec()).run();
    await env.DB.prepare('DELETE FROM login_attempts WHERE created_at < ?').bind(nowSec() - 7 * 86400).run();
    await env.DB.prepare('DELETE FROM audit_log WHERE created_at < ?').bind(nowSec() - 180 * 86400).run();
  },
};
