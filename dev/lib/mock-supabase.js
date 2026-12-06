// Offline stand-in for a Supabase project, for local testing only.
// It answers the small part of the Supabase Auth (GoTrue) and REST (PostgREST) APIs that the
// dashboard and /api functions use, on top of a real local Postgres (PGlite) running supabase/schema.sql.
// Database permissions and Row Level Security are real; logins, JWTs and authenticator codes are real algorithms.
import { randomUUID, randomBytes } from 'node:crypto';
import { asRole } from './database.js';
import { signJwt, verifyJwt } from './jwt.js';
import { newSecret, checkTotp } from './totp.js';

export function createMockSupabase({ pg, anonKey, serviceKey, jwtSecret }) {
  const factors = new Map();       // factorId -> { id, userId, secret, status, friendly_name, created_at }
  const challenges = new Map();    // challengeId -> { factorId, expiresAt }
  const refreshTokens = new Map(); // token -> { userId, sessionId, aal, amr }
  const endedSessions = new Set();
  let databaseDown = false;

  /* ---------- helpers ---------- */
  const now = () => Math.floor(Date.now() / 1000);
  const send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  const authError = (res, status, errorCode, msg) => send(res, status, { code: status, error_code: errorCode, msg });

  async function findUserById(id) {
    const { rows } = await pg.query('select id, email from auth.users where id = $1', [id]);
    return rows[0] || null;
  }

  function userJson(user) {
    const list = [...factors.values()].filter((f) => f.userId === user.id).map((f) => ({
      id: f.id, friendly_name: f.friendly_name, factor_type: 'totp', status: f.status,
      created_at: f.created_at, updated_at: f.created_at,
    }));
    return {
      id: user.id, aud: 'authenticated', role: 'authenticated', email: user.email,
      app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {},
      factors: list, created_at: '2026-01-01T00:00:00Z',
    };
  }

  async function issueSession(user, { aal, amr, sessionId = randomUUID() }) {
    const expiresIn = 3600;
    const accessToken = signJwt({
      sub: user.id, aud: 'authenticated', role: 'authenticated', email: user.email,
      aal, amr, session_id: sessionId, iat: now(), exp: now() + expiresIn, iss: 'mock-supabase/auth/v1',
    }, jwtSecret);
    const refreshToken = randomBytes(24).toString('hex');
    refreshTokens.set(refreshToken, { userId: user.id, sessionId, aal, amr });
    return {
      access_token: accessToken, token_type: 'bearer', expires_in: expiresIn, expires_at: now() + expiresIn,
      refresh_token: refreshToken, user: userJson(user),
    };
  }

  function apiKeyOk(req) {
    return [anonKey, serviceKey].includes(req.headers.apikey);
  }

  function bearerClaims(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token || token === req.headers.apikey) return null;
    const claims = verifyJwt(token, jwtSecret);
    if (!claims || endedSessions.has(claims.session_id)) return { invalid: true };
    return claims;
  }

  /* ---------- Auth (GoTrue) ---------- */
  async function handleAuth(req, res, path, query, body) {
    if (!apiKeyOk(req)) return send(res, 401, { message: 'Invalid API key' });

    if (path === '/signup') return authError(res, 422, 'signup_disabled', 'Signups not allowed for this instance');
    if (path === '/settings') return send(res, 200, { disable_signup: true, mfa_enabled: true });

    if (path === '/token' && query.get('grant_type') === 'password') {
      const { rows } = await pg.query('select id, email, password from auth.users where lower(email) = lower($1)', [String(body.email || '')]);
      const user = rows[0];
      if (!user || user.password !== body.password) return authError(res, 400, 'invalid_credentials', 'Invalid login credentials');
      return send(res, 200, await issueSession(user, { aal: 'aal1', amr: [{ method: 'password', timestamp: now() }] }));
    }

    if (path === '/token' && query.get('grant_type') === 'refresh_token') {
      const saved = refreshTokens.get(body.refresh_token);
      if (!saved || endedSessions.has(saved.sessionId)) return authError(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token');
      refreshTokens.delete(body.refresh_token);
      const user = await findUserById(saved.userId);
      return send(res, 200, await issueSession(user, saved));
    }

    const claims = bearerClaims(req);
    if (!claims || claims.invalid) return authError(res, 401, 'bad_jwt', 'Invalid or expired JWT');
    const user = await findUserById(claims.sub);
    if (!user) return authError(res, 404, 'user_not_found', 'User not found');

    if (path === '/user' && req.method === 'GET') return send(res, 200, userJson(user));

    if (path === '/logout') {
      endedSessions.add(claims.session_id);
      return send(res, 204);
    }

    const userFactors = [...factors.values()].filter((f) => f.userId === user.id);

    if (path === '/factors' && req.method === 'POST') {
      if (body.factor_type !== 'totp') return authError(res, 422, 'validation_failed', 'Only TOTP in this mock');
      if (userFactors.some((f) => f.status === 'verified') && claims.aal !== 'aal2') {
        return authError(res, 422, 'insufficient_aal', 'AAL2 required to enroll a new factor');
      }
      const name = body.friendly_name || '';
      if (name && userFactors.some((f) => f.friendly_name === name)) {
        return authError(res, 422, 'mfa_factor_name_conflict', 'A factor with this friendly name already exists');
      }
      const factor = { id: randomUUID(), userId: user.id, secret: newSecret(), status: 'unverified', friendly_name: name, created_at: new Date().toISOString() };
      factors.set(factor.id, factor);
      const issuer = body.issuer || 'mock-supabase';
      const uri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(user.email)}?secret=${factor.secret}&issuer=${encodeURIComponent(issuer)}`;
      // Placeholder picture: real Supabase returns a scannable QR code here
      const qr = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180"><rect width="180" height="180" fill="white" stroke="black"/><text x="90" y="85" text-anchor="middle" font-family="sans-serif" font-size="14">Local test</text><text x="90" y="105" text-anchor="middle" font-family="sans-serif" font-size="14">QR placeholder</text></svg>';
      return send(res, 200, { id: factor.id, type: 'totp', friendly_name: name, totp: { qr_code: qr, secret: factor.secret, uri } });
    }

    const factorMatch = path.match(/^\/factors\/([0-9a-f-]{36})(\/challenge|\/verify)?$/);
    if (factorMatch) {
      const factor = factors.get(factorMatch[1]);
      if (!factor || factor.userId !== user.id) return authError(res, 404, 'mfa_factor_not_found', 'Factor not found');
      const action = factorMatch[2];

      if (!action && req.method === 'DELETE') {
        if (factor.status === 'verified' && claims.aal !== 'aal2') return authError(res, 422, 'insufficient_aal', 'AAL2 required');
        factors.delete(factor.id);
        return send(res, 200, { id: factor.id });
      }
      if (action === '/challenge') {
        const id = randomUUID();
        challenges.set(id, { factorId: factor.id, expiresAt: now() + 300 });
        return send(res, 200, { id, type: 'totp', expires_at: now() + 300 });
      }
      if (action === '/verify') {
        const challenge = challenges.get(body.challenge_id);
        if (!challenge || challenge.factorId !== factor.id || challenge.expiresAt < now()) {
          return authError(res, 422, 'mfa_challenge_expired', 'Challenge not found or expired');
        }
        if (!checkTotp(factor.secret, body.code)) return authError(res, 422, 'mfa_verification_failed', 'Invalid TOTP code entered');
        challenges.delete(body.challenge_id);
        factor.status = 'verified';
        const amr = [{ method: 'totp', timestamp: now() }, { method: 'password', timestamp: now() }];
        return send(res, 200, await issueSession(user, { aal: 'aal2', amr, sessionId: claims.session_id }));
      }
    }
    return send(res, 404, { msg: `Mock has no auth route ${req.method} ${path}` });
  }

  /* ---------- REST (PostgREST) ---------- */
  const IDENT = /^[a-z_][a-z0-9_]*$/;

  function pgError(res, err, role) {
    const map = { '42501': role === 'anon' ? 401 : 403, P0001: 400, '23514': 400, '23502': 400, '22P02': 400, '23505': 409, '42883': 404, '42P01': 404 };
    send(res, map[err.code] || 500, { code: err.code, message: err.message, details: err.detail || null, hint: err.hint || null });
  }

  function parseSelect(value) {
    if (!value || value === '*') return '*';
    const cols = value.split(',').map((c) => c.trim());
    if (!cols.every((c) => IDENT.test(c))) throw Object.assign(new Error('Unsupported select'), { code: 'PGRST100' });
    return cols.join(', ');
  }

  function parseFilters(query, params) {
    const where = [];
    for (const [key, value] of query) {
      if (['select', 'order', 'limit', 'offset', 'columns'].includes(key)) continue;
      const m = value.match(/^(eq|neq)\.(.*)$/);
      if (!IDENT.test(key) || !m) throw Object.assign(new Error(`Unsupported filter ${key}=${value}`), { code: 'PGRST100' });
      params.push(m[2]);
      where.push(`${key} ${m[1] === 'eq' ? '=' : '<>'} $${params.length}`);
    }
    return where.length ? ` where ${where.join(' and ')}` : '';
  }

  function parseOrder(value) {
    if (!value) return '';
    const parts = value.split(',').map((p) => {
      const [col, dir = 'asc'] = p.split('.');
      if (!IDENT.test(col) || !['asc', 'desc'].includes(dir)) throw Object.assign(new Error('Unsupported order'), { code: 'PGRST100' });
      return `${col} ${dir}`;
    });
    return ` order by ${parts.join(', ')}`;
  }

  async function handleRest(req, res, path, query, body) {
    if (!apiKeyOk(req)) return send(res, 401, { message: 'Invalid API key' });
    if (databaseDown) return send(res, 503, { message: 'Service Unavailable (simulated)' });

    let role = req.headers.apikey === serviceKey ? 'service_role' : 'anon';
    let claims = { role };
    const bearer = bearerClaims(req);
    if (bearer?.invalid) return send(res, 401, { code: 'PGRST301', message: 'JWT expired or invalid' });
    if (bearer) { role = bearer.role; claims = bearer; }
    if (!['anon', 'authenticated', 'service_role'].includes(role)) return send(res, 401, { message: 'Bad role' });

    try {
      const rpc = path.match(/^\/rpc\/([a-z_]+)$/);
      if (rpc) {
        const names = Object.keys(body || {});
        if (!names.every((n) => IDENT.test(n))) throw Object.assign(new Error('Bad argument'), { code: 'PGRST100' });
        const meta = await pg.query(`select proretset from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [rpc[1]]);
        if (!meta.rows.length) return send(res, 404, { code: 'PGRST202', message: `Could not find the function public.${rpc[1]}` });
        const args = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
        const values = names.map((n) => body[n]);
        const result = await asRole(pg, role, claims, (tx) => tx.query(`select * from public.${rpc[1]}(${args})`, values));
        if (meta.rows[0].proretset) return send(res, 200, result.rows);
        return send(res, 200, Object.values(result.rows[0])[0]);
      }

      const table = path.match(/^\/([a-z_]+)$/)?.[1];
      if (!table) return send(res, 404, { message: 'Not found' });
      const params = [];
      const where = parseFilters(query, params);
      const wantRows = String(req.headers.prefer || '').includes('return=representation');
      const returning = wantRows ? ` returning ${parseSelect(query.get('select'))}` : '';

      if (req.method === 'GET') {
        const sql = `select ${parseSelect(query.get('select'))} from public.${table}${where}${parseOrder(query.get('order'))}`;
        const result = await asRole(pg, role, claims, (tx) => tx.query(sql, params));
        return send(res, 200, result.rows);
      }
      if (req.method === 'PATCH') {
        const cols = Object.keys(body || {});
        if (!cols.length || !cols.every((c) => IDENT.test(c))) throw Object.assign(new Error('Bad update'), { code: 'PGRST100' });
        const sets = cols.map((c) => { params.push(body[c]); return `${c} = $${params.length}`; });
        const result = await asRole(pg, role, claims, (tx) => tx.query(`update public.${table} set ${sets.join(', ')}${where}${returning}`, params));
        return wantRows ? send(res, 200, result.rows) : send(res, 204);
      }
      if (req.method === 'DELETE') {
        const result = await asRole(pg, role, claims, (tx) => tx.query(`delete from public.${table}${where}${returning}`, params));
        return wantRows ? send(res, 200, result.rows) : send(res, 204);
      }
      if (req.method === 'POST') {
        const rows = Array.isArray(body) ? body : [body];
        const cols = Object.keys(rows[0] || {});
        if (!cols.length || !cols.every((c) => IDENT.test(c))) throw Object.assign(new Error('Bad insert'), { code: 'PGRST100' });
        const values = rows.map((row) => `(${cols.map((c) => { params.push(row[c]); return `$${params.length}`; }).join(', ')})`);
        const result = await asRole(pg, role, claims, (tx) => tx.query(`insert into public.${table} (${cols.join(', ')}) values ${values.join(', ')}${returning}`, params));
        return wantRows ? send(res, 201, result.rows) : send(res, 201);
      }
      return send(res, 405, { message: 'Method not allowed' });
    } catch (err) {
      if (err.code === 'PGRST100') return send(res, 400, { code: err.code, message: err.message });
      return pgError(res, err, role);
    }
  }

  return {
    // pathname here is everything after the mount point, e.g. "/auth/v1/token"
    async handle(req, res, pathname, query, body) {
      if (pathname.startsWith('/auth/v1')) return handleAuth(req, res, pathname.slice(8), query, body || {});
      if (pathname.startsWith('/rest/v1')) return handleRest(req, res, pathname.slice(8), query, body);
      return send(res, 404, { message: 'Not found' });
    },
    setDatabaseDown(value) { databaseDown = Boolean(value); },
  };
}
