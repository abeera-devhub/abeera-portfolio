// Starts an in-memory Postgres (PGlite) that behaves like a Supabase project for our schema.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

const shimUrl = new URL('./supabase-shim.sql', import.meta.url);
const schemaUrl = new URL('../../supabase/schema.sql', import.meta.url);

// defaultGrants: false copies a Supabase project where "automatically expose new tables" is switched off
export async function createDatabase({ defaultGrants = true } = {}) {
  const pg = new PGlite();
  let shim = await readFile(shimUrl, 'utf8');
  if (!defaultGrants) shim = shim.split(/\r?\n/).filter((line) => !line.startsWith('alter default privileges')).join('\n');
  await pg.exec(shim);
  await pg.exec(await readFile(schemaUrl, 'utf8'));
  return pg;
}

// Runs `fn(tx)` as a database role with JWT claims, the way PostgREST does for each request.
export async function asRole(pg, role, claims, fn) {
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims || {})]);
    await tx.exec(`set local role ${role}`);
    return fn(tx);
  });
}
