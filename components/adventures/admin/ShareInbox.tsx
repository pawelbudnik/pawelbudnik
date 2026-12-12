import { useEffect, useRef, useState } from 'react';
import { dateInZone, formatDate, timeZoneAt, todayISO } from '../../../utils/adventures';
import { uploadFilesToDate, UploadItem, UploadProgress } from '../../../utils/dayUpload';
import { prepareMedia } from '../../../utils/media';
import { isTimelineFile, readInbox, removeFromInbox } from '../../../utils/shareInbox';
import { loadStoredVisits, mergeVisits, parseTimeline, storeVisits } from '../../../utils/timeline';
import UploadStatusBar from './UploadStatusBar';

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
  const [progress, setProgress] = useState<UploadProgress | null>(null);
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

      // 2. Photos / videos, grouped by the day they were taken
      const mediaItems = items.filter((i) => isMedia(i.file));
      const byDate = new Map<string, (UploadItem & { key: IDBValidKey })[]>();
      for (let i = 0; i < mediaItems.length; i += 1) {
        const { file, key } = mediaItems[i];
        setStatus(`Reading ${i + 1} of ${mediaItems.length}…`);
        try {
          const prepared = await prepareMedia(file);
          // The day it was taken, in the time zone where it was taken
          const tz = prepared.lat !== null && prepared.lng !== null ? timeZoneAt(prepared.lat, prepared.lng) : undefined;
          const date = prepared.takenAt ? dateInZone(prepared.takenAt, tz) : todayISO();
          if (!byDate.has(date)) byDate.set(date, []);
          byDate.get(date)?.push({ file, prepared, key });
        } catch (e) {
          failed.push((e as Error).message);
          handled.push(key);
        }
      }

      const dates = Array.from(byDate.keys()).sort();
      let uploaded = 0;
      for (const date of dates) {
        const group = byDate.get(date) || [];
        setStatus(`Uploading to ${formatDate(date)}…`);
        const offset = uploaded;
        const failures = await uploadFilesToDate(date, group, null, (p) => setProgress(p.phase === 'done' ? null : {
          ...p,
          index: offset + Math.min(p.index, group.length - 1),
          total: mediaItems.length,
          overall: (offset + p.overall * group.length) / mediaItems.length,
        }));
        setProgress(null);
        uploaded += group.length;
        failed.push(...failures);
        const ok = group.length - failures.length;
        if (ok) done.push(`${ok} ${ok === 1 ? 'file' : 'files'} added to ${formatDate(date)}`);
        handled.push(...group.map((g) => g.key));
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

  if (!status && !report.length && !errors.length) return null;
  const bar = <UploadStatusBar progress={progress} />;

  return (
    <div className='rounded-xl bg-white dark:bg-gray-800 shadow-lg shadow-gray-300 dark:shadow-none p-4 mb-6 text-sm'>
      {bar}
      <div className='flex justify-between items-start gap-4'>
        <div>
          <p className='font-bold dark:text-gray-200'>Shared to Adventures</p>
          {status && <p className='text-[#0071C5] mt-1'>{status} Keep this screen open.</p>}
          {report.map((r) => <p key={r} className='text-gray-700 dark:text-gray-300 mt-1'>✓ {r}</p>)}
          {errors.map((e) => <p key={e} className='text-red-600 mt-1'>✗ {e}</p>)}
        </div>
        {!status && (
          <span className='text-gray-400 cursor-pointer hover:text-gray-600' onClick={() => { setReport([]); setErrors([]); }}>✕</span>
        )}
      </div>
    </div>
  );
};

export default ShareInbox;
