import { config } from './config.js';
import { Application, EmailRecord, companyKey } from './models.js';
import { getMessage, listJobMail } from './gmail.js';
import { parseEmail } from './emailParser.js';
import { readEmailWithAi } from './ai.js';
import { shouldAdvance } from '../../shared/statuses.js';

const FILLER = new Set(['the', 'and', 'for', 'of', 'a', 'an', 'at', 'in', 'to', 'i', 'ii', 'iii', 'role', 'position', 'job', 'intern', 'internship']);
const words = (s) => new Set((s || '').toLowerCase().match(/[\p{L}\p{N}+#]+/gu)?.filter((w) => !FILLER.has(w)) || []);

/** "SDE Backend" and "Backend Engineer" at one company: similar when half the shorter title's words match. */
export function similarRole(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return true; // one side does not say, so do not split
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.max(x.size, y.size) > 0.5;
}

async function findApplication(user, mail, info) {
  const sameThread = await Application.findOne({ user: user._id, 'events.threadId': mail.threadId });
  if (sameThread) return { app: sameThread };
  const key = companyKey(info.company);
  if (info.company === 'Unknown company') return {};
  const all = await Application.find({ user: user._id, companyKey: key }).sort({ appliedAt: -1 });
  const similar = all.filter((a) => similarRole(a.role, info.role));
  if (info.status === 'applied') {
    // A second application to the same role months later is a new one.
    return { app: similar.find((a) => Math.abs(mail.date - a.appliedAt) < 45 * 86_400_000) };
  }
  const open = similar.filter((a) => !['rejected', 'withdrawn'].includes(a.status));
  return { app: open[0] || similar[0], unsure: open.length > 1 };
}

/** Applies one parsed email to the tracker. Returns the outcome and the application it touched. */
export async function applyEmail(user, mail, info) {
  const event = { status: info.status, at: mail.date, via: 'email', subject: mail.subject, from: mail.from, threadId: mail.threadId };
  const { app, unsure } = await findApplication(user, mail, info);
  if (!app) {
    const created = await Application.create({
      user: user._id,
      company: info.company,
      role: info.role,
      location: info.location,
      source: info.source,
      status: info.status,
      appliedAt: mail.date,
      needsReview: !info.confident || info.status !== 'applied',
      events: [event],
    });
    return { outcome: 'created', application: created };
  }
  app.events.push(event);
  app.events.sort((a, b) => a.at - b.at);
  app.role ||= info.role;
  app.location ||= info.location;
  app.source ||= info.source;
  if (unsure) app.needsReview = true;
  if (app.status === 'saved' && info.status === 'applied') app.appliedAt = mail.date;
  // An older email arriving late must not undo something newer you set by hand.
  const lastManual = app.events.filter((e) => e.via !== 'email').at(-1);
  if (shouldAdvance(app.status, info.status) && (!lastManual || lastManual.at <= mail.date || app.status === 'saved')) app.status = info.status;
  await app.save();
  return { outcome: 'updated', application: app };
}

async function understand(mail) {
  const info = parseEmail(mail);
  if (!info || info.confident || mail.sent || !config.ai.enabled) return info;
  try {
    const ai = await readEmailWithAi(mail);
    if (!ai.about_my_application) return null;
    const company = ai.company || info.company;
    return { ...info, status: ai.status, company, role: ai.role || info.role, confident: Boolean(ai.company && ai.role) };
  } catch (err) {
    console.error('AI email reading failed:', err.message);
    return info;
  }
}

export async function syncEmail(user, call) {
  const startedAt = new Date();
  const ids = await listJobMail(call, user.emailSync?.lastAt);
  const done = new Set((await EmailRecord.find({ user: user._id, gmailId: { $in: ids } }, 'gmailId')).map((r) => r.gmailId));
  const fresh = ids.filter((id) => !done.has(id));

  const mails = [];
  for (let i = 0; i < fresh.length; i += 8) {
    mails.push(...await Promise.all(fresh.slice(i, i + 8).map((id) => getMessage(call, id))));
  }
  // Oldest first, so "applied" is recorded before "interview".
  mails.sort((a, b) => a.date - b.date);

  const result = { checked: mails.length, created: 0, updated: 0 };
  for (const mail of mails) {
    const info = await understand(mail);
    const { outcome, application } = info ? await applyEmail(user, mail, info) : { outcome: 'ignored' };
    await EmailRecord.create({ user: user._id, gmailId: mail.id, outcome, application: application?._id });
    if (outcome !== 'ignored') result[outcome]++;
  }
  user.set('emailSync', { lastAt: startedAt, error: undefined });
  return result;
}
