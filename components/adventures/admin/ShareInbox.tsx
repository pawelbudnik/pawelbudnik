import { useEffect, useRef, useState } from 'react';
import { dateInZone, formatDate, timeZoneAt, todayISO } from '../../../utils/adventures';
import { PreparedMedia, prepareMedia } from '../../../utils/media';
import { enqueue } from '../../../utils/uploadQueue';
import { findDuplicates } from '../../../utils/duplicates';
import { isTimelineFile, readInbox, removeFromInbox } from '../../../utils/shareInbox';
import { loadStoredVisits, mergeVisits, parseTimeline, storeVisits } from '../../../utils/timeline';

interface Props {
  /** Called when processing is finished, with the newest day that received photos/videos (if any). */
  onDone: (latestDate: string | null) => void;
}

const isMedia = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/') || /\.(heic|heif)$/i.test(f.name);

/** Processes files shared from Android's Share menu: Timeline files are imported, photos/videos uploaded to their day. */
const ShareInbox = ({ onDone }: Props): JSX.Element | null => {
  const [status, setStatus] = useState<string | null>(null);
  const [report, setReport] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [held, setHeld] = useState<{ date: string; fileName: string; prepared: PreparedMedia }[]>([]);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    (async () => {
      const items = await readInbox().catch(() => []);
      if (window.location.search.includes('shared=1')) window.history.replaceState(null, '', '/admin/');
      if (!items.length) return;

      const done: string[] = [];
      const failed: string[] = [];
      const handled: IDBValidKey[] = [];

      // 1. Timeline exports
      const timelineItems = items.filter((i) => !isMedia(i.file));
      if (timelineItems.length) {
        setStatus('Importing Timeline…');
        let visits = loadStoredVisits();
        const before = visits.length;
        for (const item of timelineItems) {
          try {
            visits = mergeVisits(visits, parseTimeline(JSON.parse(await item.file.text())));
          } catch (e) {
            failed.push(`${item.file.name || 'file'}: ${isTimelineFile(item.file) ? (e as Error).message : 'not a photo, video or Timeline file'}`);
          }
          handled.push(item.key);
        }
        storeVisits(visits);
        if (visits.length > before) done.push(`Timeline: ${visits.length - before} new visits imported`);
        else if (!failed.length) done.push('Timeline: already up to date');
      }

      // 2. Photos / videos: to the day they were taken, through the upload queue
      const mediaItems = items.filter((i) => isMedia(i.file));
      const ready: { date: string; fileName: string; prepared: PreparedMedia }[] = [];
      for (let i = 0; i < mediaItems.length; i += 1) {
        const { file, key } = mediaItems[i];
        setStatus(`Reading ${i + 1} of ${mediaItems.length}…`);
        try {
          const prepared = await prepareMedia(file);
          // The day it was taken, in the time zone where it was taken
          const tz = prepared.lat !== null && prepared.lng !== null ? timeZoneAt(prepared.lat, prepared.lng) : undefined;
          const date = prepared.takenAt ? dateInZone(prepared.takenAt, tz) : todayISO();
          ready.push({ date, fileName: file.name || 'file', prepared });
        } catch (e) {
          failed.push((e as Error).message);
        }
        handled.push(key);
      }

      let dates: string[] = [];
      if (ready.length) {
        setStatus('Checking for duplicates…');
        const reasons = await findDuplicates(ready.map((r) => r.prepared)).catch(() => ready.map(() => null));
        const fresh = ready.filter((_, i) => !reasons[i]);
        const dups = ready.filter((_, i) => reasons[i]);
        await enqueue(fresh);
        dates = Array.from(new Set(fresh.map((r) => r.date))).sort();
        if (fresh.length) {
          done.push(`${fresh.length} ${fresh.length === 1 ? 'file' : 'files'} queued for ${dates.map((d) => formatDate(d).replace(/^\w+, /, '')).join(', ')}`);
        }
        setHeld(dups);
      }

      await removeFromInbox(handled);
      setStatus(null);
      setReport(done);
      setErrors(failed);
      onDone(dates.length ? dates[dates.length - 1] : null);
    })().catch((e) => {
      setStatus(null);
      setErrors([`Could not process shared files: ${(e as Error).message}`]);
    });
  }, [onDone]);

  if (!status && !report.length && !errors.length && !held.length) return null;

  return (
    <div className='rounded-xl bg-white dark:bg-gray-800 shadow-lg shadow-gray-300 dark:shadow-none p-4 mb-6 text-sm'>
      <div className='flex justify-between items-start gap-4'>
        <div>
          <p className='font-bold dark:text-gray-200'>Shared to Adventures</p>
          {status && <p className='text-[#0071C5] mt-1'>{status} Keep this screen open.</p>}
          {report.map((r) => <p key={r} className='text-gray-700 dark:text-gray-300 mt-1'>✓ {r}</p>)}
          {errors.map((e) => <p key={e} className='text-red-600 mt-1'>✗ {e}</p>)}
          {held.length > 0 && (
            <div className='mt-2 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 px-3 py-2'>
              <p>⚠️ Skipped {held.length} {held.length === 1 ? 'duplicate' : 'duplicates'} you already have: {held.slice(0, 3).map((h) => h.fileName).join(', ')}{held.length > 3 ? '…' : ''}</p>
              <span
                className='text-[#0071C5] cursor-pointer hover:underline'
                onClick={async () => {
                  const list = held;
                  setHeld([]);
                  await enqueue(list);
                  setReport((r) => [...r, `${list.length} ${list.length === 1 ? 'duplicate' : 'duplicates'} queued anyway`]);
                }}
              >
                Upload them anyway
              </span>
            </div>
          )}
        </div>
        {!status && (
          <span className='text-gray-400 cursor-pointer hover:text-gray-600' onClick={() => { setReport([]); setErrors([]); setHeld([]); }}>✕</span>
        )}
      </div>
    </div>
  );
};

export default ShareInbox;
