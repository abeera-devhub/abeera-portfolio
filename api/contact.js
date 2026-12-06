// POST /api/contact - saves a contact form message in Supabase.
// The browser sends the same message to Web3Forms separately; each works without the other.
import { callDatabaseFunction, cleanText, hashIp, isSameSite, isUuid, readJsonBody, sendJson } from './_lib/helpers.js';

const LIMITS = { name: 100, email: 150, subject: 150, message: 5000 };
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/; // same check as the form in main.js

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  if (!isSameSite(req)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
  if (Number(req.headers['content-length'] || 0) > 20000) return sendJson(res, 413, { ok: false, error: 'Message too large' });

  const body = readJsonBody(req);
  if (!body) return sendJson(res, 400, { ok: false, error: 'Invalid request' });

  // Spam trap: real visitors never tick the hidden "botcheck" box. Pretend it worked, save nothing.
  if (body.botcheck) return sendJson(res, 200, { ok: true });

  const lead = {
    name: cleanText(body.name),
    email: cleanText(body.email).toLowerCase(),
    subject: cleanText(body.subject),
    message: cleanText(body.message, { multiline: true }),
  };

  const errors = {};
  if (!isUuid(body.submissionId)) errors.submissionId = 'Missing submission id';
  if (!lead.name) errors.name = 'Enter your name.';
  if (!EMAIL_PATTERN.test(lead.email)) errors.email = 'Enter a valid email address.';
  if (!lead.subject) errors.subject = 'Add a subject.';
  if (lead.message.length < 10) errors.message = 'Add a few more details (at least 10 characters).';
  for (const [field, max] of Object.entries(LIMITS)) {
    if (lead[field].length > max) errors[field] = `Keep this under ${max} characters.`;
  }
  if (Object.keys(errors).length) return sendJson(res, 400, { ok: false, error: 'Please check the form', fields: errors });

  const result = await callDatabaseFunction('submit_lead', {
    p_submission_id: body.submissionId,
    p_name: lead.name,
    p_email: lead.email,
    p_subject: lead.subject,
    p_message: lead.message,
    p_ip_hash: hashIp(req),
    p_user_agent: cleanText(String(req.headers['user-agent'] || '')).slice(0, 300),
  });

  if (result.ok) return sendJson(res, 200, { ok: true, saved: true });

  if (/rate_limited/.test(result.error)) {
    return sendJson(res, 429, { ok: false, error: 'Too many messages. Please wait a few minutes.' });
  }
  console.error('contact: could not save lead:', result.status, result.error);
  return sendJson(res, 503, { ok: false, error: 'Could not save the message' });
}
