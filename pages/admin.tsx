import { FormEvent, useCallback, useContext, useEffect, useState } from 'react';
import Head from 'next/head';
import type { Session } from '@supabase/supabase-js';
import { AiOutlineLeft, AiOutlineRight } from 'react-icons/ai';
import DarkModeContext from '../hooks/DarkModeContext';
import DayEditor from '../components/adventures/admin/DayEditor';
import ShareInbox from '../components/adventures/admin/ShareInbox';
import LocationPanel, { sharedAgo } from '../components/adventures/admin/LocationPanel';
import InvitesPanel from '../components/adventures/admin/InvitesPanel';
import BulkUpload from '../components/adventures/admin/BulkUpload';
import UploadQueueBar from '../components/adventures/admin/UploadQueueBar';
import { onUploaded } from '../utils/uploadQueue';
import CommentsInbox, { countOpenComments } from '../components/adventures/admin/CommentsInbox';
import useLocationSharing from '../hooks/useLocationSharing';
import { getSupabase, isSupabaseConfigured } from '../utils/supabase';
import {
  Blogger, blogPath, dayPath, formatDate, openFresh, todayISO,
} from '../utils/adventures';

type View = 'days' | 'upload' | 'comments' | 'location' | 'invites';

interface DaySummary {
  date: string;
  title: string | null;
  published: boolean;
}

const shiftDate = (date: string, days: number): string => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const inputCls = 'w-full p-3 rounded-lg bg-white dark:bg-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700 focus:border-[#0071C5] outline-none';

