import { useRef, useState } from 'react';
import { dateInZone, formatDate, timeZoneAt } from '../../../utils/adventures';
import { UploadItem } from '../../../utils/dayUpload';
import { PreparedMedia, prepareMedia } from '../../../utils/media';
import { enqueue } from '../../../utils/uploadQueue';
import { DuplicateReason, duplicateLabel, findDuplicates } from '../../../utils/duplicates';

interface Props {
  /** Called after uploading, with the newest day that received files. */
  onDone: (latestDate: string | null) => void;
}

interface Plan {
  byDate: Map<string, UploadItem[]>;
  duplicates: { item: UploadItem; date: string; reason: DuplicateReason }[];
  undated: string[];
  unreadable: string[];
}

const isMedia = (f: File) => f.type.startsWith('image/') || f.type.startsWith('video/') || /\.(heic|heif)$/i.test(f.name);

/**
 * Upload photos/videos from any number of days at once (catching up after a while):
 * each file goes to the day it was taken (local time where it was taken), then to the
 * place matching its GPS, or the closest in time, creating places when needed.
 */
const BulkUpload = ({ onDone }: Props): JSX.Element => {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [report, setReport] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const busy = Boolean(status);

  const read = async (list: File[]) => {
    const files = list.filter(isMedia);
    if (!files.length) return;
    setReport([]);
    setErrors([]);
    const dated: { item: UploadItem; date: string }[] = [];
    const undated: string[] = [];
    const unreadable: string[] = [];
    for (let i = 0; i < files.length; i += 1) {
      setStatus(`Reading ${i + 1} of ${files.length}…`);
      const file = files[i];
      try {
        const prepared = await prepareMedia(file);
        if (!prepared.takenAt) { undated.push(file.name); continue; }
        const tz = prepared.lat !== null && prepared.lng !== null ? timeZoneAt(prepared.lat, prepared.lng) : undefined;
        dated.push({ item: { file, prepared }, date: dateInZone(prepared.takenAt, tz) });
      } catch (e) {
        unreadable.push((e as Error).message);
      }
    }
    setStatus('Checking for duplicates…');
    const reasons = await findDuplicates(dated.map((d) => d.item.prepared || null)).catch(() => dated.map(() => null));
    const byDate = new Map<string, UploadItem[]>();
    const duplicates: Plan['duplicates'] = [];
    dated.forEach((d, i) => {
      const reason = reasons[i];
      if (reason) { duplicates.push({ ...d, reason }); return; }
      if (!byDate.has(d.date)) byDate.set(d.date, []);
      byDate.get(d.date)?.push(d.item);
    });
    setStatus(null);
    setIncludeDuplicates(false);
    setPlan({
      byDate, duplicates, undated, unreadable,
    });
  };

  /** Hand the files to the upload queue: it carries on through bad connections and app restarts. */
  const upload = async () => {
    if (!plan) return;
    const list: { date: string; fileName: string; prepared: PreparedMedia }[] = [];
    plan.byDate.forEach((items, date) => items.forEach((i) => list.push({ date, fileName: i.file.name, prepared: i.prepared as PreparedMedia })));
    if (includeDuplicates) {
      plan.duplicates.forEach((d) => list.push({ date: d.date, fileName: d.item.file.name, prepared: d.item.prepared as PreparedMedia }));
    }
    list.sort((x, y) => x.date.localeCompare(y.date));
    const dates = Array.from(new Set(list.map((l) => l.date)));
    setStatus('Queuing…');
    await enqueue(list);
    setStatus(null);
    setPlan(null);
    setReport([
      `${list.length} ${list.length === 1 ? 'file' : 'files'} queued for ${dates.length} ${dates.length === 1 ? 'day' : 'days'}. Progress is in the bar at the bottom.`,
      ...(plan.duplicates.length && !includeDuplicates ? [`Skipped ${plan.duplicates.length} ${plan.duplicates.length === 1 ? 'duplicate' : 'duplicates'}.`] : []),
    ]);
    setErrors(plan.unreadable);
    onDone(dates.length ? dates[dates.length - 1] : null);
  };

  const dates = plan ? Array.from(plan.byDate.keys()).sort() : [];
  const fresh = dates.reduce((n, d) => n + (plan?.byDate.get(d)?.length || 0), 0);
  const count = fresh + (includeDuplicates ? plan?.duplicates.length || 0 : 0);

  return (
    <div className='flex flex-col gap-4 max-w-2xl dark:text-gray-300'>
      <div>
        <h2 className='dark:text-gray-200'>Upload to any day</h2>
        <p className='text-sm text-gray-500 pt-1'>
          Catching up? Pick photos and videos from any dates. Each one goes to the day it was taken and to the place
          where it was taken (new places are created when needed). You&#39;ll see the plan before anything uploads.
        </p>
      </div>

      {!plan && (
        <div
          onClick={() => !busy && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) read(Array.from(e.dataTransfer.files)); }}
          className={`rounded-xl border-2 border-dashed p-10 text-center cursor-pointer ${drag ? 'border-[#0071C5] bg-[#0071C5]/10' : 'border-gray-300 dark:border-gray-700 hover:border-[#0071C5]'} ${busy ? 'opacity-60 cursor-wait' : ''}`}
        >
          <p className='text-lg'>{status || '📷 Choose photos & videos'}</p>
          {!busy && <p className='text-sm text-gray-500 pt-1'>or drop them here</p>}
          {busy && <p className='text-sm text-[#0071C5] pt-1'>Keep this screen open.</p>}
          <input
            ref={input}
            type='file'
            accept='image/*,video/*,.heic,.heif'
            multiple
            className='hidden'
            onChange={(e) => { const f = Array.from(e.target.files || []); e.target.value = ''; read(f); }}
          />
        </div>
      )}

      {plan && (
        <div className='rounded-xl bg-white/70 dark:bg-gray-800/70 p-4 flex flex-col gap-3 text-sm'>
          {plan.duplicates.length > 0 && (
            <div className='rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200 px-3 py-2 flex flex-col gap-1'>
              <p className='font-semibold'>
                ⚠️ {plan.duplicates.length} {plan.duplicates.length === 1 ? 'file is a duplicate' : 'files are duplicates'} and will be skipped
              </p>
              <ul className='text-xs'>
                {plan.duplicates.slice(0, 6).map((d) => (
                  <li key={`${d.item.file.name}-${d.date}`}>{d.item.file.name}: {duplicateLabel(d.reason)}</li>
                ))}
                {plan.duplicates.length > 6 && <li>…and {plan.duplicates.length - 6} more</li>}
              </ul>
              <label className='flex items-center gap-2 text-xs cursor-pointer'>
                <input type='checkbox' checked={includeDuplicates} onChange={(e) => setIncludeDuplicates(e.target.checked)} />
                Upload the duplicates too
              </label>
            </div>
          )}
          {fresh > 0 ? (
            <>
              <p className='font-semibold'>{fresh} new {fresh === 1 ? 'file' : 'files'} across {dates.length} {dates.length === 1 ? 'day' : 'days'}:</p>
              <ul className='flex flex-col gap-1'>
                {dates.map((d) => {
                  const n = plan.byDate.get(d)?.length || 0;
                  return <li key={d}>{formatDate(d)}: <b>{n}</b> {n === 1 ? 'file' : 'files'}</li>;
                })}
              </ul>
            </>
          ) : <p>{plan.duplicates.length ? 'Nothing new to upload.' : 'None of these files can be placed automatically.'}</p>}
          {plan.undated.length > 0 && (
            <p className='text-orange-600'>
              Skipped {plan.undated.length} without a date taken ({plan.undated.slice(0, 3).join(', ')}{plan.undated.length > 3 ? '…' : ''}).
              Add them from the day&#39;s page instead.
            </p>
          )}
          {plan.unreadable.map((e) => <p key={e} className='text-red-600'>✗ {e}</p>)}
          <div className='flex items-center gap-4'>
            {count > 0 && (
              <button type='button' onClick={upload} className='px-5 py-2 normal-case text-sm bg-none bg-[#0071C5] hover:bg-[#005ea3] text-white'>
                Upload {count} {count === 1 ? 'file' : 'files'}
              </button>
            )}
            <span className='cursor-pointer text-gray-600 dark:text-gray-300 hover:underline' onClick={() => setPlan(null)}>Cancel</span>
          </div>
        </div>
      )}

      {(report.length > 0 || errors.length > 0) && (
        <div className='text-sm'>
          {report.map((r) => <p key={r} className='text-gray-700 dark:text-gray-300'>✓ {r}</p>)}
          {errors.map((e) => <p key={e} className='text-red-600'>✗ {e}</p>)}
        </div>
      )}
    </div>
  );
};

export default BulkUpload;
