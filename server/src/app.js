import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { z } from 'zod';
import { STATUSES } from '../../shared/statuses.js';
import { config } from './config.js';
import { connectDb } from './db.js';
import { authUrl, connect, disconnect, googleConfigured } from './google.js';
import { body, endSession, httpError, requireUser, startSession } from './http.js';
import { analyse } from './matcher.js';
import { Analysis, Application, EmailRecord, Resume, User } from './models.js';
import { extractText } from './resumeText.js';
import { syncEveryone, syncUser } from './sync.js';

const app = express();
app.disable('x-powered-by');
if (config.production) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
  next();
});
app.use('/api', cookieParser(), express.json({ limit: '300kb' }), async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  await connectDb();
  next();
});

const limit = (max, message, windowMs = 15 * 60_000) =>
  rateLimit({ windowMs, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: message } });
const byUser = (max, message) =>
  rateLimit({ windowMs: 60 * 60_000, limit: max, keyGenerator: (req) => String(req.user._id), message: { error: message } });

const publicUser = (u) => ({
  email: u.email,
  name: u.name,
  google: u.google?.refreshToken ? { email: u.google.email, needsReconnect: u.google.needsReconnect } : null,
  emailSync: { lastAt: u.emailSync?.lastAt, error: u.emailSync?.error },
  sheet: u.sheet?.id ? { url: u.sheet.url, lastAt: u.sheet.lastAt, error: u.sheet.error } : null,
  features: { google: googleConfigured(), ai: config.ai.enabled },
});

/* Accounts */
const authLimit = limit(20, 'Too many attempts. Wait 15 minutes and try again.');
const email = z.email('Enter a valid email address.').trim().toLowerCase();

app.post('/api/auth/register', authLimit, body(z.object({
  name: z.string().trim().max(80).default(''),
  email,
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(72, 'Use at most 72 characters for the password.'),
})), async (req, res) => {
  if (config.allowedEmails.length && !config.allowedEmails.includes(req.body.email)) throw httpError(403, 'Sign-up is closed on this site.');
  if (await User.exists({ email: req.body.email })) throw httpError(409, 'An account with this email already exists. Log in instead.');
  const user = await User.create({ name: req.body.name, email: req.body.email, passwordHash: await bcrypt.hash(req.body.password, 12) });
  startSession(res, user);
  res.status(201).json(publicUser(user));
});

const DUMMY_HASH = bcrypt.hashSync('unused', 12);
app.post('/api/auth/login', authLimit, body(z.object({ email, password: z.string().max(200) })), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  // Compare even when there is no account, so timing does not reveal who has one.
  const ok = await bcrypt.compare(req.body.password, user?.passwordHash || DUMMY_HASH);
  if (!user || !ok) throw httpError(401, 'The email or password is not right.');
  startSession(res, user);
  res.json(publicUser(user));
});
app.post('/api/auth/logout', (req, res) => { endSession(res); res.json({}); });

/* Google's redirect back. The state proves this browser started the request. */
app.get('/api/google/callback', requireUser, async (req, res) => {
  const back = (params) => res.redirect(`${config.appUrl}/settings?${new URLSearchParams(params)}`);
  try {
    const state = jwt.verify(String(req.query.state || ''), config.jwtSecret, { audience: 'google', algorithms: ['HS256'] });
    if (state.sub !== String(req.user._id) || state.nonce !== req.cookies.google_nonce) throw new Error();
  } catch {
    return back({ google: 'That sign-in link expired. Try connecting again.' });
  }
  res.clearCookie('google_nonce');
  if (!req.query.code) return back({ google: 'Google was not connected.' });
  try {
    await connect(req.user, String(req.query.code));
  } catch (err) {
    console.error('Google connect failed:', err.message);
    return back({ google: err.message });
  }
  back({ connected: '1' });
});

/* For a scheduler, when the app is online. */
app.get('/api/cron/sync', async (req, res) => {
  const given = Buffer.from(req.get('authorization') || '');
  const wanted = Buffer.from(`Bearer ${config.cronSecret}`);
  if (!config.cronSecret || given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) throw httpError(401, 'Not allowed.');
  res.json({ users: await syncEveryone() });
});

