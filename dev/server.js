// Local development server: serves the website like Vercel does (static files + /api functions + vercel.json headers).
//
//   npm start          -> offline mode: a local stand-in for Supabase (test accounts in dev/mock-seed.json)
//   npm run start:real -> uses your real Supabase project from ../.env.local
//
// Local only. Nothing here is deployed (dev/ is listed in .vercelignore).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MOCK = process.argv.includes('--mock');
const PORT = Number(process.env.PORT || 8000);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};
// Never serve these folders/files (Vercel doesn't either: .vercelignore, or they are not public)
const BLOCKED = /^\/(dev|supabase|node_modules|api\/_lib)(\/|$)|\/\./;

/* ---------- Environment ---------- */
function loadEnvFile(file) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !line.trim().startsWith('#')) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return true;
}

let mock = null;
if (MOCK) {
  const seedFile = new URL('./mock-seed.json', import.meta.url);
  if (!existsSync(seedFile)) {
    const pw = () => randomBytes(12).toString('base64url');
    writeFileSync(seedFile, `${JSON.stringify({
      _note: 'Test-only accounts for the offline Supabase stand-in (npm start). Not real accounts; never used with real Supabase.',
      admin: { email: 'admin@portfolio.test', password: pw() },
      notAdmin: { email: 'someone-else@portfolio.test', password: pw() },
      anonKey: 'sb_publishable_local_test_key',
      serviceKey: `sb_secret_local_test_key_${randomBytes(8).toString('hex')}`,
      jwtSecret: randomBytes(32).toString('hex'),
      ipHashSalt: randomBytes(16).toString('hex'),
    }, null, 2)}\n`);
  }
  const seed = JSON.parse(readFileSync(seedFile, 'utf8'));
  const { createDatabase } = await import('./lib/database.js');
  const { createMockSupabase } = await import('./lib/mock-supabase.js');
  const pg = await createDatabase();
  const ids = await pg.query(
    'insert into auth.users (email, password) values ($1, $2), ($3, $4) returning id, email',
    [seed.admin.email, seed.admin.password, seed.notAdmin.email, seed.notAdmin.password],
  );
  await pg.query('insert into public.admins (user_id) values ($1)', [ids.rows.find((r) => r.email === seed.admin.email).id]);
  mock = createMockSupabase({ pg, anonKey: seed.anonKey, serviceKey: seed.serviceKey, jwtSecret: seed.jwtSecret });

  process.env.SUPABASE_URL = `http://localhost:${PORT}/mock-supabase`;
  process.env.SUPABASE_ANON_KEY = seed.anonKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = seed.serviceKey;
  process.env.IP_HASH_SALT = seed.ipHashSalt;
} else if (!loadEnvFile(path.join(ROOT, '.env.local'))) {
  console.warn('No .env.local found: the form will only reach Web3Forms and the dashboard will say it is not configured.');
}

/* ---------- vercel.json headers ---------- */
const vercelConfig = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
function applyVercelHeaders(res, pathname) {
  for (const rule of vercelConfig.headers || []) {
    if (new RegExp(`^${rule.source}$`).test(pathname)) {
      for (const { key, value } of rule.headers) res.setHeader(key, value);
    }
  }
}

/* ---------- Vercel-style req/res for /api functions ---------- */
function addVercelHelpers(req, res, rawBody, url) {
  req.query = Object.fromEntries(url.searchParams);
  const type = String(req.headers['content-type'] || '');
  if (rawBody.length && type.includes('application/json')) {
    try { req.body = JSON.parse(rawBody.toString('utf8')); } catch { req.body = rawBody.toString('utf8'); }
  } else {
    req.body = rawBody.length ? rawBody.toString('utf8') : undefined;
  }
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)); return res; };
  res.send = (data) => { res.end(typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)); return res; };
}

async function runApi(name, req, res, rawBody, url) {
  const file = path.join(ROOT, 'api', `${name}.js`);
  if (!/^[a-z0-9-]+$/.test(name) || !existsSync(file)) return notFound(res);
  const { mtimeMs } = await stat(file);
  const module = await import(`${pathToFileURL(file).href}?v=${mtimeMs}`); // picks up edits without a restart
  addVercelHelpers(req, res, rawBody, url);
  await module.default(req, res);
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('404 Not Found');
}

async function serveStatic(res, pathname) {
  if (BLOCKED.test(pathname)) return notFound(res);
  let file = path.join(ROOT, decodeURIComponent(pathname));
  if (!file.startsWith(ROOT)) return notFound(res);
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(data);
  } catch {
    notFound(res);
  }
}

/* ---------- Server ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks);

  try {
    if (mock && url.pathname.startsWith('/mock-supabase/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      let body;
      try { body = rawBody.length ? JSON.parse(rawBody.toString('utf8')) : undefined; } catch { body = undefined; }
      return await mock.handle(req, res, url.pathname.slice('/mock-supabase'.length), url.searchParams, body);
    }
    // Test switch (offline mode only): /__dev/database?down=1 makes the database fail, down=0 brings it back
    if (mock && url.pathname === '/__dev/database') {
      mock.setDatabaseDown(url.searchParams.get('down') === '1');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ databaseDown: url.searchParams.get('down') === '1' }));
    }

    applyVercelHeaders(res, url.pathname);
    if (url.pathname.startsWith('/api/')) return await runApi(url.pathname.slice(5).replace(/\/$/, ''), req, res, rawBody, url);
    if (url.pathname === '/admin') { res.writeHead(308, { Location: '/admin/' }); return res.end(); }
    return await serveStatic(res, url.pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('500 Internal Server Error');
  }
});

server.listen(PORT, () => {
  console.log(`Portfolio running at http://localhost:${PORT}  (dashboard: http://localhost:${PORT}/admin/)`);
  console.log(MOCK ? 'Offline mode: local Supabase stand-in. Test logins are in dev/mock-seed.json.' : 'Using the Supabase project from .env.local.');
});
