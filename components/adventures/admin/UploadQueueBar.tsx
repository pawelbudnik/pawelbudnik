import { useEffect, useState } from 'react';
import { formatDate } from '../../../utils/adventures';
import {
  QueueState, removeItem, retryAll, retryItem, startQueue, subscribeQueue,
} from '../../../utils/uploadQueue';

/** Bottom bar for the upload queue: progress, "waiting for connection", and files that need attention. */
const UploadQueueBar = (): JSX.Element | null => {
  const [q, setQ] = useState<QueueState | null>(null);
  const [showFailed, setShowFailed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [justFinished, setJustFinished] = useState(0);

  useEffect(() => {
    const unsub = subscribeQueue(setQ);
    startQueue(); // carry on with anything left from last time
    return unsub;
  }, []);

  const pending = q ? q.items.filter((i) => !i.error) : [];
  const failed = q ? q.items.filter((i) => i.error) : [];

  // Countdown to the next retry
  useEffect(() => {
    if (!q?.retryAt) return undefined;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [q?.retryAt]);

  // Warn before closing the app while files are still waiting
  useEffect(() => {
    if (!pending.length) return undefined;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending.length]);

  // Brief "all done" message
  const done = q?.doneThisSession || 0;
  useEffect(() => {
    if (!q?.finishedAt) return undefined;
    setJustFinished(q.finishedCount);
    const t = window.setTimeout(() => setJustFinished(0), 5000);
    return () => window.clearTimeout(t);
  }, [q?.finishedAt, q?.finishedCount]);

  if (!q || (!pending.length && !failed.length && !justFinished)) return null;

  const total = pending.length + done;
  const fraction = q.current?.fraction || 0;
  const overall = total ? (done + fraction) / total : 1;
  const secs = q.retryAt ? Math.max(0, Math.ceil((q.retryAt - now) / 1000)) : 0;

  let headline: string;
  let detail: string;
  if (q.current) {
    headline = `Uploading ${done + 1} of ${total}`;
    detail = `${q.current.fileName} · ${Math.round(fraction * 100)}% · you can keep using the app`;
  } else if (q.waiting === 'offline') {
    headline = `No connection · ${pending.length} waiting`;
    detail = 'Saved on this phone. Uploads continue by themselves when you\u2019re back online (or next time you open the app).';
  } else if (q.waiting === 'retry') {
    headline = `Connection trouble · ${pending.length} waiting`;
    detail = `Trying again in ${secs}s. Big videos continue from where they stopped.`;
  } else if (pending.length) {
    headline = `${pending.length} waiting to upload`;
    detail = 'Starting…';
  } else if (failed.length) {
    headline = `${failed.length} ${failed.length === 1 ? 'file needs' : 'files need'} attention`;
    detail = 'See below.';
  } else {
    headline = `✓ All ${justFinished} uploaded`;
    detail = '';
  }

  return (
    <div className='fixed bottom-0 left-0 right-0 z-[150] bg-white dark:bg-gray-800 shadow-[0_-4px_20px_rgba(0,0,0,0.15)] px-4 pt-3 pb-4'>
      <div className='max-w-[960px] mx-auto'>
        <div className='flex justify-between items-baseline gap-3 text-sm dark:text-gray-200'>
          <span className='font-semibold'>{headline}</span>
          {pending.length > 0 && (
            q.current
              ? <span className='font-semibold text-[#0071C5]'>{Math.round(overall * 100)}%</span>
              : <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => startQueue(true)}>Try now</span>
          )}
        </div>
        {pending.length > 0 && (
          <div className='h-2.5 mt-2 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden'>
            <div
              className={`h-full transition-[width] duration-200 ${q.current ? 'bg-[#0071C5]' : 'bg-amber-500'}`}
              style={{ width: `${Math.round(overall * 100)}%` }}
            />
          </div>
        )}
        {detail && <p className='text-xs text-gray-500 dark:text-gray-400 mt-1.5'>{detail}</p>}

        {failed.length > 0 && (
          <div className='mt-2 text-xs'>
            <span className='text-red-600 cursor-pointer hover:underline' onClick={() => setShowFailed((s) => !s)}>
              {showFailed ? 'Hide' : 'Show'} {failed.length} that couldn&#39;t be added
            </span>
            <span className='ml-4 text-[#0071C5] cursor-pointer hover:underline' onClick={() => retryAll()}>Retry all</span>
            {showFailed && (
              <ul className='mt-2 flex flex-col gap-1.5 max-h-40 overflow-y-auto dark:text-gray-300'>
                {failed.map((f) => (
                  <li key={f.id} className='flex gap-3 items-baseline'>
                    <span className='min-w-0 flex-1'>
                      <b>{f.fileName}</b> ({formatDate(f.date).replace(/^\w+, /, '')}): <span className='text-red-600'>{f.error}</span>
                    </span>
                    <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => retryItem(f.id)}>Retry</span>
                    <span className='text-gray-500 cursor-pointer hover:underline' onClick={() => removeItem(f.id)}>Remove</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default UploadQueueBar;
