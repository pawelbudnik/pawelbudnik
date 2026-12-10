import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Entry, Media, Place, distanceM, fetchEntryByDate, formatDate,
} from '../../../utils/adventures';
import { getSupabase, MEDIA_BUCKET } from '../../../utils/supabase';
import { reverseGeocode } from '../../../utils/geocode';
import { prepareMedia, uploadToStorage, PreparedMedia } from '../../../utils/media';
import { TimelineVisit } from '../../../utils/timeline';
import DynamicMap, { MapPoint } from '../DynamicMap';
import PlaceEditor from './PlaceEditor';
import TimelinePanel from './TimelinePanel';

interface Props {
  date: string;
  onChanged: () => void; // tell the parent the list of days changed
}

const SAME_PLACE_METRES = 400;

const timeOf = (p: Place) => (p.arrived_at ? new Date(p.arrived_at).getTime() : Number.POSITIVE_INFINITY);

const DayEditor = ({ date, onChanged }: Props): JSX.Element => {
  const sb = getSupabase();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dayVisits, setDayVisits] = useState<TimelineVisit[]>([]);
  const dayUpload = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const e = await fetchEntryByDate(date);
    setEntry(e);
    return e;
  }, [date]);

  useEffect(() => {
    setLoading(true);
    setErrors([]);
    setStatus(null);
    reload().catch((e) => setErrors([e.message])).finally(() => setLoading(false));
  }, [reload]);

  /** Wrap an action: lock the UI, show status, collect errors, reload afterwards. */
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    setErrors([]);
    setStatus(label);
    try {
      await fn();
      setStatus('Saved ✓');
    } catch (e) {
      setErrors((prev) => [...prev, (e as Error).message]);
      setStatus(null);
    } finally {
      await reload().catch(() => undefined);
      onChanged();
      setBusy(false);
    }
  };

  const ensureEntry = async (): Promise<Entry> => {
    if (entry) return entry;
    const { data, error } = await sb.from('entries').upsert({ date }, { onConflict: 'date' }).select('*').single();
    if (error) throw error;
    const created = { ...(data as Entry), places: [] };
    setEntry(created);
    return created;
  };

  /** Re-number places by arrival time (places without a time keep their relative order at the end). */
  const sortPlacesByTime = async (entryId: string) => {
    const { data, error } = await sb.from('places').select('id, arrived_at, position').eq('entry_id', entryId);
    if (error) throw error;
    const sorted = [...(data as Place[])].sort((a, b) => (timeOf(a) - timeOf(b)) || (a.position - b.position));
    await Promise.all(sorted.map((p, i) => (p.position === i ? null : sb.from('places').update({ position: i }).eq('id', p.id))));
  };

  const insertPlace = async (entryId: string, fields: Partial<Place>): Promise<Place> => {
    const { data, error } = await sb.from('places').insert({ entry_id: entryId, position: 9999, ...fields }).select('*').single();
    if (error) throw error;
    return { ...(data as Place), media: [] };
  };

  // ---- Entry fields --------------------------------------------------------
  const saveEntry = (fields: Partial<Pick<Entry, 'title' | 'story' | 'published'>>) =>
    run('Saving…', async () => {
      const e = await ensureEntry();
      const { error } = await sb.from('entries').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', e.id);
      if (error) throw error;
    });

  const deleteEntry = () =>
    run('Deleting day…', async () => {
      if (!entry) return;
      const paths = entry.places.flatMap((p) => p.media.map((m) => m.path));
      if (paths.length) await sb.storage.from(MEDIA_BUCKET).remove(paths);
      const { error } = await sb.from('entries').delete().eq('id', entry.id);
      if (error) throw error;
    });

  // ---- Timeline -----------------------------------------------------------
  const shareVisits = (visits: (TimelineVisit & { resolvedName: string | null })[]) =>
    run('Sharing locations…', async () => {
      const e = await ensureEntry();
      for (const v of visits) {
        const name = v.resolvedName || (await reverseGeocode(v.lat, v.lng)) || 'Somewhere';
        await insertPlace(e.id, {
          name, lat: v.lat, lng: v.lng, arrived_at: v.startTime, left_at: v.endTime,
          source: 'timeline', google_place_id: v.placeId,
        });
      }
      await sortPlacesByTime(e.id);
    });

  // ---- Media --------------------------------------------------------------
  /** Pick the place a file belongs to: GPS nearest → time window → closest in time → newly created from GPS. */
  const resolvePlaceFor = async (e: Entry, places: Place[], m: PreparedMedia): Promise<Place> => {
    if (m.lat !== null && m.lng !== null) {
      const nearest = places
        .map((p) => ({ p, d: distanceM(p.lat, p.lng, m.lat as number, m.lng as number) }))
        .sort((a, b) => a.d - b.d)[0];
      if (nearest && nearest.d <= SAME_PLACE_METRES) return nearest.p;
      const name = (await reverseGeocode(m.lat, m.lng)) || 'Somewhere';
      const created = await insertPlace(e.id, {
        name, lat: m.lat, lng: m.lng, arrived_at: m.takenAt, left_at: m.takenAt, source: 'photo',
      });
      places.push(created);
      return created;
    }
    if (places.length) {
      if (m.takenAt) {
        const t = new Date(m.takenAt).getTime();
        const inside = places.find((p) => p.arrived_at && p.left_at
          && new Date(p.arrived_at).getTime() <= t && t <= new Date(p.left_at).getTime());
        if (inside) return inside;
        const timed = places.filter((p) => p.arrived_at);
        if (timed.length) {
          return timed.sort((a, b) => Math.abs(timeOf(a) - t) - Math.abs(timeOf(b) - t))[0];
        }
      }
      return places[places.length - 1];
    }
    throw new Error('has no GPS location and this day has no places yet. Share a Timeline location first, or add it to a place.');
  };

  const uploadFiles = (files: File[], target: Place | null) =>
    run('Uploading…', async () => {
      const e = await ensureEntry();
      const places = [...(entry?.places || [])];
      const failures: string[] = [];
      const nextPos: Record<string, number> = {};
      places.forEach((p) => { nextPos[p.id] = p.media.length; });
      let createdPlace = false;
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setStatus(`Uploading ${i + 1} of ${files.length}…`);
        try {
          const prepared = await prepareMedia(file);
          const before = places.length;
          const place = target || (await resolvePlaceFor(e, places, prepared));
          if (places.length > before) createdPlace = true;
          const path = await uploadToStorage(prepared, date);
          const { error } = await sb.from('media').insert({
            place_id: place.id,
            path,
            type: prepared.type,
            width: prepared.width,
            height: prepared.height,
            taken_at: prepared.takenAt,
            position: nextPos[place.id] ?? 0,
          });
          if (error) {
            await sb.storage.from(MEDIA_BUCKET).remove([path]);
            throw error;
          }
          nextPos[place.id] = (nextPos[place.id] ?? 0) + 1;
          // Places made from photos/videos get their time range from the media's capture times
          if (place.source === 'photo' && prepared.takenAt) {
            const t = prepared.takenAt;
            const ms = (iso: string) => new Date(iso).getTime();
            const arrived = !place.arrived_at || ms(t) < ms(place.arrived_at) ? t : place.arrived_at;
            const left = !place.left_at || ms(t) > ms(place.left_at) ? t : place.left_at;
            if (arrived !== place.arrived_at || left !== place.left_at) {
              await sb.from('places').update({ arrived_at: arrived, left_at: left }).eq('id', place.id);
              place.arrived_at = arrived;
              place.left_at = left;
              createdPlace = true; // re-sort places by time at the end
            }
          }
        } catch (err) {
          const msg = (err as Error).message;
          failures.push(msg.startsWith(file.name) ? msg : `${file.name}: ${msg}`);
        }
      }
      if (createdPlace) await sortPlacesByTime(e.id);
      if (failures.length) throw new Error(failures.join('\n'));
    });

  const updateMedia = (m: Media, fields: Partial<Pick<Media, 'caption'>>) =>
    run('Saving…', async () => {
      const { error } = await sb.from('media').update(fields).eq('id', m.id);
      if (error) throw error;
    });

  const deleteMedia = (m: Media) =>
    run('Deleting…', async () => {
      const { error } = await sb.from('media').delete().eq('id', m.id);
      if (error) throw error;
      await sb.storage.from(MEDIA_BUCKET).remove([m.path]);
    });

  // ---- Places -------------------------------------------------------------
  const updatePlace = (p: Place, fields: Partial<Pick<Place, 'name' | 'story'>>) =>
    run('Saving…', async () => {
      const { error } = await sb.from('places').update(fields).eq('id', p.id);
      if (error) throw error;
    });

  const deletePlace = (p: Place) =>
    run('Deleting…', async () => {
      const paths = p.media.map((m) => m.path);
      const { error } = await sb.from('places').delete().eq('id', p.id);
      if (error) throw error;
      if (paths.length) await sb.storage.from(MEDIA_BUCKET).remove(paths);
    });

  const movePlace = (index: number, delta: number) =>
    run('Reordering…', async () => {
      if (!entry) return;
      const order = [...entry.places];
      const [item] = order.splice(index, 1);
      order.splice(index + delta, 0, item);
      await Promise.all(order.map((p, i) => sb.from('places').update({ position: i }).eq('id', p.id)));
    });

  // ---- Render -------------------------------------------------------------
  const places = entry?.places || [];
  const mapPoints: MapPoint[] = [
    ...places.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, label: p.name, group: 'day' })),
    ...dayVisits
      .filter((v) => !places.some((p) => distanceM(p.lat, p.lng, v.lat, v.lng) < 75))
      .map((v) => ({ id: v.key, lat: v.lat, lng: v.lng, label: 'Not shared (Timeline)', muted: true })),
  ];

  if (loading) return <p className='text-gray-500 py-10'>Loading…</p>;

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex items-center justify-between gap-4 flex-wrap'>
        <div>
          <h2 className='text-2xl sm:text-3xl dark:text-gray-200'>{formatDate(date)}</h2>
          <p className='text-sm text-gray-500 dark:text-gray-400'>
            {entry
              ? (entry.published
                ? <>Visible at <Link className='text-[#0071C5] hover:underline' href={`/adventures/${date}`} target='_blank'>/adventures/{date}</Link></>
                : 'Hidden draft, not shown on the site')
              : 'Nothing posted for this day yet'}
          </p>
        </div>
        <div className='text-sm h-5 text-[#0071C5]'>{busy || status ? status : ''}</div>
      </div>

      {errors.length > 0 && (
        <div className='rounded-lg bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-sm p-3 whitespace-pre-line'>
          {errors.join('\n')}
        </div>
      )}

      <div className='grid lg:grid-cols-5 gap-6'>
        {/* Left: day story + places */}
        <div className='lg:col-span-3 flex flex-col gap-4'>
          <div className='rounded-xl bg-white dark:bg-gray-800 shadow-lg shadow-gray-300 dark:shadow-none p-4 flex flex-col gap-3'>
            <input
              key={`title-${entry?.id}-${date}`}
              defaultValue={entry?.title || ''}
              placeholder='Title for the day (optional)'
              onBlur={(e) => e.target.value !== (entry?.title || '') && saveEntry({ title: e.target.value })}
              className='w-full font-bold text-xl bg-transparent dark:text-gray-200 border-b border-gray-200 dark:border-gray-700 focus:border-[#0071C5] outline-none py-1'
            />
            <textarea
              key={`story-${entry?.id}-${date}`}
              defaultValue={entry?.story || ''}
              placeholder="How was the day? (optional)"
              rows={4}
              onBlur={(e) => e.target.value !== (entry?.story || '') && saveEntry({ story: e.target.value })}
              className='w-full p-2 rounded-lg bg-gray-50 dark:bg-gray-900 dark:text-gray-200 border border-gray-200 dark:border-gray-700 focus:border-[#0071C5] outline-none'
            />
            {entry && (
              <div className='flex items-center justify-between flex-wrap gap-2'>
                <label className='flex items-center gap-2 text-sm dark:text-gray-300 cursor-pointer'>
                  <input type='checkbox' checked={entry.published} disabled={busy}
                    onChange={(e) => saveEntry({ published: e.target.checked })} />
                  Visible on /adventures
                </label>
                <span
                  onClick={() => !busy && window.confirm('Delete this whole day, with all its places, photos and videos?') && deleteEntry()}
                  className='text-sm text-red-600 cursor-pointer hover:underline'
                >
                  Delete day
                </span>
              </div>
            )}
          </div>

          <div
            className='rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-4 text-center text-sm text-gray-600 dark:text-gray-400'
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) uploadFiles(Array.from(e.dataTransfer.files), null); }}
          >
            <p>Drop photos and videos here, or{' '}
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => !busy && dayUpload.current?.click()}>choose files</span>.
            </p>
            <p className='text-xs mt-1 text-gray-500'>
              Photos and videos are pinned by the GPS location and time stored in them (a new place is created if needed).
              Files without GPS go to the place closest in time.
            </p>
            <input ref={dayUpload} type='file' accept='image/*,video/*' multiple className='hidden'
              onChange={(e) => { if (e.target.files?.length) uploadFiles(Array.from(e.target.files), null); e.target.value = ''; }} />
          </div>

          {places.map((p, i) => (
            <PlaceEditor
              key={p.id}
              place={p}
              index={i}
              total={places.length}
              busy={busy}
              onUpdate={(fields) => updatePlace(p, fields)}
              onDelete={() => deletePlace(p)}
              onMove={(delta) => movePlace(i, delta)}
              onUpload={(files) => uploadFiles(files, p)}
              onUpdateMedia={updateMedia}
              onDeleteMedia={deleteMedia}
            />
          ))}
        </div>

        {/* Right: map + timeline */}
        <div className='lg:col-span-2 flex flex-col gap-4'>
          {mapPoints.length > 0 && <DynamicMap points={mapPoints} className='h-72' />}
          <TimelinePanel date={date} places={places} busy={busy} onShare={shareVisits} onVisitsForDate={setDayVisits} />
        </div>
      </div>
    </div>
  );
};

export default DayEditor;
