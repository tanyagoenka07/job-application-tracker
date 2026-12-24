import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakes } from './fakes.js';

const DAY = 86_400_000;
const fakes = await startFakes();
const { state } = fakes;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tracker-test-'));
Object.assign(process.env, {
  DATA_DIR: dataDir, MONGODB_URI: '', JWT_SECRET: 'test-jwt', ENCRYPTION_KEY: 'test-key', CRON_SECRET: 'cron', ALLOWED_EMAILS: '',
  GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_TOKEN_URL: `${fakes.url}/token`, GOOGLE_REVOKE_URL: `${fakes.url}/revoke`,
  GMAIL_API_URL: `${fakes.url}/gmail`, SHEETS_API_URL: `${fakes.url}/sheets`, ANTHROPIC_API_KEY: 'test', ANTHROPIC_BASE_URL: fakes.url,
});
const { default: app } = await import('../src/app.js');
const { connectDb, disconnectDb } = await import('../src/db.js');
const { User } = await import('../src/models.js');

let server;
let base;
before(async () => {
  await connectDb();
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  server.closeAllConnections();
  fakes.close();
  await disconnectDb();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => Object.assign(state, { mail: [], sheet: null, tokenError: null, failNext: 0, failSheetWrites: false, ai: null, aiRequests: [], queries: [] }));

/** A browser-like client with its own cookies. */
function client() {
  const jar = new Map();
  const call = async (method, url, data, headers = {}) => {
    const raw = Buffer.isBuffer(data);
    const res = await fetch(base + url, {
      method, redirect: 'manual',
      headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), ...(data && { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...headers },
      body: data && (raw ? data : JSON.stringify(data)),
    });
    for (const c of res.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar.set(k, v); }
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json, location: res.headers.get('location') };
  };
  return { jar, get: (u, h) => call('GET', u, null, h), post: (u, d) => call('POST', u, d), patch: (u, d) => call('PATCH', u, d), del: (u) => call('DELETE', u) };
}
let n = 0;
async function newUser({ google = false } = {}) {
  const c = client();
  c.email = `user${++n}@example.com`;
  const r = await c.post('/api/auth/register', { email: c.email, password: 'long-password', name: 'T' });
  assert.equal(r.status, 201);
  if (google) {
    const { body } = await c.post('/api/google/connect');
    const done = await c.get(`/api/google/callback?code=abc&state=${new URL(body.url).searchParams.get('state')}`);
    assert.match(done.location, /connected=1/);
  }
  return c;
}
const apps = async (c) => (await c.get('/api/applications')).body;
const linkedIn = (company, role, daysAgo, extra = {}) => ({
  id: `m${++n}`, date: Date.now() - daysAgo * DAY, from: 'LinkedIn <jobs-noreply@linkedin.com>', subject: `T, your application was sent to ${company}`,
  text: `Your application was sent to ${company}\n\n${role}\n${company} · Bengaluru, India\n`, ...extra,
});

test('accounts: log in, wrong password, no session, and separate data', async () => {
  const a = await newUser();
  const b = await newUser();
  assert.equal((await client().get('/api/applications')).status, 401);
  assert.equal((await client().post('/api/auth/login', { email: a.email, password: 'wrong-password' })).status, 401);
  assert.equal((await client().post('/api/auth/login', { email: { $gt: '' }, password: 'x' })).status, 400);
  const { body } = await a.post('/api/applications', { company: 'Contoso', role: 'SDE' });
  assert.equal((await apps(b)).length, 0);
  assert.equal((await b.patch(`/api/applications/${body._id}`, { notes: 'x' })).status, 404);
  await b.del(`/api/applications/${body._id}`);
  assert.equal((await apps(a)).length, 1);
});

