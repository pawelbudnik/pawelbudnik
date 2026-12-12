import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Place, distanceM, formatTime, mapsUrl } from '../../../utils/adventures';
import { reverseGeocode } from '../../../utils/geocode';
import {
  TimelineVisit, isPrivateType, loadStoredVisits, mergeVisits, parseTimeline, storeVisits, visitsOnDate,
} from '../../../utils/timeline';
import {
  Permission, autoImportSupported, checkPermission, getLinkedFolder, linkFolder, requestPermission, runAutoImport, unlinkFolder,
} from '../../../utils/timelineAutoImport';

interface Props {
  date: string;
  places: Place[];
  busy: boolean;
  onShare: (visits: (TimelineVisit & { resolvedName: string | null })[]) => Promise<void>;
  onVisitsForDate?: (visits: TimelineVisit[]) => void;
}

const isAlreadyShared = (v: TimelineVisit, places: Place[]): boolean =>
  places.some((p) =>
    (v.placeId && p.google_place_id === v.placeId && p.arrived_at && Math.abs(new Date(p.arrived_at).getTime() - new Date(v.startTime).getTime()) < 60000)
    || (distanceM(p.lat, p.lng, v.lat, v.lng) < 75 && p.arrived_at && Math.abs(new Date(p.arrived_at).getTime() - new Date(v.startTime).getTime()) < 60000));

