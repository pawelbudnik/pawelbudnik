/* eslint-disable @next/next/no-img-element */
import { useEffect, useMemo, useState } from 'react';
import { Place, dateInZone, distanceM, formatDate, formatTime, timeZoneAt } from '../../../utils/adventures';
import { SAME_PLACE_LIMIT_METRES, UploadItem, suggestPlace } from '../../../utils/dayUpload';
import { PreparedMedia, prepareMedia } from '../../../utils/media';
import { DuplicateReason, duplicateLabel, findDuplicates } from '../../../utils/duplicates';

interface Props {
  files: File[];
  date: string;
  places: Place[];
  target: Place | null; // set when "+ Photos" was pressed on a specific place
  onCancel: () => void;
  onConfirm: (items: UploadItem[]) => void;
}

interface Row {
  file: File;
  prepared: PreparedMedia | null;
  error: string | null;
  thumb: string | null;
  note: string;
  tone: 'match' | 'neutral' | 'warn';
  checked: boolean;
  disabled: boolean;
  duplicate?: DuplicateReason | null;
}

const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

/** Local calendar day a photo was taken, in the time zone of where it was taken. */
const photoDay = (p: PreparedMedia): string | null => {
  if (!p.takenAt) return null;
  const tz = p.lat !== null && p.lng !== null ? timeZoneAt(p.lat, p.lng) : undefined;
  return dateInZone(p.takenAt, tz);
};

const describe = (p: PreparedMedia, date: string, places: Place[], target: Place | null): Omit<Row, 'file' | 'prepared' | 'error' | 'thumb'> => {
  const day = photoDay(p);
  const otherDay = day && day !== date ? `Taken on ${formatDate(day)}` : null;
  const when = p.takenAt ? formatTime(p.takenAt, p.lat, p.lng) : null;

  if (target) {
    if (p.lat !== null && p.lng !== null) {
      const d = distanceM(target.lat, target.lng, p.lat, p.lng);
      if (d <= SAME_PLACE_LIMIT_METRES) {
        return { note: `Taken here (${km(d)})${when ? ` · ${when}` : ''}${otherDay ? ` · ${otherDay}` : ''}`, tone: otherDay ? 'warn' : 'match', checked: !otherDay, disabled: false };
      }
      const s = suggestPlace(places, p);
      const near = s.kind === 'near' && s.place.id !== target.id ? ` · near ${s.place.name}` : '';
      return { note: `${km(d)} from ${target.name}${near}${otherDay ? ` · ${otherDay}` : ''}`, tone: 'neutral', checked: false, disabled: false };
    }
    return { note: `No location in file${when ? ` · ${when}` : ''}${otherDay ? ` · ${otherDay}` : ''}`, tone: otherDay ? 'warn' : 'neutral', checked: !otherDay, disabled: false };
  }

  const s = suggestPlace(places, p);
  let note: string;
  let tone: Row['tone'] = 'match';
  if (s.kind === 'near') note = `→ ${s.place.name}`;
  else if (s.kind === 'new') note = '→ new place where it was taken';
  else if (s.kind === 'time') { note = `→ ${s.place.name} (no location, matched by time)`; tone = 'neutral'; }
  else return { note: 'No location in file and no places yet: share a Timeline place first, or add it from a place', tone: 'warn', checked: false, disabled: true };
  if (otherDay) return { note: `${otherDay} · ${note}`, tone: 'warn', checked: false, disabled: false };
  return { note: when ? `${note} · ${when}` : note, tone, checked: true, disabled: false };
};

