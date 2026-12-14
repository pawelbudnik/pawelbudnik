import { FormEvent, useContext, useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import DarkModeContext from '../../hooks/DarkModeContext';
import { getSupabase, isSupabaseConfigured } from '../../utils/supabase';

const inputCls = 'w-full p-3 rounded-lg bg-white dark:bg-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700 focus:border-[#0071C5] outline-none';

/** "Paweł Kowalski" → "pawel-kowalski" */
const toHandle = (name: string): string => name
  .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  .replace(/^[^a-z]+/, '')
  .slice(0, 30);

/** /admin/join/?code=…: accept an invite and create your own Adventures blog. */
const Join = (): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const router = useRouter();
  const code = typeof router.query.code === 'string' ? router.query.code : '';
  const [valid, setValid] = useState<boolean | null>(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [handleTouched, setHandleTouched] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!router.isReady) return;
    if (!code || !isSupabaseConfigured()) { setValid(false); return; }
    getSupabase().rpc('invite_is_open', { p_code: code }).then(({ data }) => setValid(Boolean(data)));
  }, [router.isReady, code]);

  useEffect(() => { if (!handleTouched) setHandle(toHandle(name)); }, [name, handleTouched]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch('/api/adventures/join/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, email, password, handle, displayName: name }),
      });
      const result = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(result.error || 'Something went wrong. Try again.');
      const { error: signInError } = await getSupabase().auth.signInWithPassword({ email, password });
      if (signInError) throw new Error(`Your blog is ready, but signing in failed: ${signInError.message}. Sign in at /admin.`);
      router.replace('/admin/?welcome=1');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>Join Adventures</title>
          <meta name='robots' content='noindex, nofollow' />
        </Head>
        <div className='max-w-md mx-auto px-4 pt-10 md:pt-16 pb-16'>
          <p className='uppercase text-xl tracking-widest text-[#0071C5]'>Adventures</p>
          {valid === null && <p className='pt-6 text-gray-500'>Checking your invite…</p>}
          {valid === false && (
            <div className='pt-6 dark:text-gray-300'>
              <h2 className='dark:text-gray-200'>Invite not valid</h2>
              <p className='pt-3'>This invite link is missing, wrong or already used. Ask for a new one.</p>
              <p className='pt-3 text-sm'>Already have a blog? <Link className='text-[#0071C5] hover:underline' href='/admin'>Sign in</Link></p>
            </div>
          )}
          {valid && (
            <form onSubmit={submit} className='flex flex-col gap-4 pt-4'>
              <h2 className='dark:text-gray-200'>Start your travel blog</h2>
              <p className='text-gray-600 dark:text-gray-400 text-sm'>
                You&#39;ve been invited to post your own adventures: daily stories, places, photos and videos.
              </p>
              <label className='flex flex-col gap-1 text-sm dark:text-gray-300'>
                Your name
                <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoComplete='name' />
              </label>
              <label className='flex flex-col gap-1 text-sm dark:text-gray-300'>
                Your blog address
                <div className='flex items-center rounded-lg bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 focus-within:border-[#0071C5]'>
                  <span className='pl-3 text-gray-500 whitespace-nowrap'>pawelbudnik.com/adventures/</span>
                  <input
                    className='flex-1 min-w-0 p-3 pl-0.5 bg-transparent dark:text-gray-200 outline-none'
                    value={handle}
                    onChange={(e) => { setHandleTouched(true); setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }}
                    pattern='[a-z][a-z0-9\-]{1,29}'
                    title='2–30 lowercase letters, numbers or dashes, starting with a letter'
                    required
                  />
                </div>
              </label>
              <label className='flex flex-col gap-1 text-sm dark:text-gray-300'>
                Email (to sign in)
                <input className={inputCls} type='email' value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete='email' />
              </label>
              <label className='flex flex-col gap-1 text-sm dark:text-gray-300'>
                Password (at least 8 characters)
                <input className={inputCls} type='password' value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete='new-password' />
              </label>
              {error && <p className='text-sm text-red-600'>{error}</p>}
              <button type='submit' disabled={busy} className='py-3 disabled:opacity-50'>{busy ? 'Creating your blog…' : 'Create my blog'}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default Join;
