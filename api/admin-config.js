// GET /api/admin-config - gives the dashboard the PUBLIC Supabase address and public (anon/publishable) key.
// These two are designed to be public: Row Level Security in the database decides what they can see.
// The secret service role key is never sent from here.
import { sendJson } from './_lib/helpers.js';

export default function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }
  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseAnonKey) return sendJson(res, 503, { error: 'Dashboard is not configured' });
  return sendJson(res, 200, { supabaseUrl, supabaseAnonKey });
}
