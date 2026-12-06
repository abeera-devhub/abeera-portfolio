// Tests the /api functions through the local dev server and the offline Supabase stand-in.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { startServer, seed } from './_server.js';

let server;
let ipCounter = 0;
const nextIp = () => `203.0.113.${(ipCounter += 1)}`;

function post(path, body, { origin, ip = nextIp(), headers = {} } = {}) {
  return fetch(`${server.base}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin ?? server.base, 'X-Forwarded-For': ip, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const goodLead = (extra = {}) => ({
  submissionId: randomUUID(), name: 'Sara Khan', email: 'Sara@Example.com', subject: 'Internship',
  message: 'Hello Abeera, I would like to talk about an internship.', botcheck: false, ...extra,
});

async function readLeadsAsService() {
  const db = createClient(`${server.base}/mock-supabase`, seed.serviceKey, { auth: { persistSession: false } });
  const { data, error } = await db.from('leads').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

before(async () => { server = await startServer(8711); });
after(() => server?.stop());

test('valid message is saved once, cleaned, with email status pending', async () => {
  const lead = goodLead({ name: '  Sara\u0007 Khan  ', message: 'Line one\r\nLine two is long enough' });
  const res = await post('/api/contact', lead);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, saved: true });
  assert.equal(res.headers.get('cache-control'), 'no-store');

  const again = await post('/api/contact', lead); // same submission id, e.g. a retry
  assert.equal(again.status, 200);

  const rows = (await readLeadsAsService()).filter((r) => r.submission_id === lead.submissionId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'Sara  Khan');
  assert.equal(rows[0].email, 'sara@example.com');
  assert.equal(rows[0].message, 'Line one\nLine two is long enough');
  assert.equal(rows[0].email_status, 'pending');
  assert.match(rows[0].ip_hash, /^[0-9a-f]{64}$/); // a hash, never the IP itself
});

test('HTML in a message is stored as plain text, unchanged', async () => {
  const lead = goodLead({ message: '<img src=x onerror=alert(1)> <script>alert(2)</script>' });
  assert.equal((await post('/api/contact', lead)).status, 200);
  const row = (await readLeadsAsService()).find((r) => r.submission_id === lead.submissionId);
  assert.equal(row.message, lead.message);
});

test('invalid input is rejected with field errors', async () => {
  const res = await post('/api/contact', goodLead({ email: 'not-an-email', message: 'short', subject: '', name: 'x'.repeat(101), submissionId: 'abc' }));
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.deepEqual(Object.keys(body.fields).sort(), ['email', 'message', 'name', 'subject', 'submissionId']);
  assert.equal((await post('/api/contact', 'not json')).status, 400);
});

test('spam trap: a ticked botcheck gets a quiet OK and nothing is saved', async () => {
  const lead = goodLead({ botcheck: true });
  const res = await post('/api/contact', lead);
  assert.equal(res.status, 200);
  assert.equal((await readLeadsAsService()).some((r) => r.submission_id === lead.submissionId), false);
});

test('posts from another website are refused; only POST is allowed', async () => {
  assert.equal((await post('/api/contact', goodLead(), { origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/contact-email-status', { submissionId: randomUUID(), status: 'accepted' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(`${server.base}/api/contact`)).status, 405);
});

test('oversized request is refused', async () => {
  const res = await post('/api/contact', goodLead({ message: 'x'.repeat(25000) }));
  assert.equal(res.status, 413);
});

test('rate limit: the 6th message from one visitor within 10 minutes gets 429', async () => {
  const ip = '198.51.100.7';
  for (let i = 0; i < 5; i += 1) assert.equal((await post('/api/contact', goodLead(), { ip })).status, 200);
  const res = await post('/api/contact', goodLead(), { ip });
  assert.equal(res.status, 429);
  assert.equal((await post('/api/contact', goodLead(), { ip: '198.51.100.8' })).status, 200);
});

test('email status: accepted / failed are recorded; anything else is refused', async () => {
  const a = goodLead();
  const b = goodLead();
  await post('/api/contact', a);
  await post('/api/contact', b);
  assert.equal((await post('/api/contact-email-status', { submissionId: a.submissionId, status: 'accepted' })).status, 200);
  assert.equal((await post('/api/contact-email-status', { submissionId: b.submissionId, status: 'failed', error: 'Web3Forms: invalid access key' })).status, 200);
  assert.equal((await post('/api/contact-email-status', { submissionId: b.submissionId, status: 'delivered' })).status, 400);
  const rows = await readLeadsAsService();
  assert.equal(rows.find((r) => r.submission_id === a.submissionId).email_status, 'accepted');
  const failed = rows.find((r) => r.submission_id === b.submissionId);
  assert.deepEqual([failed.email_status, failed.email_error], ['failed', 'Web3Forms: invalid access key']);
});

test('database down: /api/contact answers 503 after retrying, and works again when it is back', async () => {
  await fetch(`${server.base}/__dev/database?down=1`);
  const started = Date.now();
  const res = await post('/api/contact', goodLead());
  assert.equal(res.status, 503);
  assert.ok(Date.now() - started >= 900, 'should have waited for 2 retries');
  await fetch(`${server.base}/__dev/database?down=0`);
  assert.equal((await post('/api/contact', goodLead())).status, 200);
});

test('admin-config gives only the public URL and public key, never the secret key', async () => {
  const res = await fetch(`${server.base}/api/admin-config`);
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(JSON.parse(text)).sort(), ['supabaseAnonKey', 'supabaseUrl']);
  assert.equal(text.includes(seed.serviceKey), false);
});

test('private folders are not served; /admin has noindex and anti-framing headers', async () => {
  for (const p of ['/dev/mock-seed.json', '/supabase/schema.sql', '/api/_lib/helpers.js', '/.env.local', '/.git/config']) {
    assert.equal((await fetch(`${server.base}${p}`)).status, 404, p);
  }
  const admin = await fetch(`${server.base}/admin/`);
  assert.equal(admin.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.equal(admin.headers.get('x-frame-options'), 'DENY');
  assert.match(admin.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const home = await fetch(`${server.base}/`);
  assert.equal(home.headers.get('x-robots-tag'), null); // the portfolio itself stays indexable
});
