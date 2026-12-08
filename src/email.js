import { getDomainByName } from './domains.js';
import { parseIncoming } from './mail.js';
import { nowSec, randomToken, readStreamLimited, truncate } from './util.js';

const MAX_RAW = 1024 * 1024; // 1 MiB is plenty for verification emails

export async function handleEmail(message, env, ctx) {
  const to = String(message.to || '').toLowerCase().trim();
  const at = to.lastIndexOf('@');
  if (at <= 0) {
    message.setReject('550 5.1.1 Invalid recipient');
    return;
  }
  const domainName = to.slice(at + 1);
  const domain = await getDomainByName(env, domainName);
  if (!domain) {
    message.setReject('550 5.1.1 Domain not configured');
    return;
  }
  if (domain.status === 'disabled') {
    message.setReject('550 5.1.1 Domain disabled');
    return;
  }

  const { bytes, total, truncated } = await readStreamLimited(message.raw, MAX_RAW);
  let parsed;
  try {
    parsed = await parseIncoming(message, bytes, truncated);
  } catch {
    message.setReject('451 4.3.0 Unable to parse message');
    return;
  }

  const id = randomToken(16);
  try {
    await env.DB.prepare(
      `INSERT INTO messages
        (id, domain_id, rcpt, mail_from, subject, code, text_body, html_body, links, raw_size, message_id, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        id,
        domain.id,
        to,
        truncate(parsed.from, 320),
        truncate(parsed.subject, 500),
        parsed.code || null,
        parsed.text || null,
        parsed.html || null,
        JSON.stringify(parsed.links || []),
        total,
        truncate(parsed.messageId, 500),
        nowSec(),
      )
      .run();
  } catch (e) {
    // Throw so Cloudflare returns a temporary failure and the sender retries.
    throw new Error(`mail storage failed: ${e.message}`);
  }
}
