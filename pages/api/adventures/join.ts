import type { NextApiRequest, NextApiResponse } from 'next';
import { createClient } from '@supabase/supabase-js';

/**
 * POST /api/adventures/join: redeem an invite and create a blogger account.
 * Public sign-up is switched off in Supabase, so accounts can only be made here,
 * with a valid unused invite code. Needs SUPABASE_SERVICE_ROLE_KEY (server only).
 */
const HANDLE_RE = /^[a-z][a-z0-9-]{1,29}$/;
const RESERVED = new Set(['join', 'admin', 'api', 'new', 'rss', 'pawel']);

const handler = async (req: NextApiRequest, res: NextApiResponse): Promise<void> => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    res.status(500).json({ error: 'Joining is not set up on this server yet.' });
    return;
  }

  const body = (typeof req.body === 'object' && req.body) || {};
  const code = String(body.code || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const handle = String(body.handle || '').trim().toLowerCase();
  const displayName = String(body.displayName || '').trim();

  if (!code) { res.status(400).json({ error: 'This invite link is missing its code.' }); return; }
  if (!/^\S+@\S+\.\S+$/.test(email)) { res.status(400).json({ error: 'Enter a valid email address.' }); return; }
  if (password.length < 8) { res.status(400).json({ error: 'Use a password of at least 8 characters.' }); return; }
  if (!displayName || displayName.length > 60) { res.status(400).json({ error: 'Enter your name (up to 60 characters).' }); return; }
  if (!HANDLE_RE.test(handle) || RESERVED.has(handle)) {
    res.status(400).json({ error: 'Pick a web address of 2–30 lowercase letters, numbers or dashes, starting with a letter.' });
    return;
  }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: invite } = await admin.from('invites').select('code, used_at').eq('code', code).maybeSingle();
  if (!invite || invite.used_at) {
    res.status(400).json({ error: 'This invite link is not valid or has already been used.' });
    return;
  }
  const { data: taken } = await admin.from('bloggers').select('user_id').eq('handle', handle).maybeSingle();
  if (taken) { res.status(409).json({ error: `The address /adventures/${handle} is taken. Try another.` }); return; }

  // Claim the invite first so it cannot be used twice at the same time
  const { data: claimed } = await admin.from('invites')
    .update({ used_at: new Date().toISOString() }).eq('code', code).is('used_at', null).select('code');
  if (!claimed?.length) {
    res.status(400).json({ error: 'This invite link has just been used.' });
    return;
  }
  const release = () => admin.from('invites').update({ used_at: null, used_by: null }).eq('code', code);

  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { display_name: displayName },
  });
  if (userError || !created.user) {
    await release();
    const exists = /already|registered|exists/i.test(userError?.message || '');
    res.status(exists ? 409 : 400).json({
      error: exists ? 'There is already an account with this email. Sign in at /admin instead.' : (userError?.message || 'Could not create the account.'),
    });
    return;
  }

  const userId = created.user.id;
  const { error: bloggerError } = await admin.from('bloggers').insert({ user_id: userId, handle, display_name: displayName });
  if (bloggerError) {
    await admin.auth.admin.deleteUser(userId);
    await release();
    res.status(400).json({ error: bloggerError.code === '23505' ? 'That web address was just taken. Try another.' : bloggerError.message });
    return;
  }
  await admin.from('invites').update({ used_by: userId }).eq('code', code);

  res.status(200).json({ ok: true, handle });
};

export default handler;
