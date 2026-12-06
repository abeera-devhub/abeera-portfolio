// POST /api/contact-email-status - records whether Web3Forms accepted the email for a saved message.
// "accepted" means Web3Forms took it; it does not prove it reached the inbox.
import { callDatabaseFunction, cleanText, isSameSite, isUuid, readJsonBody, sendJson } from './_lib/helpers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }
  if (!isSameSite(req)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });

  const body = readJsonBody(req);
  const status = body?.status;
  if (!body || !isUuid(body.submissionId) || !['accepted', 'failed'].includes(status)) {
    return sendJson(res, 400, { ok: false, error: 'Invalid request' });
  }

  const result = await callDatabaseFunction('set_email_status', {
    p_submission_id: body.submissionId,
    p_status: status,
    p_error: status === 'failed' ? cleanText(String(body.error || 'Unknown error')).slice(0, 300) : null,
  }, { retries: 1 });

  if (!result.ok) {
    console.error('contact-email-status: could not update:', result.status, result.error);
    return sendJson(res, 503, { ok: false });
  }
  return sendJson(res, 200, { ok: true, updated: result.data === true });
}
