/* eslint-disable @next/next/no-img-element */
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../../../utils/supabase';
import {
  Blogger, dayPath, formatDate, thumbUrl,
} from '../../../utils/adventures';

interface InboxComment {
  id: string;
  place_id: string;
  media_id: string | null;
  name: string;
  body: string;
  created_at: string;
  handled_at: string | null;
  places: { name: string; entries: { date: string; user_id: string } };
  media: { path: string; type: 'image' | 'video'; thumb_path: string | null } | null;
  replies?: { id: string; body: string; created_at: string }[];
}

interface Props {
  blogger: Blogger;
  onCountChange: (n: number) => void;
}

const SELECT = `id, place_id, media_id, name, body, created_at, handled_at,
  places!inner(name, entries!inner(date, user_id)), media(path, type, thumb_path)`;

const ago = (iso: string): string => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

/** Count of visitor comments on the blogger's days that still need a reply (for the tab badge). */
export const countOpenComments = async (userId: string): Promise<number> => {
  const { count } = await getSupabase().from('comments')
    .select('id, places!inner(entries!inner(user_id))', { count: 'exact', head: true })
    .eq('places.entries.user_id', userId)
    .eq('is_author', false).is('parent_id', null).is('handled_at', null);
  return count || 0;
};

/** Visitor comments waiting for a reply: reply, skip or delete each one. */
const CommentsInbox = ({ blogger, onCountChange }: Props): JSX.Element => {
  const sb = getSupabase();
  const [tab, setTab] = useState<'open' | 'done'>('open');
  const [items, setItems] = useState<InboxComment[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    let q = sb.from('comments').select(SELECT)
      .eq('places.entries.user_id', blogger.user_id)
      .eq('is_author', false).is('parent_id', null);
    q = tab === 'open'
      ? q.is('handled_at', null).order('created_at', { ascending: false })
      : q.not('handled_at', 'is', null).order('handled_at', { ascending: false }).limit(50);
    const { data, error: err } = await q;
    if (err) { setError(err.message); setItems([]); return; }
    let list = (data as unknown as InboxComment[]) || [];
    if (tab === 'done' && list.length) {
      const { data: replies } = await sb.from('comments').select('id, parent_id, body, created_at')
        .in('parent_id', list.map((c) => c.id)).eq('is_author', true).order('created_at');
      list = list.map((c) => ({
        ...c,
        replies: ((replies as { id: string; parent_id: string; body: string; created_at: string }[]) || [])
          .filter((r) => r.parent_id === c.id),
      }));
    }
    setItems(list);
    if (tab === 'open') onCountChange(list.length);
  }, [sb, blogger.user_id, tab, onCountChange]);

  useEffect(() => { setItems(null); load(); }, [load]);

  const act = async (c: InboxComment, fn: () => Promise<{ error: { message: string } | null }>) => {
    setBusy(c.id);
    setError(null);
    const { error: err } = await fn();
    setBusy(null);
    if (err) { setError(err.message); return; }
    setItems((list) => {
      const next = (list || []).filter((x) => x.id !== c.id);
      if (tab === 'open') onCountChange(next.length);
      return next;
    });
  };

  const reply = (c: InboxComment) => {
    const body = (drafts[c.id] || '').trim();
    if (!body) return;
    act(c, async () => {
      const r = await sb.from('comments').insert({
        place_id: c.place_id, media_id: c.media_id, parent_id: c.id, is_author: true,
        name: blogger.display_name, body,
      });
      if (!r.error) setDrafts((d) => { const n = { ...d }; delete n[c.id]; return n; });
      return r;
    });
  };

  const skip = (c: InboxComment) => act(c, async () => sb.from('comments').update({ handled_at: new Date().toISOString() }).eq('id', c.id));
  const reopen = (c: InboxComment) => act(c, async () => sb.from('comments').update({ handled_at: null }).eq('id', c.id));
  const remove = (c: InboxComment) => {
    if (!window.confirm(`Delete this comment by ${c.name}? This can't be undone.`)) return;
    act(c, async () => sb.from('comments').delete().eq('id', c.id));
  };

  const pill = (v: 'open' | 'done', label: string) => (
    <span
      onClick={() => setTab(v)}
      className={`cursor-pointer px-3 py-1 rounded-full text-sm ${tab === v ? 'bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-700'}`}
    >
      {label}
    </span>
  );

  return (
    <div className='flex flex-col gap-4 max-w-2xl dark:text-gray-300'>
      <div>
        <h2 className='dark:text-gray-200'>Comments</h2>
        <p className='text-sm text-gray-500 pt-1'>
          Reply and the visitor gets a notification on the site (in the browser they commented from). Skip to clear it without replying.
        </p>
      </div>
      <div className='flex gap-2'>
        {pill('open', 'Waiting for you')}
        {pill('done', 'Replied & skipped')}
      </div>
      {error && <p className='text-sm text-red-600'>{error}</p>}
      {items === null && <p className='text-gray-500'>Loading…</p>}
      {items && items.length === 0 && (
        <p className='text-gray-500 py-6'>{tab === 'open' ? 'All caught up. No comments waiting. ✓' : 'Nothing here yet.'}</p>
      )}

      {items?.map((c) => {
        const date = c.places.entries.date;
        const link = `${dayPath(blogger.handle, date)}/#c-${c.id}`;
        return (
          <div key={c.id} className='rounded-xl bg-white/70 dark:bg-gray-800/70 p-4 flex flex-col gap-2'>
            <div className='flex gap-3'>
              {c.media && (
                <a href={link} target='_blank' rel='noreferrer' className='shrink-0'>
                  {thumbUrl(c.media)
                    ? <img src={thumbUrl(c.media) as string} alt='' className='w-16 h-16 object-contain rounded-lg bg-gray-200 dark:bg-gray-900' />
                    : <div className='w-16 h-16 rounded-lg bg-gray-800 text-white text-xs flex items-center justify-center'>▶</div>}
                </a>
              )}
              <div className='min-w-0 flex-1'>
                <p className='text-xs text-gray-500'>
                  <a href={link} target='_blank' rel='noreferrer' className='hover:underline'>
                    {formatDate(date).replace(/^\w+, /, '')} · 📍 {c.places.name}{c.media ? ` · ${c.media.type === 'video' ? 'video' : 'photo'}` : ''} ↗
                  </a>
                </p>
                <p className='pt-1'><b className='text-gray-800 dark:text-gray-200'>{c.name}</b> <span className='text-xs text-gray-500'>· {ago(c.created_at)}</span></p>
                <p className='whitespace-pre-line'>{c.body}</p>
              </div>
            </div>

            {tab === 'open' ? (
              <>
                <textarea
                  rows={2}
                  maxLength={1000}
                  placeholder={`Reply as ${blogger.display_name}…`}
                  value={drafts[c.id] || ''}
                  onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                  className='w-full p-2 rounded-lg bg-white dark:bg-gray-900 dark:text-gray-200 border border-gray-300 dark:border-gray-700 outline-none focus:border-[#0071C5]'
                />
                <div className='flex items-center gap-4 text-sm'>
                  <button
                    type='button'
                    disabled={busy === c.id || !(drafts[c.id] || '').trim()}
                    onClick={() => reply(c)}
                    className='px-5 py-2 normal-case text-sm bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white disabled:opacity-40'
                  >
                    {busy === c.id ? 'Sending…' : 'Reply'}
                  </button>
                  <span className='cursor-pointer text-gray-600 dark:text-gray-300 hover:underline' onClick={() => busy !== c.id && skip(c)}>Skip</span>
                  <span className='cursor-pointer text-red-600 hover:underline ml-auto' onClick={() => busy !== c.id && remove(c)}>Delete</span>
                </div>
              </>
            ) : (
              <>
                {c.replies?.map((r) => (
                  <div key={r.id} className='ml-4 pl-3 border-l-2 border-[#0071C5]/50 text-sm'>
                    <p className='text-xs text-gray-500'><b className='text-[#0071C5]'>You</b> · {ago(r.created_at)}</p>
                    <p className='whitespace-pre-line'>{r.body}</p>
                  </div>
                ))}
                <div className='flex items-center gap-4 text-xs text-gray-500'>
                  <span>{c.replies?.length ? 'Replied' : 'Skipped'}{c.handled_at ? ` ${ago(c.handled_at)}` : ''}</span>
                  {!c.replies?.length && <span className='cursor-pointer text-[#0071C5] hover:underline' onClick={() => reopen(c)}>Move back</span>}
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default CommentsInbox;
