import { useEffect, useState } from 'react';
import { IoNotificationsOutline } from 'react-icons/io5';
import { getSupabase } from '../../utils/supabase';
import { dayPath, formatDate } from '../../utils/adventures';
import { getVisitorKey, markRepliesSeen, seenReplies } from '../../utils/visitor';

interface Reply {
  reply_id: string;
  comment_id: string;
  reply: string;
  replied_at: string;
  author: string;
  your_comment: string;
  place_name: string;
  media_id: string | null;
  date: string;
  handle: string;
}

/**
 * Bell in the corner for visitors who commented: shows when the blogger replied
 * (only in the browser they commented from, no account needed).
 */
const ReplyNotifications = (): JSX.Element | null => {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [unseen, setUnseen] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const key = getVisitorKey();
    if (!key) return;
    getSupabase().rpc('replies_for', { p_key: key }).then(({ data }) => {
      const list = (data as Reply[] | null) || [];
      const seen = seenReplies();
      setReplies(list);
      setUnseen(new Set(list.filter((r) => !seen.has(r.reply_id)).map((r) => r.reply_id)));
    });
  }, []);

  if (!replies.length) return null;

  const toggle = () => {
    setOpen((o) => !o);
    if (unseen.size) {
      markRepliesSeen(Array.from(unseen));
      // keep the highlight while the list is open; the badge goes away
      setTimeout(() => setUnseen(new Set()), 4000);
    }
  };

  const count = unseen.size;

  return (
    <div className='fixed top-3 right-3 z-[1500]'>
      <span
        role='button'
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => { if (e.key === 'Enter') toggle(); }}
        title={count ? `${count} new ${count === 1 ? 'reply' : 'replies'} to your comments` : 'Replies to your comments'}
        className='relative flex items-center justify-center w-11 h-11 rounded-full bg-white dark:bg-gray-800 shadow-lg cursor-pointer text-gray-700 dark:text-gray-200'
      >
        <IoNotificationsOutline size={22} />
        {count > 0 && (
          <span className='absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center'>
            {count}
          </span>
        )}
      </span>

      {open && (
        <div className='absolute right-0 mt-2 w-[min(92vw,380px)] max-h-[70vh] overflow-y-auto rounded-2xl bg-white dark:bg-gray-800 shadow-xl p-3 flex flex-col gap-2'>
          <p className='text-xs uppercase tracking-widest text-gray-500 px-1'>Replies to your comments</p>
          {replies.map((r) => (
            <a
              key={r.reply_id}
              href={`${dayPath(r.handle, r.date)}/#c-${r.comment_id}`}
              onClick={() => setOpen(false)}
              className={`block rounded-xl p-3 text-sm hover:bg-gray-100 dark:hover:bg-gray-700 ${unseen.has(r.reply_id) ? 'bg-[#0071C5]/10' : ''}`}
            >
              <p className='text-gray-800 dark:text-gray-200'>
                <b>{r.author}</b> replied to your comment on <b>{r.place_name}</b>
                {r.media_id ? ' (photo)' : ''}
              </p>
              <p className='text-xs text-gray-500 dark:text-gray-400 italic truncate pt-0.5'>&ldquo;{r.your_comment}&rdquo;</p>
              <p className='text-gray-700 dark:text-gray-300 pt-1 line-clamp-3 whitespace-pre-line'>{r.reply}</p>
              <p className='text-xs text-gray-500 pt-1'>{formatDate(r.date)}</p>
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

export default ReplyNotifications;