test('email sync: builds the history of one application and never repeats itself', async () => {
  const c = await newUser({ google: true });
  state.mail = [
    { id: 'int', date: Date.now() - 2 * DAY, from: 'Asha <asha@northwindlabs.com>', subject: 'Interview for Backend Developer at Northwind Labs', text: 'We would like to schedule a technical interview with our team on Friday.' },
    linkedIn('Northwind Labs', 'Backend Developer', 10),
    { id: 'ack', date: Date.now() - 9 * DAY, from: 'Northwind Labs Careers <careers@northwindlabs.com>', subject: 'Thank you for applying to Northwind Labs', html: '<style>x{}</style><p>Thank you for applying to the Backend Developer position at Northwind Labs.</p><p>If shortlisted, we&#39;ll schedule an interview.</p>' },
    linkedIn('Contoso', 'Data Analyst', 5),
    { id: 'alert', date: Date.now() - DAY, from: 'LinkedIn <jobalerts-noreply@linkedin.com>', subject: '10 new jobs for you', text: 'Thank you for applying. Contoso is hiring.' },
  ];
  state.failNext = 1; // Google is briefly busy, and the app retries
  const first = await c.post('/api/sync', {});
  assert.deepEqual(first.body.result.email, { checked: 5, created: 2, updated: 2 });
  const list = await apps(c);
  const nw = list.find((a) => a.company === 'Northwind Labs');
  assert.equal(nw.status, 'interview');
  assert.deepEqual(nw.events.map((e) => e.status), ['applied', 'applied', 'interview']);
  assert.equal(nw.location, 'Bengaluru, India');
  const again = await c.post('/api/sync', {});
  assert.equal(again.body.result.email.checked, 0);
  assert.equal((await apps(c)).length, 2);

  await c.del(`/api/applications/${nw._id}`);
  await c.post('/api/sync', {});
  assert.equal((await apps(c)).length, 1, 'a deleted application stays deleted');
});

test('email sync: a status set by hand is not undone by an older email', async () => {
  const c = await newUser({ google: true });
  state.mail = [linkedIn('Contoso', 'SDE', 5)];
  await c.post('/api/sync', {});
  const [a] = await apps(c);
  await c.patch(`/api/applications/${a._id}`, { status: 'withdrawn' });
  state.mail.push({ id: `late${n}`, threadId: 't', date: Date.now() - DAY, from: 'Contoso <hr@contoso.com>', subject: 'Coding test for SDE at Contoso', text: 'Please complete the coding test for the SDE position at Contoso.' });
  await c.post('/api/sync', {});
  assert.equal((await apps(c))[0].status, 'withdrawn');
});

test('email sync: two roles at one company stay separate', async () => {
  const c = await newUser({ google: true });
  state.mail = [linkedIn('Contoso', 'Backend Developer', 5), linkedIn('Contoso', 'Data Scientist', 4)];
  await c.post('/api/sync', {});
  assert.equal((await apps(c)).length, 2);
});

test('email sync: AI fills in what the rules could not read, and can reject a false match', async () => {
  const c = await newUser({ google: true });
  const vague = { id: `v${++n}`, date: Date.now() - DAY, from: 'Talent <no-reply@smartrecruiters.com>', subject: 'Thank you for your application', text: 'Hello, we have received your application for the position of SDE.' };
  state.ai = { body: { about_my_application: true, status: 'applied', company: 'Adatum', role: 'SDE' } };
  state.mail = [vague];
  await c.post('/api/sync', {});
  assert.deepEqual((await apps(c)).map((a) => [a.company, a.role, a.needsReview]), [['Adatum', 'SDE', false]]);
  state.ai = { body: { about_my_application: false, status: 'applied', company: '', role: '' } };
  state.mail.push({ ...vague, id: `v${++n}` });
  await c.post('/api/sync', {});
  assert.equal((await apps(c)).length, 1);
});