const TimelinePanel = ({ date, places, busy, onShare, onVisitsForDate }: Props): JSX.Element => {
  const [visits, setVisits] = useState<TimelineVisit[]>([]);
  const [names, setNames] = useState<Record<string, string | null>>({});
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => setVisits(loadStoredVisits()), []);

  // ---- Auto-import from a linked folder (desktop Chrome / Edge) ----------
  const [folder, setFolder] = useState<any>(null);
  const [folderPerm, setFolderPerm] = useState<Permission | null>(null);
  const [canAuto, setCanAuto] = useState(false);

  const autoImport = useCallback(async (handle: unknown) => {
    try {
      const r = await runAutoImport(handle);
      if (r.filesRead) {
        setVisits(r.visits);
        setImportMsg(`Auto-imported ${r.filesRead} file(s): ${r.newVisits} new visits.`);
      }
      if (r.errors.length) setImportMsg(`Some files were skipped: ${r.errors.join('; ')}`);
    } catch (e) {
      setImportMsg(`Auto-import failed: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    if (!autoImportSupported()) return undefined;
    setCanAuto(true);
    let handle: unknown = null;
    const refresh = async () => {
      if (!handle) return;
      const perm = await checkPermission(handle);
      setFolderPerm(perm);
      if (perm === 'granted') await autoImport(handle);
    };
    getLinkedFolder().then((h) => {
      handle = h;
      setFolder(h);
      refresh();
    });
    // Re-check whenever you come back to the tab (e.g. after exporting a new file)
    const onFocus = () => { refresh(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [autoImport]);

  const handleLinkFolder = async () => {
    try {
      const h = await linkFolder();
      setFolder(h);
      setFolderPerm('granted');
      await autoImport(h);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setImportMsg(`Could not link folder: ${(e as Error).message}`);
    }
  };

  const handleAllow = async () => {
    const perm = await requestPermission(folder);
    setFolderPerm(perm);
    if (perm === 'granted') await autoImport(folder);
  };

  const handleUnlink = async () => {
    await unlinkFolder();
    setFolder(null);
    setFolderPerm(null);
    setImportMsg('Folder unlinked. Visits already imported are kept.');
  };

  const dayVisits = useMemo(() => visitsOnDate(visits, date), [visits, date]);

  useEffect(() => {
    onVisitsForDate?.(dayVisits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayVisits]);

  // Pre-select visits that are not private and not shared yet
  useEffect(() => {
    const next: Record<string, boolean> = {};
    dayVisits.forEach((v) => { next[v.key] = !isPrivateType(v.semanticType) && !isAlreadyShared(v, places); });
    setSelected(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayVisits, places.length]);

  // Resolve place names (Nominatim, throttled)
  useEffect(() => {
    let cancelled = false;
    dayVisits.forEach((v) => {
      if (v.name || names[v.key] !== undefined) return;
      reverseGeocode(v.lat, v.lng).then((n) => {
        if (!cancelled) setNames((prev) => ({ ...prev, [v.key]: n }));
      });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayVisits]);

  const handleImport = async (files: FileList | null) => {
    if (!files?.length) return;
    setImportMsg('Reading…');
    try {
      let merged = loadStoredVisits();
      let added = 0;
      for (const file of Array.from(files)) {
        const parsed = parseTimeline(JSON.parse(await file.text()));
        added += parsed.length;
        merged = mergeVisits(merged, parsed);
      }
      storeVisits(merged);
      setVisits(merged);
      setImportMsg(`Imported ${added} visits. ${merged.length} stored in total.`);
    } catch (e) {
      setImportMsg(`Import failed: ${(e as Error).message}`);
    }
    if (fileInput.current) fileInput.current.value = '';
  };

  const range = visits.length
    ? `${visits[0].startTime.slice(0, 10)} → ${visits[visits.length - 1].startTime.slice(0, 10)}`
    : null;

  const chosen = dayVisits.filter((v) => selected[v.key]);

  return (
    <div className='rounded-xl bg-white dark:bg-gray-800 shadow-lg shadow-gray-300 dark:shadow-none p-4'>
      <div className='flex items-center justify-between gap-2 flex-wrap'>
        <h3 className='text-lg dark:text-gray-200'>Google Maps Timeline</h3>
        <label className='text-sm text-[#0071C5] cursor-pointer hover:underline'>
          {visits.length ? 'Import newer export' : 'Import Timeline.json'}
          <input ref={fileInput} type='file' accept='.json,application/json' multiple className='hidden'
            onChange={(e) => handleImport(e.target.files)} />
        </label>
      </div>
      <p className='text-xs text-gray-500 dark:text-gray-400 mt-1'>
        {range
          ? `${visits.length} visits on this device (${range}). Stored only in this browser.`
          : 'On your phone: Settings → Location → Location services → Timeline → Export Timeline data, then import the file here.'}
      </p>
      {canAuto && (
        <div className='mt-3 rounded-lg bg-gray-50 dark:bg-gray-900 p-3 text-xs text-gray-600 dark:text-gray-400'>
          {!folder && (
            <p>
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={handleLinkFolder}>Link a Timeline folder</span>
              {' '}to import new exports automatically every time you open this page (e.g. a Google Drive folder you export to).
            </p>
          )}
          {folder && folderPerm === 'granted' && (
            <p>
              Auto-import on from folder <b>{folder.name}</b>.{' '}
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => autoImport(folder)}>Check now</span>
              {' · '}
              <span className='cursor-pointer hover:underline' onClick={handleUnlink}>Unlink</span>
            </p>
          )}
          {folder && folderPerm !== 'granted' && (
            <p>
              Folder <b>{folder.name}</b> is linked, but the browser needs your OK again.{' '}
              <span className='text-[#0071C5] cursor-pointer hover:underline font-semibold' onClick={handleAllow}>Allow access</span>
              {' · '}
              <span className='cursor-pointer hover:underline' onClick={handleUnlink}>Unlink</span>
            </p>
          )}
        </div>
      )}
      {importMsg && <p className='text-xs mt-2 text-[#0071C5]'>{importMsg}</p>}

      {visits.length > 0 && (
        <div className='mt-4'>
          {dayVisits.length === 0 ? (
            <p className='text-sm text-gray-500 dark:text-gray-400'>No Timeline visits on this date.</p>
          ) : (
            <>
              <ul className='flex flex-col divide-y divide-gray-200 dark:divide-gray-700'>
                {dayVisits.map((v) => {
                  const shared = isAlreadyShared(v, places);
                  const name = v.name || names[v.key];
                  return (
                    <li key={v.key} className='py-2 cursor-default'>
                      <label className={`flex items-start gap-3 ${shared ? 'opacity-50' : 'cursor-pointer'}`}>
                        <input
                          type='checkbox'
                          className='mt-1'
                          disabled={shared}
                          checked={!!selected[v.key]}
                          onChange={(e) => setSelected((s) => ({ ...s, [v.key]: e.target.checked }))}
                        />
                        <span className='flex-1 min-w-0'>
                          <span className='block text-sm font-semibold dark:text-gray-200 truncate'>
                            {name === undefined ? 'Looking up…' : name || `${v.lat.toFixed(4)}, ${v.lng.toFixed(4)}`}
                          </span>
                          <span className='block text-xs text-gray-500 dark:text-gray-400'>
                            {formatTime(v.startTime, v.lat, v.lng)} – {formatTime(v.endTime, v.lat, v.lng)}
                            {v.semanticType && v.semanticType !== 'UNKNOWN' && ` · ${v.semanticType.replace(/_/g, ' ').toLowerCase()}`}
                            {isPrivateType(v.semanticType) && ' · private, not preselected'}
                            {shared && ' · already shared'}
                            {' · '}
                            <a
                              href={mapsUrl(v.lat, v.lng, v.placeId)}
                              target='_blank'
                              rel='noreferrer'
                              onClick={(e) => e.stopPropagation()}
                              className='text-[#0071C5] hover:underline'
                            >
                              Google Maps ↗
                            </a>
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <button
                disabled={busy || chosen.length === 0}
                onClick={() => onShare(chosen.map((v) => ({ ...v, resolvedName: v.name || names[v.key] || null })))}
                className='w-full mt-3 py-2 normal-case disabled:opacity-40'
              >
                Share {chosen.length} {chosen.length === 1 ? 'location' : 'locations'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default TimelinePanel;
