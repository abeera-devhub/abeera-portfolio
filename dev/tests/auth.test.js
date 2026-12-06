// Tests login, authenticator-app MFA and permissions with the real supabase-js library
// against the offline Supabase stand-in (database permissions + RLS are the real schema.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { totp } from '../lib/totp.js';
import { startServer, seed } from './_server.js';

let server;
let url;
const client = () => createClient(url, seed.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function saveLead() {
  const res = await fetch(`${server.base}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: server.base, 'X-Forwarded-For': `192.0.2.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({ submissionId: randomUUID(), name: 'Test', email: 't@example.com', subject: 'Hi', message: 'A message that is long enough.' }),
  });
  assert.equal(res.status, 200);
}

async function signInWithMfa(supabase, account) {
  const { error } = await supabase.auth.signInWithPassword(account);
  assert.equal(error, null);
  const { data: factors } = await supabase.auth.mfa.listFactors();
  let factorId = factors.totp[0]?.id;
  let secret = null;
  if (!factorId) {
    const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `test-${randomUUID()}` });
    assert.equal(enrollError, null);
    factorId = enrolled.id;
    secret = enrolled.totp.secret;
    assert.match(enrolled.totp.qr_code, /^data:image\/svg\+xml/);
  }
  return { factorId, secret };
}

before(async () => {
  server = await startServer(8712);
  url = `${server.base}/mock-supabase`;
  await saveLead();
  await saveLead();
});
after(() => server?.stop());

test('no public registration: sign-up is refused', async () => {
  const { error } = await client().auth.signUp({ email: 'new@portfolio.test', password: 'whatever-123456' });
  assert.ok(error);
  assert.match(error.message, /not allowed/i);
});

test('wrong password is refused', async () => {
  const { error } = await client().auth.signInWithPassword({ email: seed.admin.email, password: 'wrong-password' });
  assert.match(error.message, /Invalid login credentials/);
});

test('visitors without a login cannot read leads', async () => {
  const { data, error } = await client().from('leads').select('*');
  assert.ok(error || data.length === 0);
  assert.equal(error?.code, '42501');
});

test('admin: password only (aal1) gives no leads; after the authenticator code (aal2) leads are visible and manageable', async () => {
  const supabase = client();
  const { factorId, secret } = await signInWithMfa(supabase, seed.admin);

  let aal = (await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data;
  assert.equal(aal.currentLevel, 'aal1');
  const before = await supabase.from('leads').select('*');
  assert.deepEqual(before.data, []);
  assert.equal((await supabase.rpc('is_admin')).data, false);

  // Wrong code first
  const challenge1 = await supabase.auth.mfa.challenge({ factorId });
  const wrong = await supabase.auth.mfa.verify({ factorId, challengeId: challenge1.data.id, code: '000000' === totp(secret) ? '111111' : '000000' });
  assert.match(wrong.error.message, /Invalid TOTP/);

  const challenge = await supabase.auth.mfa.challenge({ factorId });
  const verified = await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: totp(secret) });
  assert.equal(verified.error, null);
  aal = (await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data;
  assert.equal(aal.currentLevel, 'aal2');
  assert.equal((await supabase.rpc('is_admin')).data, true);

  const { data: leads } = await supabase.from('leads').select('*').order('created_at', { ascending: false });
  assert.ok(leads.length >= 2);

  const target = leads[0];
  const upd = await supabase.from('leads').update({ status: 'read', notes: 'Private note' }).eq('id', target.id).select();
  assert.equal(upd.error, null);
  assert.deepEqual([upd.data[0].status, upd.data[0].notes], ['read', 'Private note']);

  const forbidden = await supabase.from('leads').update({ message: 'tampered' }).eq('id', target.id).select();
  assert.equal(forbidden.error?.code, '42501');

  const del = await supabase.from('leads').delete().eq('id', leads[1].id).select('id');
  assert.equal(del.error, null);
  assert.equal(del.data.length, 1);

  // Next login: the factor is verified now, so the dashboard asks for a code instead of enrolling again
  const second = client();
  await second.auth.signInWithPassword(seed.admin);
  const next = (await second.auth.mfa.getAuthenticatorAssuranceLevel()).data;
  assert.deepEqual([next.currentLevel, next.nextLevel], ['aal1', 'aal2']);
  const enrollAgain = await second.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'sneaky' });
  assert.ok(enrollAgain.error, 'adding another authenticator needs the existing one first');

  await supabase.auth.signOut();
  const afterSignOut = await supabase.from('leads').select('*');
  assert.ok(afterSignOut.error || afterSignOut.data.length === 0);
});

test('a real account that is not an admin sees nothing, even after MFA', async () => {
  const supabase = client();
  const { factorId, secret } = await signInWithMfa(supabase, seed.notAdmin);
  const challenge = await supabase.auth.mfa.challenge({ factorId });
  await supabase.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code: totp(secret) });
  assert.equal((await supabase.auth.mfa.getAuthenticatorAssuranceLevel()).data.currentLevel, 'aal2');
  assert.equal((await supabase.rpc('is_admin')).data, false);
  assert.deepEqual((await supabase.from('leads').select('*')).data, []);
  const del = await supabase.from('leads').delete().neq('id', randomUUID()).select('id');
  assert.deepEqual(del.data, []);
});

test('signed-in users cannot call the server-only save function directly', async () => {
  const { error } = await client().rpc('submit_lead', {
    p_submission_id: randomUUID(), p_name: 'x', p_email: 'x@y.zz', p_subject: 's', p_message: 'long enough text', p_ip_hash: 'h', p_user_agent: 'u',
  });
  assert.equal(error?.code, '42501');
});