test('google: tokens are encrypted, and expired access asks to reconnect', async () => {
  const c = await newUser({ google: true });
  const user = await User.findOne({ email: c.email });
  assert.ok(!user.google.refreshToken.includes('refresh-secret'));
  state.tokenError = 'invalid_grant';
  const r = await c.post('/api/sync', {});
  assert.equal(r.body.user.google.needsReconnect, true);
  assert.match(r.body.result.error, /Connect Google again/);
  const other = await newUser();
  const { body } = await c.post('/api/google/connect');
  const stolen = await other.get(`/api/google/callback?code=abc&state=${new URL(body.url).searchParams.get('state')}`);
  assert.doesNotMatch(stolen.location, /connected=1/, 'a sign-in link only works for the person who started it');
});

test('sheet: writes, reads edits back, imports new rows and removes deleted ones', async () => {
  const c = await newUser({ google: true });
  await c.post('/api/applications', { company: 'Contoso', role: 'SDE', appliedAt: '2026-12-01' });
  await c.post('/api/applications', { company: 'Tailspin', role: 'React Developer', appliedAt: '2026-12-02', notes: '=1+1' });
  await c.post('/api/sync', { email: false });
  assert.deepEqual(state.sheet.map((r) => r[0]), ['Company', 'Contoso', 'Tailspin']);

  state.sheet[1][2] = 'Interview';      // edited in the sheet
  state.sheet[1][3] = '05/12/2026';     // day first, as Sheets may show it in India
  state.sheet[2][2] = 'nonsense';       // not a status
  state.sheet.push(['Adatum', 'Analyst', 'Rejected', '2026-11-20']); // added by hand
  const contoso = (await apps(c)).find((a) => a.company === 'Contoso');
  await c.patch(`/api/applications/${contoso._id}`, { notes: 'from the app' }); // edited in the app meanwhile
  const { body } = await c.post('/api/sync', { email: false });
  assert.deepEqual(body.result.sheet, { imported: 1, edited: 1, rejected: 1, written: 3 });

  const list = Object.fromEntries((await apps(c)).map((a) => [a.company, a]));
  assert.equal(list.Contoso.status, 'interview');
  assert.equal(list.Contoso.appliedAt.slice(0, 10), '2026-12-05');
  assert.equal(list.Contoso.notes, 'from the app');
  assert.equal(list.Tailspin.status, 'applied');
  assert.equal(list.Adatum.status, 'rejected');
  assert.equal(state.sheet[1][8], 'from the app');
  assert.equal(state.sheet[2][2], 'Applied');
  assert.equal(state.sheet[3][10], list.Adatum._id);

  assert.equal((await c.post('/api/sync', { email: false })).body.result.sheet.written, 0, 'nothing to do the second time');
  await c.del(`/api/applications/${list.Contoso._id}`);
  await c.post('/api/sync', { email: false });
  assert.deepEqual(state.sheet.map((r) => r[0]), ['Company', 'Tailspin', 'Adatum']);

  state.sheet = null; // the sheet was deleted in Drive
  await c.post('/api/sync', { email: false });
  assert.equal(state.sheet.length, 3, 'a new backup is made');
});

test('sheet: a failed write loses no edits', async () => {
  const c = await newUser({ google: true });
  await c.post('/api/applications', { company: 'Contoso', role: 'SDE' });
  await c.post('/api/sync', { email: false });
  state.sheet[1][8] = 'edited in the sheet';
  state.sheet[1][9] = 'x'; // forces a write
  state.failSheetWrites = true;
  assert.match((await c.post('/api/sync', { email: false })).body.result.sheet.error, /write failed/);
  state.sheet[1][8] = 'edited again';
  state.failSheetWrites = false;
  await c.post('/api/sync', { email: false });
  assert.equal((await apps(c))[0].notes, 'edited again');
  assert.equal(state.sheet[1][8], 'edited again');
});

const resumeText = 'Skills\nReact, Node.js, MongoDB, Docker (basic)\nExperience\nBuilt a React dashboard and a Node.js API for invoices at Fabrikam, used by the finance team every day.';
const jobDescription = 'Company: Contoso\nRole: Full Stack Developer\nRequirements:\n- React and Node.js\n- Docker\n- Kubernetes\nNice to have: Redis';

