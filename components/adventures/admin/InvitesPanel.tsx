import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../../../utils/supabase';
import { blogPath } from '../../../utils/adventures';

interface Invite {
  code: string;
  note: string | null;
  created_at: string;
  used_by: string | null;
  used_at: string | null;
}

interface BloggerRow {
  user_id: string;
  handle: string;
  display_name: string;
}

const inputCls = 'flex-1 min-w-0 p-2 rounded-lg bg-white dark:bg-gray-800 dark:text-gray-200 border border-gray-300 dark:border-gray-700';

/** Admin only: create invite links for new bloggers and see who has joined. */
const InvitesPanel = (): JSX.Element => {
  const sb = getSupabase();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [bloggers, setBloggers] = useState<BloggerRow[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [inv, blg] = await Promise.all([
      sb.from('invites').select('*').order('created_at', { ascending: false }),
      sb.from('bloggers').select('user_id, handle, display_name').order('created_at'),
    ]);
    setInvites((inv.data as Invite[]) || []);
    setBloggers((blg.data as BloggerRow[]) || []);
  }, [sb]);

  useEffect(() => { load(); }, [load]);

  const linkFor = (code: string) => `${window.location.origin}/admin/join/?code=${code}`;

  const send = async (code: string) => {
    const url = linkFor(code);
    const text = 'Start your own travel blog on Adventures:';
    if (navigator.share) {
      try { await navigator.share({ title: 'Adventures invite', text, url }); return; } catch { /* cancelled: fall back to copy */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(code);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      window.prompt('Copy this invite link:', url);
    }
  };

  const create = async () => {
    setError(null);
    const { data, error: err } = await sb.from('invites').insert({ note: note.trim() || null }).select('*').single();
    if (err) { setError(err.message); return; }
    setNote('');
    await load();
    send((data as Invite).code);
  };

  const revoke = async (code: string) => {
    if (!window.confirm('Cancel this invite? The link will stop working.')) return;
    await sb.from('invites').delete().eq('code', code);
    load();
  };

  const nameOf = (userId: string | null) => bloggers.find((b) => b.user_id === userId);

  return (
    <div className='flex flex-col gap-6 max-w-2xl dark:text-gray-300'>
      <div>
        <h2 className='dark:text-gray-200'>Invite people</h2>
        <p className='text-sm text-gray-500 pt-1'>
          Each link works once. The person picks their name, email, password and blog address
          (pawelbudnik.com/adventures/their-name), then posts from /admin like you do.
        </p>
      </div>

      <div className='flex gap-2'>
        <input className={inputCls} placeholder='Who is it for? (only you see this)' value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
        <button type='button' className='px-4 shrink-0 bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white' onClick={create}>Create invite link</button>
      </div>
      {error && <p className='text-sm text-red-600'>{error}</p>}

      {invites.length > 0 && (
        <ul className='flex flex-col gap-2'>
          {invites.map((i) => {
            const joined = nameOf(i.used_by);
            return (
              <li key={i.code} className='rounded-xl bg-white/60 dark:bg-gray-800/60 p-3 text-sm flex flex-wrap items-center gap-x-4 gap-y-1'>
                <span className='font-semibold'>{i.note || 'Invite'}</span>
                <span className='text-gray-500'>{new Date(i.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                {i.used_at ? (
                  <span className='text-green-700 dark:text-green-400'>
                    Joined{joined ? <> as <a className='underline' href={blogPath(joined.handle)} target='_blank' rel='noreferrer'>{joined.display_name}</a></> : ''}
                  </span>
                ) : (
                  <>
                    <span className='text-orange-600'>Not used yet</span>
                    <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => send(i.code)}>{copied === i.code ? 'Link copied ✓' : 'Send link'}</span>
                    <span className='text-red-600 cursor-pointer hover:underline' onClick={() => revoke(i.code)}>Cancel</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {bloggers.length > 0 && (
        <div>
          <h3 className='text-lg dark:text-gray-200 pb-2'>Blogs</h3>
          <ul className='text-sm flex flex-col gap-1'>
            {bloggers.map((b) => (
              <li key={b.user_id}>
                {b.display_name}: <a className='text-[#0071C5] hover:underline' href={blogPath(b.handle)} target='_blank' rel='noreferrer'>pawelbudnik.com{blogPath(b.handle)}</a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default InvitesPanel;
