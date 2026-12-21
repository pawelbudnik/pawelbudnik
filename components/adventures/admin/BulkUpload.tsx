import { useRef, useState } from 'react';
import { dateInZone, formatDate, timeZoneAt } from '../../../utils/adventures';
import { uploadFilesToDate, UploadItem, UploadProgress } from '../../../utils/dayUpload';
import { prepareMedia } from '../../../utils/media';
import UploadStatusBar from './UploadStatusBar';

interface Props {
  /** Called after uploading, with the newest day that received files. */
  onDone: (latestDate: string | null) => void;
}

interface Plan {
  byDate: Map<string, UploadItem[]>;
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
  const [progress, setProgress] = useState<UploadProgress | null>(null);
  const [report, setReport] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [drag, setDrag] = useState(false);
  const busy = Boolean(status);

  const read = async (list: File[]) => {
    const files = list.filter(isMedia);
    if (!files.length) return;
    setReport([]);
    setErrors([]);
    const byDate = new Map<string, UploadItem[]>();
    const undated: string[] = [];
    const unreadable: string[] = [];
    for (let i = 0; i < files.length; i += 1) {
      setStatus(`Reading ${i + 1} of ${files.length}…`);
      const file = files[i];
      try {
        const prepared = await prepareMedia(file);
        if (!prepared.takenAt) { undated.push(file.name); continue; }
        const tz = prepared.lat !== null && prepared.lng !== null ? timeZoneAt(prepared.lat, prepared.lng) : undefined;
        const date = dateInZone(prepared.takenAt, tz);
        if (!byDate.has(date)) byDate.set(date, []);
        byDate.get(date)?.push({ file, prepared });
      } catch (e) {
        unreadable.push((e as Error).message);
      }
    }
    setStatus(null);
    setPlan({ byDate, undated, unreadable });
  };

  const upload = async () => {
    if (!plan) return;
    const dates = Array.from(plan.byDate.keys()).sort();
    const total = dates.reduce((n, d) => n + (plan.byDate.get(d)?.length || 0), 0);
    const done: string[] = [];
    const failed: string[] = [...plan.unreadable];
    let uploaded = 0;
    setPlan(null);
    for (const date of dates) {
      const group = plan.byDate.get(date) || [];
      setStatus(`Uploading to ${formatDate(date)}…`);
      const offset = uploaded;
      try {
        const failures = await uploadFilesToDate(date, group, null, (p) => setProgress(p.phase === 'done' ? null : {
          ...p,
          index: offset + Math.min(p.index, group.length - 1),
          total,
          overall: (offset + p.overall * group.length) / total,
        }));
        failed.push(...failures);
        const ok = group.length - failures.length;
        if (ok) done.push(`${ok} ${ok === 1 ? 'file' : 'files'} added to ${formatDate(date)}`);
      } catch (e) {
        failed.push(`${formatDate(date)}: ${(e as Error).message}`);
      }
      uploaded += group.length;
    }
    setProgress(null);
    setStatus(null);
    setReport(done);
    setErrors(failed);
    onDone(dates.length ? dates[dates.length - 1] : null);
  };

  const dates = plan ? Array.from(plan.byDate.keys()).sort() : [];
  const count = dates.reduce((n, d) => n + (plan?.byDate.get(d)?.length || 0), 0);

  return (
    <div className='flex flex-col gap-4 max-w-2xl dark:text-gray-300'>
      <UploadStatusBar progress={progress} />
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
          {count > 0 ? (
            <>
              <p className='font-semibold'>{count} {count === 1 ? 'file' : 'files'} across {dates.length} {dates.length === 1 ? 'day' : 'days'}:</p>
              <ul className='flex flex-col gap-1'>
                {dates.map((d) => {
                  const n = plan.byDate.get(d)?.length || 0;
                  return <li key={d}>{formatDate(d)}: <b>{n}</b> {n === 1 ? 'file' : 'files'}</li>;
                })}
              </ul>
            </>
          ) : <p>None of these files can be placed automatically.</p>}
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