const Login = (): JSX.Element => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error: err } = await getSupabase().auth.signInWithPassword({ email, password });
    if (err) setError(err.message);
    setLoading(false);
  };

  return (
    <form onSubmit={submit} className='max-w-sm mx-auto flex flex-col gap-4 pt-10'>
      <h2 className='dark:text-gray-200'>Sign in</h2>
      <input className={inputCls} type='email' autoComplete='email' placeholder='Email' value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className={inputCls} type='password' autoComplete='current-password' placeholder='Password' value={password} onChange={(e) => setPassword(e.target.value)} required />
      {error && <p className='text-sm text-red-600'>{error}</p>}
      <button type='submit' disabled={loading} className='py-3 disabled:opacity-50'>{loading ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
};

const Admin = (): JSX.Element => {
  const { darkMode } = useContext(DarkModeContext);
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [blogger, setBlogger] = useState<Blogger | null | undefined>(undefined); // undefined = checking
  const [isAdmin, setIsAdmin] = useState(false);
  const [view, setView] = useState<View>('days');
  const [welcome, setWelcome] = useState(false);
  const [openComments, setOpenComments] = useState(0);
  const sharing = useLocationSharing(blogger ? blogger.user_id : null);
  const [date, setDate] = useState<string>(todayISO());
  const [days, setDays] = useState<DaySummary[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  // App install + Share menu support (service worker scoped to /admin/ only)
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).catch(() => undefined);
    }
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  const onSharedDone = useCallback((latestDate: string | null) => {
    if (latestDate) setDate(latestDate);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!configured) return undefined;
    const sb = getSupabase();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setChecking(false);
    });
    const { data } = sb.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [configured]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('welcome')) setWelcome(true);
  }, []);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) { setBlogger(undefined); setIsAdmin(false); return; }
    const sb = getSupabase();
    sb.from('bloggers').select('user_id, handle, display_name').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setBlogger((data as Blogger) || null));
    sb.from('admins').select('user_id').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setIsAdmin(Boolean(data)));
  }, [userId]);

  const loadDays = useCallback(async () => {
    if (!userId) return;
    const { data } = await getSupabase().from('entries').select('date, title, published')
      .eq('user_id', userId).order('date', { ascending: false });
    setDays((data as DaySummary[]) || []);
  }, [userId]);

  useEffect(() => { if (blogger) loadDays(); }, [blogger, loadDays]);
  useEffect(() => onUploaded(() => loadDays()), [loadDays]);

  // Badge on the Comments tab; refreshed when switching tabs or days
  useEffect(() => {
    if (blogger) countOpenComments(blogger.user_id).then(setOpenComments).catch(() => undefined);
  }, [blogger, view, date]);

  let body: JSX.Element;
  if (!configured) {
    body = <p className='dark:text-gray-300'>Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see supabase/README.md).</p>;
  } else if (checking) {
    body = <p className='text-gray-500'>Loading…</p>;
  } else if (!session) {
    body = <Login />;
  } else if (blogger === null) {
    body = (
      <div className='dark:text-gray-300'>
        <p>Signed in as {session.user.email}, but this account doesn&#39;t have a blog.</p>
        <p className='text-sm text-gray-500 mt-2'>Blogs are invite only: open the invite link you were sent.</p>
        <span className='text-[#0071C5] cursor-pointer hover:underline text-sm' onClick={() => getSupabase().auth.signOut()}>Sign out</span>
      </div>
    );
  } else if (blogger === undefined) {
    body = <p className='text-gray-500'>Checking access…</p>;
  } else {
    const tab = (v: View, label: string, badge = 0) => (
      <span
        onClick={() => setView(v)}
        className={`cursor-pointer px-3 py-1.5 rounded-full text-sm ${view === v
          ? 'bg-[#0071C5] text-white'
          : 'text-gray-600 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-700'}`}
      >
        {label}
        {badge > 0 && (
          <span className='ml-1.5 inline-flex items-center justify-center min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-xs font-bold'>{badge}</span>
        )}
      </span>
    );
    body = (
      <div className='grid xl:grid-cols-[220px_1fr] gap-8'>
        <aside className='flex flex-col gap-4'>
          <div className='flex items-center gap-1'>
            <button aria-label='Previous day' className='p-2 shadow-none' onClick={() => setDate((d) => shiftDate(d, -1))}><AiOutlineLeft /></button>
            <input type='date' value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
              className='flex-1 min-w-0 p-2 rounded-lg bg-white dark:bg-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700' />
            <button aria-label='Next day' className='p-2 shadow-none' onClick={() => setDate((d) => shiftDate(d, 1))}><AiOutlineRight /></button>
          </div>
          {date !== todayISO() && (
            <span className='text-sm text-[#0071C5] cursor-pointer hover:underline' onClick={() => setDate(todayISO())}>Jump to today</span>
          )}
          <div>
            <p className='text-xs uppercase tracking-widest text-gray-500 mb-2'>Posted days</p>
            {days.length === 0 && <p className='text-sm text-gray-500'>None yet</p>}
            <ul className='flex flex-col max-h-[60vh] overflow-y-auto'>
              {days.map((d) => (
                <li
                  key={d.date}
                  onClick={() => { setDate(d.date); setView('days'); }}
                  className={`px-2 py-1.5 rounded-lg text-sm ${d.date === date ? 'bg-[#0071C5] text-white' : 'hover:bg-gray-200 dark:hover:bg-gray-800 dark:text-gray-300'}`}
                >
                  <span className='block'>{formatDate(d.date).replace(/^\w+, /, '')}</span>
                  {(d.title || !d.published) && (
                    <span className={`block text-xs truncate ${d.date === date ? 'text-white/80' : 'text-gray-500'}`}>
                      {!d.published && 'Draft · '}{d.title}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <div className='flex flex-col gap-1 text-sm'>
            <span
              className={`cursor-pointer hover:underline ${sharing.busy ? 'text-gray-500' : 'text-[#0071C5]'}`}
              onClick={() => !sharing.busy && sharing.shareNow()}
              title='Update "Where is … now?" on your blog'
            >
              {sharing.busy ? 'Getting location…' : '📍 Share my location now'}
            </span>
            <span className='text-xs text-gray-500'>
              Last shared {sharedAgo(sharing.settings?.recorded_at || null)}
              {sharing.settings?.auto_minutes && sharing.settings.visible ? ' · auto on' : ''}
            </span>
            {sharing.error && <span className='text-xs text-red-600'>{sharing.error}</span>}
          </div>
          <a href={blogPath(blogger.handle)} target='_blank' rel='noreferrer' className='text-sm text-[#0071C5] hover:underline'>
            Your blog ↗
          </a>
          <span className='text-xs text-gray-500 cursor-pointer hover:underline' onClick={() => getSupabase().auth.signOut()}>
            Sign out ({session.user.email})
          </span>
        </aside>
        <main className='min-w-0'>
          <UploadQueueBar />
          <ShareInbox onDone={(d) => { onSharedDone(d); loadDays(); }} />
          {installPrompt && (
            <div className='rounded-xl bg-[#0071C5]/10 p-3 mb-6 text-sm flex items-center justify-between gap-3 dark:text-gray-200'>
              <span>Install Adventures on this phone to share photos, videos and Timeline files straight from the Share menu.</span>
              <span
                className='shrink-0 font-bold text-[#0071C5] cursor-pointer hover:underline'
                onClick={async () => { installPrompt.prompt(); await installPrompt.userChoice; setInstallPrompt(null); }}
              >
                Install
              </span>
            </div>
          )}
          <div className='flex flex-wrap items-center gap-2 mb-6'>
            {tab('days', 'Days')}
            {tab('upload', '⬆️ Upload')}
            {tab('comments', '💬 Comments', openComments)}
            {tab('location', '📍 My location')}
            {isAdmin && tab('invites', '✉️ Invites')}
            <a
              href={blogPath(blogger.handle)}
              target='_blank'
              rel='noreferrer'
              onClick={(e) => {
                e.preventDefault();
                openFresh(view === 'days' && days.some((d) => d.date === date && d.published)
                  ? dayPath(blogger.handle, date)
                  : blogPath(blogger.handle));
              }}
              title='Open your public blog in a new tab'
              className='ml-auto px-3 py-1.5 rounded-full text-sm font-semibold text-white bg-[#0071C5] hover:bg-[#005ea3]'
            >
              👁 View site ↗
            </a>
          </div>
          {welcome && (
            <div className='rounded-xl bg-green-600/10 p-4 mb-6 text-sm dark:text-gray-200'>
              <p className='font-semibold'>Welcome, {blogger.display_name}! Your blog is ready.</p>
              <p className='pt-1'>
                It&#39;s at{' '}
                <a className='text-[#0071C5] hover:underline' href={blogPath(blogger.handle)} target='_blank' rel='noreferrer'>
                  pawelbudnik.com{blogPath(blogger.handle)}
                </a>
                . Pick a day, write a story, add places and photos. On your phone, use &ldquo;Install&rdquo; or &ldquo;Add to Home screen&rdquo; to share photos straight from your gallery.
              </p>
              <span className='text-xs text-gray-500 cursor-pointer hover:underline' onClick={() => setWelcome(false)}>Dismiss</span>
            </div>
          )}
          {view === 'days' && <DayEditor key={`${date}-${refreshKey}`} date={date} handle={blogger.handle} onChanged={loadDays} />}
          {view === 'upload' && <BulkUpload onDone={(d) => { if (d) setDate(d); loadDays(); }} />}
          {view === 'comments' && <CommentsInbox blogger={blogger} onCountChange={setOpenComments} />}
          {view === 'location' && <LocationPanel sharing={sharing} handle={blogger.handle} displayName={blogger.display_name} />}
          {view === 'invites' && isAdmin && <InvitesPanel />}
        </main>
      </div>
    );
  }

  return (
    <div className={darkMode ? 'dark' : ''}>
      <div className='min-h-screen bg-[#ecf0f3] dark:bg-gray-900'>
        <Head>
          <title>Adventures admin</title>
          <meta name='robots' content='noindex, nofollow' />
          <link rel='manifest' href='/admin/manifest.webmanifest' />
          <meta name='theme-color' content='#0071C5' />
          <link rel='apple-touch-icon' href='/admin/icon-192.png' />
        </Head>
        <div className='max-w-[1400px] mx-auto px-4 pt-10 md:pt-14 pb-16'>
          {body}
        </div>
      </div>
    </div>
  );
};

export default Admin;