/** Shows where each picked photo/video will go, with sensible ones pre-ticked, before anything is uploaded. */
const MediaReview = ({ files, date, places, target, onCancel, onConfirm }: Props): JSX.Element => {
  const [rows, setRows] = useState<Row[]>(() => files.map((file) => ({
    file, prepared: null, error: null, thumb: null, note: 'Reading…', tone: 'neutral', checked: false, disabled: true,
  })));
  const [read, setRead] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    const preparedList: (PreparedMedia | null)[] = files.map(() => null);
    (async () => {
      for (let i = 0; i < files.length; i += 1) {
        if (cancelled) return;
        const file = files[i];
        let row: Partial<Row>;
        try {
          const prepared = await prepareMedia(file);
          const thumb = URL.createObjectURL(prepared.type === 'image' ? prepared.blob : file);
          urls.push(thumb);
          preparedList[i] = prepared;
          row = { prepared, thumb, error: null, ...describe(prepared, date, places, target) };
        } catch (e) {
          row = { error: (e as Error).message, note: (e as Error).message, tone: 'warn', checked: false, disabled: true };
        }
        if (cancelled) return;
        setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...row } : r)));
        if (i < files.length - 1) setRead(i + 1);
      }
      // Duplicates of what's already uploaded (or queued, or picked twice) start unticked
      const dups = await findDuplicates(preparedList).catch(() => preparedList.map(() => null));
      if (cancelled) return;
      setRows((prev) => prev.map((r, j) => (dups[j] ? { ...r, duplicate: dups[j], checked: false } : r)));
      setRead(files.length);
    })();
    return () => {
      cancelled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [files, date, places, target]);

  const chosen = useMemo(() => rows.filter((r) => r.checked && r.prepared), [rows]);
  const matching = rows.filter((r) => r.tone === 'match' && !r.duplicate).length;
  const duplicates = rows.filter((r) => r.duplicate).length;
  const reading = read < files.length;

  const toggle = (i: number) => setRows((prev) => prev.map((r, j) => (j === i && !r.disabled ? { ...r, checked: !r.checked } : r)));
  const setAll = (fn: (r: Row) => boolean) => setRows((prev) => prev.map((r) => (r.disabled ? r : { ...r, checked: fn(r) })));

  return (
    <div className='fixed inset-0 z-[160] bg-black/60 flex items-end sm:items-center justify-center'>
      <div className='bg-white dark:bg-gray-800 w-full sm:max-w-2xl max-h-[92vh] sm:rounded-xl rounded-t-xl flex flex-col'>
        <div className='p-4 border-b border-gray-200 dark:border-gray-700'>
          <p className='font-bold dark:text-gray-200'>
            {target ? `Add to ${target.name}` : `Add to ${formatDate(date)}`}
          </p>
          <p className='text-xs text-gray-500 dark:text-gray-400 mt-1'>
            {reading
              ? `Reading location and time… ${read} of ${files.length}`
              : target
                ? `${matching} of ${files.length} were taken at this place and are ticked. Tick others to add them here anyway.`
                : 'Each file goes to the place where it was taken. Files from other days are not ticked.'}
          </p>
          {!reading && duplicates > 0 && (
            <p className='text-xs mt-2 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 px-3 py-2'>
              ⚠️ {duplicates} {duplicates === 1 ? 'file is a duplicate' : 'files are duplicates'} of photos/videos you already have.
              {' '}They&#39;re not ticked; tick them to upload anyway.
            </p>
          )}
          {!reading && (
            <p className='text-xs mt-2 flex flex-wrap gap-x-4 gap-y-1'>
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => setAll(() => true)}>Select all</span>
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => setAll((r) => r.tone === 'match' && !r.duplicate)}>Only matching</span>
              {duplicates > 0 && (
                <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => setRows((prev) => prev.map((r) => (r.duplicate ? { ...r, checked: false } : r)))}>
                  Skip duplicates
                </span>
              )}
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => setAll(() => false)}>None</span>
            </p>
          )}
        </div>

        <ul className='overflow-y-auto flex-1 divide-y divide-gray-100 dark:divide-gray-700'>
          {rows.map((r, i) => (
            <li key={`${r.file.name}-${i}`} className={`flex items-center gap-3 p-3 ${r.disabled ? 'opacity-50' : 'cursor-pointer'}`} onClick={() => toggle(i)}>
              <input type='checkbox' checked={r.checked} disabled={r.disabled} readOnly className='shrink-0' />
              <div className='w-14 h-14 shrink-0 rounded-lg overflow-hidden bg-gray-200 dark:bg-gray-900'>
                {r.thumb && (r.prepared?.type === 'video'
                  ? <video src={`${r.thumb}#t=0.1`} muted playsInline preload='metadata' className='w-full h-full object-contain' />
                  : <img src={r.thumb} alt='' className='w-full h-full object-contain' />)}
              </div>
              <div className='min-w-0 flex-1'>
                <p className='text-sm truncate dark:text-gray-200'>{r.file.name}</p>
                {r.duplicate && <p className='text-xs font-semibold text-amber-700 dark:text-amber-400'>⚠️ {duplicateLabel(r.duplicate)}</p>}
                <p className={`text-xs ${r.tone === 'match' ? 'text-green-700 dark:text-green-400' : r.tone === 'warn' ? 'text-amber-700 dark:text-amber-400' : 'text-gray-500 dark:text-gray-400'}`}>
                  {r.note}
                </p>
              </div>
            </li>
          ))}
        </ul>

        <div className='p-4 border-t border-gray-200 dark:border-gray-700 flex gap-3'>
          <span className='flex-1 self-center text-sm text-gray-600 dark:text-gray-300 cursor-pointer hover:underline' onClick={onCancel}>Cancel</span>
          <button
            disabled={reading || chosen.length === 0}
            onClick={() => onConfirm(chosen.map((r) => ({ file: r.file, prepared: r.prepared as PreparedMedia })))}
            className='px-6 py-2.5 normal-case disabled:opacity-40'
          >
            Upload {chosen.length || ''}
          </button>
        </div>
      </div>
    </div>
  );
};

export default MediaReview;
