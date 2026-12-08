import { AppError } from './errors.js';
import { localPart, nowSec } from './util.js';

// ---------------------------------------------------------------------------
// Access helpers
// ---------------------------------------------------------------------------

function unescapeLike(pattern) {
  return String(pattern || '').replace(/\\([\\%_])/g, '$1');
}

export function patternDisplay(pattern) {
  return unescapeLike(pattern).replace(/%$/, '*');
}

export function normalizeAddressPattern(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return null;
  if (s.includes('@')) s = s.slice(0, s.indexOf('@'));
  if (!s) return null;
  if (s.includes('*') && !s.endsWith('*')) return null;
  if ((s.match(/\*/g) || []).length > 1) return null;
  const prefix = s.endsWith('*') ? s.slice(0, -1) : s;
  if (!/^[a-z0-9._+\-]*$/.test(prefix)) return null;
  if (!prefix && !s.endsWith('*')) return null;
  const escaped = prefix.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
  const pattern = s.endsWith('*') ? `${escaped}%` : escaped;
  return { pattern, display: s };
}

export function matchAddressPattern(local, pattern) {
  const p = String(pattern || '');
  const l = String(local || '').toLowerCase();
  if (p === '%') return true;
  if (p.endsWith('%')) {
    const prefix = unescapeLike(p.slice(0, -1)).toLowerCase();
    return l.startsWith(prefix);
  }
  return l === unescapeLike(p).toLowerCase();
}

export async function canAccessDomain(env, user, domainId) {
  if (user.role === 'admin') return true;
  const a = await env.DB.prepare('SELECT 1 AS ok FROM user_domains WHERE user_id = ? AND domain_id = ?')
    .bind(user.id, domainId)
    .first();
  if (a) return true;
  const b = await env.DB.prepare('SELECT 1 AS ok FROM user_addresses WHERE user_id = ? AND domain_id = ? LIMIT 1')
    .bind(user.id, domainId)
    .first();
  return !!b;
}

export async function canAccessMessage(env, user, message) {
  if (user.role === 'admin') return true;
  const domainOk = await env.DB.prepare('SELECT 1 AS ok FROM user_domains WHERE user_id = ? AND domain_id = ?')
    .bind(user.id, message.domain_id)
    .first();
  if (domainOk) return true;
  const rows = await env.DB.prepare('SELECT pattern FROM user_addresses WHERE user_id = ? AND domain_id = ?')
    .bind(user.id, message.domain_id)
    .all();
  const local = localPart(message.rcpt);
  return (rows.results || []).some((r) => matchAddressPattern(local, r.pattern));
}

function accessSql(user) {
  if (user.role === 'admin') return { sql: '1=1', binds: [] };
  return {
    sql: `(m.domain_id IN (SELECT domain_id FROM user_domains WHERE user_id = ?)
           OR EXISTS (SELECT 1 FROM user_addresses ua
                       WHERE ua.user_id = ? AND ua.domain_id = m.domain_id
                         AND (ua.pattern = '%' OR lower(substr(m.rcpt, 1, instr(m.rcpt, '@') - 1)) LIKE ua.pattern ESCAPE '\\')))`,
    binds: [user.id, user.id],
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function listMessages(env, user, { domainId = '', q = '', limit = 50, offset = 0 } = {}) {
  const access = accessSql(user);
  const where = [access.sql];
  const binds = [...access.binds];
  if (domainId) {
    where.push('m.domain_id = ?');
    binds.push(domainId);
  }
  const query = String(q || '').trim();
  if (query) {
    where.push('(m.rcpt LIKE ? OR m.mail_from LIKE ? OR m.subject LIKE ? OR m.code LIKE ?)');
    const like = `%${query}%`;
    binds.push(like, like, like, like);
  }
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const off = Math.max(Number(offset) || 0, 0);

  const sql = `SELECT m.id, m.domain_id, m.rcpt, m.mail_from, m.subject, m.code, m.raw_size, m.received_at,
                      d.name AS domain_name
                 FROM messages m JOIN domains d ON d.id = m.domain_id
                WHERE ${where.join(' AND ')}
                ORDER BY m.received_at DESC
                LIMIT ? OFFSET ?`;
  const countSql = `SELECT COUNT(*) AS c FROM messages m JOIN domains d ON d.id = m.domain_id WHERE ${where.join(' AND ')}`;

  const [rows, count] = await Promise.all([
    env.DB.prepare(sql).bind(...binds, lim, off).all(),
    env.DB.prepare(countSql).bind(...binds).first(),
  ]);
  return { messages: rows.results || [], total: count?.c || 0, limit: lim, offset: off };
}

export async function getMessage(env, user, id) {
  const row = await env.DB.prepare(
    `SELECT m.*, d.name AS domain_name FROM messages m JOIN domains d ON d.id = m.domain_id WHERE m.id = ?`,
  )
    .bind(id)
    .first();
  if (!row) throw new AppError('邮件不存在', 404, 'message_not_found');
  if (!(await canAccessMessage(env, user, row))) throw new AppError('无权查看该邮件', 403, 'message_forbidden_view');
  return row;
}

export async function deleteMessage(env, user, id) {
  const row = await env.DB.prepare('SELECT * FROM messages WHERE id = ?').bind(id).first();
  if (!row) throw new AppError('邮件不存在', 404, 'message_not_found');
  if (!(await canAccessMessage(env, user, row))) throw new AppError('无权删除该邮件', 403, 'message_forbidden_delete');
  await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(id).run();
  return row;
}

export async function getStats(env, user) {
  const access = accessSql(user);
  const [total, today, domains] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS c FROM messages m WHERE ${access.sql}`)
      .bind(...access.binds)
      .first(),
    env.DB.prepare(
      `SELECT COUNT(*) AS c FROM messages m WHERE ${access.sql} AND m.received_at > ?`,
    )
      .bind(...access.binds, nowSec() - 86400)
      .first(),
    user.role === 'admin'
      ? env.DB.prepare('SELECT COUNT(*) AS c FROM domains').first()
      : env.DB.prepare(
          `SELECT COUNT(DISTINCT d.id) AS c FROM domains d
            WHERE d.id IN (SELECT domain_id FROM user_domains WHERE user_id = ?)
               OR d.id IN (SELECT domain_id FROM user_addresses WHERE user_id = ?)`,
        )
          .bind(user.id, user.id)
          .first(),
  ]);
  return { total: total?.c || 0, today: today?.c || 0, domains: domains?.c || 0 };
}
