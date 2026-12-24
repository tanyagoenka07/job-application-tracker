import { config } from './config.js';

const DAY = 86_400_000;
const FIRST_SYNC_DAYS = 90;
const MAX_PER_SYNC = 500;

/** Broad on purpose: Gmail narrows the mailbox, and emailParser.js decides what counts. */
const RECEIVED = `-in:sent -in:chats {${[
  'subject:application', 'subject:applying', 'subject:applied', 'subject:interview', 'subject:assessment',
  'subject:shortlisted', 'subject:candidature', '"your application"', '"for applying"',
  '"successfully applied"', '"received your resume"', '"coding challenge"', '"coding test"', '"online test"', '"offer letter"',
].join(' ')}}`;
const SENT = 'in:sent {subject:application subject:applying subject:resume subject:cv}';

export async function listJobMail(call, lastAt) {
  // Two days of overlap catches late mail; already handled messages are skipped by id.
  const since = lastAt ? lastAt.getTime() - 2 * DAY : Date.now() - FIRST_SYNC_DAYS * DAY;
  const ids = new Set();
  for (const query of [RECEIVED, SENT]) {
    let pageToken = '';
    do {
      const params = new URLSearchParams({ q: `${query} after:${Math.floor(since / 1000)}`, maxResults: '100', ...(pageToken && { pageToken }) });
      const page = await call(`${config.google.gmailUrl}/users/me/messages?${params}`);
      page.messages?.forEach((m) => ids.add(m.id));
      pageToken = page.nextPageToken || '';
    } while (pageToken && ids.size < MAX_PER_SYNC);
  }
  return [...ids];
}

const decode = (data = '') => Buffer.from(data, 'base64url').toString('utf8');

function findPart(part, type) {
  if (part?.mimeType === type && part.body?.data) return decode(part.body.data);
  for (const p of part?.parts || []) {
    const hit = findPart(p, type);
    if (hit) return hit;
  }
  return '';
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', zwnj: '', shy: '' };
export function htmlToText(html) {
  return html
    .replace(/<(style|script|head|title)[\s\S]*?<\/\1>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li|\/td|\/table)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(x?)([\da-f]+);/gi, (m, hex, n) => {
      const code = parseInt(n, hex ? 16 : 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&(\w+);/g, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

export async function getMessage(call, id) {
  const m = await call(`${config.google.gmailUrl}/users/me/messages/${encodeURIComponent(id)}?format=full`);
  const header = (name) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || '';
  return {
    id: m.id,
    threadId: m.threadId,
    date: new Date(Number(m.internalDate)),
    sent: Boolean(m.labelIds?.includes('SENT')),
    from: header('from'),
    to: header('to'),
    subject: header('subject'),
    text: findPart(m.payload, 'text/plain') || htmlToText(findPart(m.payload, 'text/html')),
  };
}
