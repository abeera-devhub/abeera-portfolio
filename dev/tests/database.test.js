// Tests supabase/schema.sql in a local Postgres: permissions, RLS, MFA level, duplicates, rate limits.
// Run: cd dev && npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createDatabase, asRole } from '../lib/database.js';

let pg;
const adminId = randomUUID();
const otherUserId = randomUUID();
const adminAal2 = { sub: adminId, role: 'authenticated', aal: 'aal2' };
const adminAal1 = { sub: adminId, role: 'authenticated', aal: 'aal1' };
const otherAal2 = { sub: otherUserId, role: 'authenticated', aal: 'aal2' };

function submit(tx, overrides = {}) {
  const v = {
    id: randomUUID(), name: 'Test Visitor', email: 'visitor@example.com', subject: 'Hello',
    message: 'This is a test message.', ip: 'hash-a', ua: 'test-agent', ...overrides,
  };
  return tx.query('select * from public.submit_lead($1,$2,$3,$4,$5,$6,$7)', [v.id, v.name, v.email, v.subject, v.message, v.ip, v.ua]);
}

async function expectError(promise, pattern) {
  await assert.rejects(promise, (err) => {
    assert.match(String(err.message), pattern);
    return true;
  });
}

before(async () => {
  pg = await createDatabase();
  await pg.query(`insert into auth.users (id, email, password) values ($1, 'admin@test.local', 'x'), ($2, 'other@test.local', 'x')`, [adminId, otherUserId]);
  await pg.query('insert into public.admins (user_id) values ($1)', [adminId]);
});

test('server (service role) can save a lead, and the same submission id never makes a duplicate', async () => {
  const id = randomUUID();
  const first = await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { id }));
  assert.equal(first.rows[0].duplicate, false);
  const again = await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { id }));
  assert.equal(again.rows[0].duplicate, true);
  assert.equal(again.rows[0].lead_id, first.rows[0].lead_id);
  const { rows } = await pg.query('select count(*)::int as n, min(status) as status, min(email_status) as email_status from public.leads where submission_id = $1', [id]);
  assert.deepEqual(rows[0], { n: 1, status: 'new', email_status: 'pending' });
});

test('visitors (anon) cannot read, write or call the server-only functions', async () => {
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => tx.query('select * from public.leads')), /permission denied/);
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => submit(tx)), /permission denied/);
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => tx.query(`insert into public.leads (submission_id, name, email, subject, message) values (gen_random_uuid(), 'a', 'a@b.cd', 's', 'long enough message')`)), /permission denied/);
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => tx.query(`select public.set_email_status(gen_random_uuid(), 'accepted')`)), /permission denied/);
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => tx.query('select public.is_admin()')), /permission denied/);
  await expectError(asRole(pg, 'anon', { role: 'anon' }, (tx) => tx.query('select * from public.admins')), /permission denied/);
});

test('signed-in users cannot insert leads or call the server-only functions, even admins', async () => {
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => submit(tx)), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`insert into public.leads (submission_id, name, email, subject, message) values (gen_random_uuid(), 'a', 'a@b.cd', 's', 'long enough message')`)), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`select public.set_email_status(gen_random_uuid(), 'accepted')`)), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query('select * from public.admins')), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`insert into public.admins (user_id) values ('${otherUserId}')`)), /permission denied/);
});

test('admin who has NOT passed the authenticator step (aal1) sees no leads and changes nothing', async () => {
  const { rows } = await asRole(pg, 'authenticated', adminAal1, (tx) => tx.query('select * from public.leads'));
  assert.equal(rows.length, 0);
  const isAdmin = await asRole(pg, 'authenticated', adminAal1, (tx) => tx.query('select public.is_admin() as ok'));
  assert.equal(isAdmin.rows[0].ok, false);
  const upd = await asRole(pg, 'authenticated', adminAal1, (tx) => tx.query(`update public.leads set status = 'archived'`));
  assert.equal(upd.affectedRows, 0);
  const del = await asRole(pg, 'authenticated', adminAal1, (tx) => tx.query('delete from public.leads'));
  assert.equal(del.affectedRows, 0);
});

