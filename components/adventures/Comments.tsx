import { FormEvent, useEffect, useRef, useState } from 'react';
import { COMMENT_COLUMNS, Comment } from '../../utils/adventures';
import { getSupabase } from '../../utils/supabase';
import { getVisitorKey } from '../../utils/visitor';

interface Props {
  placeId: string;
  mediaId?: string | null;
  comments: Comment[];
  dark?: boolean;     // light text on dark background (inside the photo viewer)
  startOpen?: boolean;
}

const NAME_KEY = 'adventures.commentName';

const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Comments for a place or a single photo/video: list + a small form. */
const Comments = ({ placeId, mediaId = null, comments: initial, dark = false, startOpen = false }: Props): JSX.Element => {
  const [comments, setComments] = useState<Comment[]>(initial);
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [trap, setTrap] = useState(''); // hidden field: bots fill it in, people don't
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openedAt = useRef(Date.now());

  useEffect(() => { setName(localStorage.getItem(NAME_KEY) || ''); }, []);

  // Opened from a "replied to your comment" notification: /adventures/…#c-<comment id>
  useEffect(() => {
    const target = window.location.hash.match(/^#c-([0-9a-f-]{36})$/)?.[1];
    if (!target || !initial.some((c) => c.id === target)) return;
    setOpen(true);
    setTimeout(() => document.getElementById(`c-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
  }, [initial]);

  const muted = dark ? 'text-gray-400' : 'text-gray-500 dark:text-gray-400';
  const text = dark ? 'text-gray-100' : 'text-gray-700 dark:text-gray-300';
  const input = dark
    ? 'bg-white/10 text-white placeholder-gray-400 border-white/20'
    : 'bg-white dark:bg-gray-800 dark:text-gray-200 border-gray-300 dark:border-gray-700';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (trap || Date.now() - openedAt.current < 2500) return; // bot-like: silently ignore
    setSending(true);
    setError(null);
    const { data, error: err } = await getSupabase()
      .from('comments')
      .insert({
        place_id: placeId, media_id: mediaId, name: name.trim(), body: body.trim(), visitor_key: getVisitorKey(true),
      })
      .select(COMMENT_COLUMNS)
      .single();
    setSending(false);
    if (err) {
      setError(/Too many/.test(err.message) ? err.message : 'Could not post your comment. Please try again.');
      return;
    }
    localStorage.setItem(NAME_KEY, name.trim());
    setComments((c) => [...c, data as unknown as Comment]);
    setBody('');
  };

  const count = comments.filter((c) => !c.parent_id).length;
  const label = count ? `${count} ${count === 1 ? 'comment' : 'comments'}` : 'Comment';

  return (
    <div className='text-sm' onClick={(e) => e.stopPropagation()}>
      <span
        className={`cursor-pointer hover:underline ${dark ? 'text-gray-300' : 'text-[#0071C5]'}`}
        onClick={() => { setOpen((o) => !o); openedAt.current = Date.now(); }}
      >
        💬 {label}
      </span>

      {open && (
        <div className='mt-2 flex flex-col gap-3'>
          {comments.filter((c) => !c.parent_id).map((c) => (
            <div key={c.id} id={`c-${c.id}`} className='scroll-mt-24'>
              <p className={`text-xs ${muted}`}><b className={dark ? 'text-gray-200' : 'text-gray-800 dark:text-gray-200'}>{c.name}</b> · {when(c.created_at)}</p>
              <p className={`whitespace-pre-line ${text}`}>{c.body}</p>
              {comments.filter((r) => r.parent_id === c.id).map((r) => (
                <div key={r.id} id={`c-${r.id}`} className={`mt-2 ml-4 pl-3 border-l-2 ${dark ? 'border-sky-400/60' : 'border-[#0071C5]/50'}`}>
                  <p className={`text-xs ${muted}`}>
                    <b className={dark ? 'text-sky-300' : 'text-[#0071C5]'}>{r.name}</b>
                    {r.is_author && <span className={`ml-1.5 px-1.5 rounded text-[10px] uppercase tracking-wide ${dark ? 'bg-sky-400/20 text-sky-200' : 'bg-[#0071C5]/10 text-[#0071C5]'}`}>author</span>}
                    {' · '}{when(r.created_at)}
                  </p>
                  <p className={`whitespace-pre-line ${text}`}>{r.body}</p>
                </div>
              ))}
            </div>
          ))}
          <form onSubmit={submit} className='flex flex-col gap-2'>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder='Your name'
              maxLength={60}
              required
              className={`p-2 rounded-lg border outline-none focus:border-[#0071C5] ${input}`}
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder='Write a comment…'
              maxLength={1000}
              rows={2}
              required
              className={`p-2 rounded-lg border outline-none focus:border-[#0071C5] ${input}`}
            />
            <input
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
              tabIndex={-1}
              autoComplete='off'
              aria-hidden='true'
              className='hidden'
              name='website'
            />
            {error && <p className='text-red-500 text-xs'>{error}</p>}
            <button type='submit' disabled={sending || !name.trim() || !body.trim()} className='self-start px-5 py-2 normal-case text-sm bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white disabled:opacity-40'>
              {sending ? 'Posting…' : 'Post comment'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Comments;