const api = express.Router();
app.use('/api', api);
api.use(requireUser);
api.param('id', (req, res, next, id) => { if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Not found.'); next(); });

api.get('/me', (req, res) => res.json(publicUser(req.user)));

/* Google */
api.post('/google/connect', (req, res) => {
  if (!googleConfigured()) throw httpError(400, 'Add your Google client ID and secret to server/.env first. The README shows how.');
  const nonce = crypto.randomBytes(16).toString('hex');
  res.cookie('google_nonce', nonce, { httpOnly: true, sameSite: 'lax', secure: config.production, maxAge: 10 * 60_000 });
  res.json({ url: authUrl(jwt.sign({ sub: String(req.user._id), nonce }, config.jwtSecret, { expiresIn: '10m', audience: 'google' })) });
});
api.post('/google/disconnect', async (req, res) => { await disconnect(req.user); res.json(publicUser(req.user)); });
api.post('/sync', limit(60, 'Too many syncs. Wait a few minutes.'), body(z.object({ email: z.boolean().default(true) }).prefault({})), async (req, res) => {
  const result = await syncUser(req.user._id, { email: req.body.email });
  res.json({ result, user: publicUser(await User.findById(req.user._id)) });
});

/* Applications */
const shown = '-sheetRow -user -__v -companyKey';
const link = z.string().trim().max(2000).refine((v) => !v || /^https?:\/\//i.test(v), 'The job link must start with http:// or https://');
const applicationFields = z.object({
  company: z.string().trim().min(1, 'Enter the company name.').max(120),
  role: z.string().trim().max(120),
  status: z.enum(STATUSES),
  appliedAt: z.coerce.date('Enter a valid date.'),
  location: z.string().trim().max(120),
  source: z.string().trim().max(60),
  jobUrl: link,
  notes: z.string().trim().max(5000),
  needsReview: z.boolean(),
}).partial();

api.get('/applications', async (req, res) => {
  res.json(await Application.find({ user: req.user._id }).select(shown).sort({ appliedAt: -1, _id: -1 }).lean());
});
api.post('/applications', body(applicationFields.required({ company: true }).extend({ analysis: z.string().optional() })), async (req, res) => {
  const { analysis: analysisId, ...fields } = req.body;
  const analysis = mongoose.isValidObjectId(analysisId) ? await Analysis.findOne({ _id: analysisId, user: req.user._id }) : null;
  const created = new Application({ ...fields, user: req.user._id, analysis: analysis?._id, score: analysis?.score });
  created.events = [{ status: created.status, at: created.status === 'saved' ? new Date() : created.appliedAt, via: 'manual' }];
  await created.save();
  res.status(201).json(await Application.findById(created._id).select(shown).lean());
});
api.patch('/applications/:id', body(applicationFields), async (req, res) => {
  const found = await Application.findOne({ _id: req.params.id, user: req.user._id });
  if (!found) throw httpError(404, 'This application no longer exists.');
  if (req.body.status && req.body.status !== found.status) {
    if (found.status === 'saved' && !req.body.appliedAt) found.appliedAt = new Date();
    found.events.push({ status: req.body.status, at: new Date(), via: 'manual' });
  }
  found.set(req.body);
  await found.save();
  res.json(await Application.findById(found._id).select(shown).lean());
});
api.delete('/applications/:id', async (req, res) => {
  // The email records stay, so the next sync does not bring a deleted application back.
  await Application.deleteOne({ _id: req.params.id, user: req.user._id });
  res.json({});
});
api.get('/applications.csv', async (req, res) => {
  const { COLUMNS, toRow } = await import('./sheetSync.js');
  const rows = (await Application.find({ user: req.user._id }).sort({ appliedAt: -1 })).map(toRow);
  // A leading quote stops Excel from running text that starts like a formula.
  const cell = (v) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  res.attachment('job-applications.csv').type('text/csv').send(`\ufeff${[COLUMNS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}`);
});

/* Resumes */
const resumeText = z.string().trim().min(100, 'Paste the full resume text (at least 100 characters).').max(40_000, 'This resume is too long.');
const resumeName = z.string().trim().min(1, 'Name this resume.').max(80);
async function addResume(user, name, text) {
  const isDefault = !(await Resume.exists({ user: user._id }));
  return Resume.create({ user: user._id, name, text, isDefault });
}
api.get('/resumes', async (req, res) => res.json(await Resume.find({ user: req.user._id }).sort({ isDefault: -1, updatedAt: -1 }).lean()));
api.post('/resumes', body(z.object({ name: resumeName, text: resumeText })), async (req, res) => {
  res.status(201).json(await addResume(req.user, req.body.name, req.body.text));
});
api.post('/resumes/upload', express.raw({ type: 'application/octet-stream', limit: '4mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, 'Choose a PDF or .docx file.');
  const text = resumeText.parse((await extractText(req.body)).slice(0, 40_000));
  const name = String(req.query.name || 'My resume').replace(/\.(pdf|docx)$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 80) || 'My resume';
  res.status(201).json(await addResume(req.user, name, text));
});
api.patch('/resumes/:id', body(z.object({ name: resumeName, text: resumeText, isDefault: z.literal(true) }).partial()), async (req, res) => {
  const resume = await Resume.findOne({ _id: req.params.id, user: req.user._id });
  if (!resume) throw httpError(404, 'This resume no longer exists.');
  if (req.body.isDefault) await Resume.updateMany({ user: req.user._id }, { isDefault: false });
  res.json(await resume.set(req.body).save());
});
api.delete('/resumes/:id', async (req, res) => {
  const gone = await Resume.findOneAndDelete({ _id: req.params.id, user: req.user._id });
  if (gone?.isDefault) await Resume.findOneAndUpdate({ user: req.user._id }, { isDefault: true }, { sort: { updatedAt: -1 } });
  res.json({});
});

/* Matching a job description */
api.post('/analyses', byUser(40, 'You have checked 40 jobs in the last hour. Try again later.'), body(z.object({
  resume: z.string().refine(mongoose.isValidObjectId, 'Choose a resume.'),
  jobDescription: z.string().trim().min(80, 'Paste the full job description, not just the title.').max(30_000, 'This job description is too long.'),
})), async (req, res) => {
  const resume = await Resume.findOne({ _id: req.body.resume, user: req.user._id });
  if (!resume) throw httpError(404, 'Choose a resume.');
  const result = await analyse(resume.text, req.body.jobDescription);
  if (!result.requirements.length) throw httpError(422, 'No skills or requirements were found in this text. Check that you pasted the whole job description.');
  res.status(201).json(await Analysis.create({ ...result, user: req.user._id, resume: resume._id, resumeName: resume.name, jobDescription: req.body.jobDescription }));
});
api.get('/analyses', async (req, res) => {
  res.json(await Analysis.find({ user: req.user._id }).select('company role score potentialScore resumeName createdAt').sort({ createdAt: -1 }).limit(20).lean());
});
api.get('/analyses/:id', async (req, res) => {
  const found = await Analysis.findOne({ _id: req.params.id, user: req.user._id }).lean();
  if (!found) throw httpError(404, 'This check no longer exists.');
  res.json(found);
});

/* Delete everything */
api.delete('/me', async (req, res) => {
  await disconnect(req.user);
  const mine = { user: req.user._id };
  await Promise.all([Application, Resume, Analysis, EmailRecord].map((m) => m.deleteMany(mine)));
  await req.user.deleteOne();
  endSession(res);
  res.json({});
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

/* The built website, when one process serves both */
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.name === 'ValidationError' || err.name === 'ZodError' ? 400 : 500);
  if (status >= 500) console.error(err);
  const message = err.type === 'entity.too.large' ? 'This file is too large. The limit is 4 MB.'
    : err.name === 'ZodError' ? err.issues[0].message
      : status < 500 ? err.message : 'Something went wrong on the server. Try again.';
  res.status(status).json({ error: message });
});

export default app;
