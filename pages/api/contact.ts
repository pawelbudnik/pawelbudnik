import { createHmac, createHash, timingSafeEqual } from 'crypto';
import type { NextApiRequest, NextApiResponse } from 'next';
import { createClient } from '@supabase/supabase-js';

/**
 * Contact form with bot protection, so crawlers can't burn the EmailJS quota.
 *
 *   GET  /api/contact  → { token } issued when the form is shown
 *   POST /api/contact  → checks, then sends through EmailJS from the server
 *
 * Checks: same-site origin, hidden honeypot field, a signed token that must be
 * between 4 s and 2 h old (bots post instantly or replay), max 3 messages per
 * IP per hour and 20 per day site-wide, and no link-stuffed messages.
 *
 * With EMAILJS_PRIVATE_KEY set and EmailJS's API setting on "Server-side",
 * the browser can no longer call EmailJS directly, so only this route can send.
 * While EmailJS still refuses server calls ("Client-side"), the route answers
 * { fallback: true } after the checks pass and the page sends from the browser.
 */
const MIN_AGE_MS = 4000;
const MAX_AGE_MS = 2 * 60 * 60 * 1000;
const PER_IP_PER_HOUR = 3;
const SITE_PER_DAY = 20;
const ALLOWED_HOSTS = ['pawelbudnik.com', 'www.pawelbudnik.com', 'localhost'];

const secret = () => process.env.CONTACT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const sign = (v: string) => createHmac('sha256', secret()).update(`contact:${v}`).digest('hex');

const tokenOk = (token: string): { ok: boolean; reason?: string } => {
  const [ts, sig] = token.split('.');
  if (!ts || !sig || sig.length !== 64) return { ok: false, reason: 'token' };
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(ts));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'token' };
  const age = Date.now() - Number(ts);
  if (age < MIN_AGE_MS) return { ok: false, reason: 'fast' };
  if (age > MAX_AGE_MS) return { ok: false, reason: 'expired' };
  return { ok: true };
};

const clientIp = (req: NextApiRequest): string => String(req.headers['x-real-ip']
  || String(req.headers['x-forwarded-for'] || '').split(',')[0]
  || req.socket.remoteAddress || 'unknown').trim();

const sameSite = (req: NextApiRequest): boolean => {
  const origin = String(req.headers.origin || req.headers.referer || '');
  if (!origin) return false;
  try {
    const host = new URL(origin).hostname;
    return ALLOWED_HOSTS.includes(host) || host.endsWith('-equinoxs-projects-88febdf0.vercel.app');
  } catch {
    return false;
  }
};

const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

const handler = async (req: NextApiRequest, res: NextApiResponse): Promise<void> => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const ts = String(Date.now());
    res.status(200).json({ token: `${ts}.${sign(ts)}` });
    return;
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!secret()) { res.status(500).json({ error: 'Contact form is not set up.' }); return; }

  const body = (typeof req.body === 'object' && req.body) || {};
  const fields = {
    user_name: str(body.user_name, 100),
    user_phone: str(body.user_phone, 40),
    user_email: str(body.user_email, 200),
    subject: str(body.subject, 200),
    message: str(body.message, 5000),
  };

  // Bots: answer as if it worked, so they don't adapt
  if (!sameSite(req) || str(body.website, 200)) { res.status(200).json({ ok: true }); return; }
  const t = tokenOk(str(body.token, 200));
  if (!t.ok) {
    if (t.reason === 'expired') { res.status(400).json({ error: 'The form was open too long. Reload the page and try again.' }); return; }
    res.status(200).json({ ok: true });
    return;
  }

  if (!fields.user_name || !/^\S+@\S+\.\S+$/.test(fields.user_email) || fields.message.length < 2) {
    res.status(400).json({ error: 'Please fill in your name, a valid email and a message.' });
    return;
  }
  if ((`${fields.subject} ${fields.message}`.match(/https?:\/\//gi) || []).length > 2) {
    res.status(400).json({ error: 'Please include at most two links.' });
    return;
  }

  // Rate limits (stored in Supabase; skipped if it isn't reachable)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && serviceKey) {
    const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const ipHash = createHash('sha256').update(`${clientIp(req)}:${secret()}`).digest('hex');
    const hourAgo = new Date(Date.now() - 3600e3).toISOString();
    const dayAgo = new Date(Date.now() - 86400e3).toISOString();
    const [mine, all] = await Promise.all([
      db.from('contact_log').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', hourAgo),
      db.from('contact_log').select('id', { count: 'exact', head: true }).gte('created_at', dayAgo),
    ]);
    if ((mine.count || 0) >= PER_IP_PER_HOUR) {
      res.status(429).json({ error: 'You have sent several messages already. Please try again in an hour.' });
      return;
    }
    if ((all.count || 0) >= SITE_PER_DAY) {
      res.status(429).json({ error: 'Too many messages today. Please email me directly instead.' });
      return;
    }
    await db.from('contact_log').insert({ ip_hash: ipHash });
    db.from('contact_log').delete().lt('created_at', new Date(Date.now() - 7 * 86400e3).toISOString()).then(() => undefined);
  }

  const serviceId = process.env.NEXT_PUBLIC_SERVICE_ID;
  const templateId = process.env.NEXT_PUBLIC_TEMPLATE_ID;
  const publicKey = process.env.NEXT_PUBLIC_KEY;
  const privateKey = process.env.EMAILJS_PRIVATE_KEY;
  if (!serviceId || !templateId || !publicKey) { res.status(500).json({ error: 'Contact form is not set up.' }); return; }

  const r = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      service_id: serviceId,
      template_id: templateId,
      user_id: publicKey,
      template_params: fields,
      ...(privateKey ? { accessToken: privateKey } : {}),
    }),
  }).catch(() => null);

  if (r?.ok) { res.status(200).json({ ok: true }); return; }
  // EmailJS refuses server calls while its API setting is "Client-side": the checks passed, so let the page send itself
  if (r && (r.status === 403 || r.status === 401)) { res.status(200).json({ ok: true, fallback: true }); return; }
  res.status(502).json({ error: 'Message could not be sent. Please try again later.' });
};

export default handler;