test('matching: AI result, with dishonest edits removed', async () => {
  const c = await newUser();
  const resume = (await c.post('/api/resumes', { name: 'Main', text: resumeText })).body;
  state.ai = { body: {
    company: 'Contoso', role: 'Full Stack Developer', summary: 'Good fit.',
    requirements: [
      { text: 'React', importance: 'must', status: 'met', evidence: 'React dashboard' },
      { text: 'Docker', importance: 'must', status: 'partial', evidence: 'listed as basic' },
      { text: 'Kubernetes', importance: 'must', status: 'missing', evidence: '' },
      { text: 'Redis', importance: 'nice', status: 'missing', evidence: '' },
    ],
    changes: [
      { section: 'Experience', before: 'Built a React dashboard', after: 'Built a React dashboard, packaged with Docker', why: 'Shows Docker', requirements: [1, 2] },
      { section: 'Experience', before: '', after: 'Deployed services on Kubernetes', why: 'Invented', requirements: [2] },
      { section: 'Summary', before: 'text that is not there', after: 'Full stack developer', why: 'Clearer', requirements: [99] },
    ],
  } };
  const { status, body } = await c.post('/api/analyses', { resume: resume._id, jobDescription });
  assert.equal(status, 201);
  assert.equal(body.engine, 'ai');
  assert.equal(body.score, 45); // (3 + 1.5) / 10
  assert.equal(body.potentialScore, 60); // Docker fully shown
  assert.deepEqual(body.changes.map((x) => x.after), ['Built a React dashboard, packaged with Docker', 'Full stack developer']);
  assert.deepEqual(body.changes[0].requirements, [1]);
  assert.equal(body.changes[1].before, '');
  assert.equal(state.aiRequests[0].model, 'claude-opus-5-6');
  const saved = (await c.post('/api/applications', { company: 'Contoso', role: 'Full Stack Developer', status: 'saved', analysis: body._id })).body;
  assert.equal(saved.score, 45);
});

test('matching: falls back to keywords when the AI is down or refuses', async () => {
  const c = await newUser();
  const resume = (await c.post('/api/resumes', { name: 'Main', text: resumeText })).body;
  for (const ai of [null, { stop: 'refusal', body: {} }]) {
    state.ai = ai;
    const { body } = await c.post('/api/analyses', { resume: resume._id, jobDescription });
    assert.equal(body.engine, 'keywords');
    assert.ok(body.notice);
    assert.deepEqual(Object.fromEntries(body.requirements.map((r) => [r.text, `${r.importance} ${r.status}`])), {
      React: 'must met', 'Node.js': 'must met', Docker: 'must partial', Kubernetes: 'must partial', Redis: 'nice missing',
    });
  }
});

test('resumes: rejects files that are not resumes', async () => {
  const c = await newUser();
  assert.equal((await c.post('/api/resumes/upload?name=x.pdf', Buffer.from('hello'))).status, 400);
  assert.equal((await c.post('/api/resumes/upload?name=x.pdf', Buffer.from('%PDF-1.4 broken'))).status, 400);
  assert.equal((await c.post('/api/resumes/upload?name=x.docx', Buffer.from('PK broken'))).status, 400);
  assert.equal((await c.post('/api/resumes/upload?name=x.pdf', Buffer.alloc(5_000_000))).status, 413);
});

test('safety: bad links, spreadsheet formulas and the scheduler key', async () => {
  const c = await newUser();
  assert.equal((await c.post('/api/applications', { company: 'X', jobUrl: 'javascript:alert(1)' })).status, 400);
  await c.post('/api/applications', { company: '=HYPERLINK("http://x")' });
  assert.match((await c.get('/api/applications.csv')).body, /"'=HYPERLINK/);
  assert.equal((await c.get('/api/cron/sync')).status, 401);
  assert.equal((await c.get('/api/cron/sync', { authorization: 'Bearer cron' })).status, 200);
});