test('a signed-in account that is not in the admins list sees nothing, even with MFA', async () => {
  const { rows } = await asRole(pg, 'authenticated', otherAal2, (tx) => tx.query('select * from public.leads'));
  assert.equal(rows.length, 0);
  const del = await asRole(pg, 'authenticated', otherAal2, (tx) => tx.query('delete from public.leads'));
  assert.equal(del.affectedRows, 0);
});

test('admin with MFA (aal2) can read leads and change only status and notes', async () => {
  const { rows } = await asRole(pg, 'authenticated', adminAal2, (tx) => tx.query('select * from public.leads'));
  assert.ok(rows.length >= 1);
  const lead = rows[0];
  const upd = await asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`update public.leads set status = 'replied', notes = 'Called back' where id = $1 returning status, notes, updated_at > created_at as touched`, [lead.id]));
  assert.deepEqual(upd.rows[0], { status: 'replied', notes: 'Called back', touched: true });
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`update public.leads set message = 'changed' where id = $1`, [lead.id])), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`update public.leads set email_status = 'accepted' where id = $1`, [lead.id])), /permission denied/);
  await expectError(asRole(pg, 'authenticated', adminAal2, (tx) => tx.query(`update public.leads set status = 'deleted' where id = $1`, [lead.id])), /check constraint/);
});

test('admin with MFA can delete a lead', async () => {
  const saved = await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'hash-delete' }));
  const del = await asRole(pg, 'authenticated', adminAal2, (tx) => tx.query('delete from public.leads where id = $1', [saved.rows[0].lead_id]));
  assert.equal(del.affectedRows, 1);
});

test('email status: set once from pending, only accepted/failed, error text kept only for failures', async () => {
  const id = randomUUID();
  await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { id, ip: 'hash-email' }));
  const set = (status, error) => asRole(pg, 'service_role', { role: 'service_role' }, (tx) => tx.query('select public.set_email_status($1, $2, $3) as ok', [id, status, error]));
  await expectError(set('delivered', null), /invalid_status/);
  assert.equal((await set('failed', 'Web3Forms said no')).rows[0].ok, true);
  assert.equal((await set('accepted', null)).rows[0].ok, false); // already decided, not pending any more
  const { rows } = await pg.query('select email_status, email_error from public.leads where submission_id = $1', [id]);
  assert.deepEqual(rows[0], { email_status: 'failed', email_error: 'Web3Forms said no' });
});

test('rate limit: 5 per 10 minutes for one visitor, others unaffected', async () => {
  for (let i = 0; i < 5; i += 1) {
    await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'hash-busy' }));
  }
  await expectError(asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'hash-busy' })), /rate_limited/);
  const other = await asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'hash-calm' }));
  assert.equal(other.rows[0].duplicate, false);
});

test('rate limit: 100 per hour in total', async () => {
  const db = await createDatabase();
  await db.exec(`insert into public.leads (submission_id, name, email, subject, message, ip_hash)
                 select gen_random_uuid(), 'n', 'a@b.cd', 's', 'long enough message', 'h' || g from generate_series(1, 100) g`);
  await expectError(asRole(db, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'fresh' })), /rate_limited/);
});

test('database rejects bad data even if the server check were skipped', async () => {
  await expectError(asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { message: 'short', ip: 'hash-x' })), /check constraint/);
  await expectError(asRole(pg, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { name: 'x'.repeat(101), ip: 'hash-x' })), /check constraint/);
});

test('works the same in a project where new tables are NOT exposed automatically', async () => {
  const db = await createDatabase({ defaultGrants: false });
  const admin = randomUUID();
  await db.query(`insert into auth.users (id, email, password) values ($1, 'a@test.local', 'x')`, [admin]);
  await db.query('insert into public.admins (user_id) values ($1)', [admin]);
  const saved = await asRole(db, 'service_role', { role: 'service_role' }, (tx) => submit(tx, { ip: 'no-defaults' }));
  assert.equal(saved.rows[0].duplicate, false);
  const claims = { sub: admin, role: 'authenticated', aal: 'aal2' };
  const read = await asRole(db, 'authenticated', claims, (tx) => tx.query('select id from public.leads'));
  assert.equal(read.rows.length, 1);
  const upd = await asRole(db, 'authenticated', claims, (tx) => tx.query(`update public.leads set status = 'read'`));
  assert.equal(upd.affectedRows, 1);
  await expectError(asRole(db, 'anon', { role: 'anon' }, (tx) => tx.query('select * from public.leads')), /permission denied/);
});
