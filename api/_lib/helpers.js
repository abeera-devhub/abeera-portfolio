// Shared code for the /api functions. Files in a folder starting with "_" are not turned into URLs by Vercel.
import { createHash } from 'node:crypto';

/* ---------- Supabase settings (from Vercel environment variables, never sent to the browser) ---------- */
export function getServerConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return url && key ? { url, key } : null;
}

// Calls a database function (supabase/schema.sql) through Supabase's REST API with the server key.
// Network problems and Supabase 5xx errors are retried; the submission id makes retries safe.
export async function callDatabaseFunction(name, args, { retries = 2, timeoutMs = 6000 } = {}) {
  const config = getServerConfig();
  if (!config) return { ok: false, status: 503, error: 'Database is not configured' };

  const headers = { 'Content-Type': 'application/json', apikey: config.key };
  // Older Supabase keys are JWTs (start with "eyJ") and also go in the Authorization header.
  // Newer "sb_secret_..." keys must only be sent as apikey.
  if (config.key.startsWith('eyJ')) headers.Authorization = `Bearer ${config.key}`;

  let last = { ok: false, status: 503, error: 'Database unavailable' };
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 250 * 3 ** (attempt - 1))); // 250ms, then 750ms
    try {
      const response = await fetch(`${config.url}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.json().catch(() => null);
      if (response.ok) return { ok: true, status: response.status, data: body };
      last = { ok: false, status: response.status, error: body?.message || `Database error (${response.status})`, hint: body?.hint };
      if (response.status < 500) return last; // our request was refused (e.g. rate limit): retrying won't help
    } catch (error) {
      last = { ok: false, status: 503, error: error.name === 'TimeoutError' ? 'Database timed out' : 'Database unreachable' };
    }
  }
  return last;
}

/* ---------- Request checks ---------- */

// Only accept form posts from pages on this same website (blocks other sites posting into the inbox)
export function isSameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // some privacy tools strip it; the other checks still apply
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return null;
}

// Salted one-way hash of the visitor's IP: enough to count requests, impossible to turn back into the IP
export function hashIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
  const salt = process.env.IP_HASH_SALT || 'change-me';
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

// Plain text only: unify line breaks, remove invisible control characters, trim.
// Messages are always shown as text (never as HTML), so no HTML is ever run.
export function cleanText(value, { multiline = false } = {}) {
  if (typeof value !== 'string') return '';
  let text = value.normalize('NFC').replace(/\r\n?/g, '\n');
  text = multiline
    ? text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    : text.replace(/[\u0000-\u001F\u007F]/g, ' ');
  return text.trim();
}

export function sendJson(res, status, body) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(body);
}
