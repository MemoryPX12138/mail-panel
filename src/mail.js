import PostalMime from 'postal-mime';

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

export function normalizeText(s) {
  return String(s || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n');
}

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  copy: '©',
  reg: '®',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
};

export function decodeEntities(s) {
  return String(s || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, body) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const n = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (Number.isFinite(n) && n > 0 && n < 0x110000) {
        try {
          return String.fromCodePoint(n);
        } catch {
          return m;
        }
      }
      return m;
    }
    return ENTITIES[body.toLowerCase()] ?? m;
  });
}

export function htmlToText(html) {
  let s = String(html || '');
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(br|hr)\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|header|footer)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, ' ');
  s = decodeEntities(s);
  s = s.replace(/[ \t]{2,}/g, ' ');
  s = s.replace(/ *\n */g, '\n');
  return normalizeText(s);
}

// ---------------------------------------------------------------------------
// Verification-code extraction
// ---------------------------------------------------------------------------

const KEYWORD_RE =
  /(verification\s*code|verify\s*code|security\s*code|one[-\s]*time\s*(?:password|code)|passcode|otp|pin\s*code|your\s*code|code\s*is|验证码|校验码|动态码|确认码|安全码)/i;

const YEAR_RE = /^(19|20)\d{2}$/;

function stripUrls(s) {
  return String(s || '').replace(/https?:\/\/[^\s<>"')\]]+/gi, ' ');
}

function addCandidate(list, code, index, text, source) {
  const c = String(code || '').replace(/[\s-]/g, '').toUpperCase();
  if (c.length < 4 || c.length > 10) return;
  if (YEAR_RE.test(c)) return;
  if (/^\d{9,}$/.test(c)) return;
  if (!/[0-9]/.test(c)) return;
  if (/^(HTTP|HTTPS|HTML|UTF|SMTP|DKIM|SPF|DMARC)$/i.test(c)) return;
  const before = text.slice(Math.max(0, index - 90), index);
  const after = text.slice(index + c.length, index + c.length + 90);
  const nearKeyword = KEYWORD_RE.test(before) || KEYWORD_RE.test(after);
  let score = 0;
  if (nearKeyword) score += 6;
  if (/^\d{6}$/.test(c)) score += 5;
  else if (/^\d{4,8}$/.test(c)) score += 2;
  else if (/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{4,10}$/.test(c)) score += 4;
  if (c.length >= 6 && c.length <= 8) score += 1;
  if (c.length === 4) score -= 1;
  list.push({ code: c, score, index, source, context: normalizeText(`${before}[${c}]${after}`).slice(0, 220) });
}

export function extractCode(text, subject = '') {
  const body = stripUrls(normalizeText(text));
  const head = normalizeText(subject);
  const candidates = [];

  const patterns = [
    // keyword ... code
    /(?:verification\s*code|verify\s*code|security\s*code|one[-\s]*time\s*(?:password|code)|passcode|otp|pin\s*code|your\s*code|code\s*is|验证码|校验码|动态码|确认码|安全码)[^\nA-Z0-9]{0,25}([A-Z0-9]{4,10})/gi,
    // code ... keyword
    /([A-Z0-9]{4,10})[^\n]{0,25}(?:is your|为你的|是你的)?\s*(?:verification\s*code|verify\s*code|security\s*code|otp|passcode|验证码|校验码|动态码|确认码)/gi,
    // 3-3 or 3-4 digit groups (123-456)
    /\b(\d{3})[-\s](\d{3,4})\b/g,
    // 6 digit standalone
    /\b(\d{6})\b/g,
    // 4-8 digit standalone
    /\b(\d{4,8})\b/g,
    // mixed alphanumeric
    /\b(?=[A-Z0-9]*[A-Z])(?=[A-Z0-9]*\d)[A-Z0-9]{4,10}\b/g,
  ];

  for (let i = 0; i < patterns.length; i++) {
    const re = patterns[i];
    let m;
    let guard = 0;
    while ((m = re.exec(body)) && guard++ < 200) {
      const code = m.length >= 3 && /^\d{3}$/.test(m[1] || '') && /^\d{3,4}$/.test(m[2] || '')
        ? `${m[1]}${m[2]}`
        : m[1];
      const codeIndex = m.index + Math.max(0, String(m[0]).lastIndexOf(String(m[1] || '')));
      addCandidate(candidates, code, codeIndex, body, `body:${i}`);
    }
  }

  // Subject lines often contain the code directly.
  if (head) {
    let m;
    const re = /\b([A-Z0-9]{4,10})\b/g;
    let guard = 0;
    while ((m = re.exec(head)) && guard++ < 50) addCandidate(candidates, m[1], m.index, head, 'subject');
  }

  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || b.code.length - a.code.length);
  const best = candidates[0];
  if (best.score < 2) return null;
  return best;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

export function extractLinks(text, html) {
  const out = [];
  const seen = new Set();
  const add = (url) => {
    let u = String(url || '').trim().replace(/&amp;/g, '&').replace(/[),.;]+$/g, '');
    if (!/^https?:\/\//i.test(u)) return;
    if (u.length > 1200) return;
    if (seen.has(u)) return;
    seen.add(u);
    out.push(u);
  };
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(String(text || ''))) && guard++ < 100) add(m[0]);
  const hrefRe = /href\s*=\s*["']([^"']+)["']/gi;
  guard = 0;
  while ((m = hrefRe.exec(String(html || ''))) && guard++ < 200) add(m[1]);
  return out.slice(0, 20);
}

// ---------------------------------------------------------------------------
// Parse an incoming Cloudflare email
// ---------------------------------------------------------------------------

export async function parseIncoming(message, rawBytes, truncated = false) {
  const headerSubject = message.headers.get('subject') || '';
  const headerMessageId = message.headers.get('message-id') || '';
  const envelopeFrom = message.from || '';
  const envelopeTo = message.to || '';

  let parsed = null;
  try {
    parsed = await PostalMime.parse(rawBytes);
  } catch {
    parsed = null;
  }

  const subject = normalizeText(parsed?.subject || headerSubject).slice(0, 500);
  const from = String(parsed?.from?.address || envelopeFrom || '').slice(0, 320);
  const messageId = String(parsed?.messageId || headerMessageId || '').slice(0, 500);
  let text = normalizeText(parsed?.text || '');
  let html = String(parsed?.html || '');
  if (!text && html) text = htmlToText(html);
  if (!text) text = '(无纯文本正文)';
  const code = extractCode(text, subject);
  const links = extractLinks(text, html);

  return {
    subject,
    from,
    to: envelopeTo,
    text: text.slice(0, 200000),
    html: html.slice(0, 300000),
    code: code?.code || null,
    codeContext: code?.context || null,
    links,
    messageId,
    truncated,
  };
}
