import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Comment, Entry, Media, Place, dayPath, distanceM, fetchEntryByDate, formatDate, myUserId, openFresh,
} from '../../../utils/adventures';
import { UploadItem, insertPlace, sortPlacesByTime } from '../../../utils/dayUpload';
import { enqueue, onUploaded } from '../../../utils/uploadQueue';
import MediaReview from './MediaReview';
import { getSupabase } from '../../../utils/supabase';
import { deleteFromStorage } from '../../../utils/media';
import { reverseGeocode } from '../../../utils/geocode';
import { TimelineVisit } from '../../../utils/timeline';
import DynamicMap, { MapPoint } from '../DynamicMap';
import PlaceEditor from './PlaceEditor';
import TimelinePanel from './TimelinePanel';

interface Props {
  date: string;
  handle: string; // the signed-in blogger's address, for "view on site" links
  onChanged: () => void; // tell the parent the list of days changed
}

const DayEditor = ({ date, handle, onChanged }: Props): JSX.Element => {
  const sb = getSupabase();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [dayVisits, setDayVisits] = useState<TimelineVisit[]>([]);
  const [review, setReview] = useState<{ files: File[]; target: Place | null; places: Place[] } | null>(null);
  const [photoPrompt, setPhotoPrompt] = useState(false);
  const dayUpload = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const e = await fetchEntryByDate(await myUserId(), date);
    setEntry(e);
    return e;
  }, [date]);

  useEffect(() => {
    setLoading(true);
    setErrors([]);
    setStatus(null);
    reload().catch((e) => setErrors([e.message])).finally(() => setLoading(false));
  }, [reload]);

  // Files finishing in the upload queue (possibly much later): refresh this day
  useEffect(() => onUploaded((d) => {
    if (d === date) reload().catch(() => undefined);
  }), [date, reload]);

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
    const { data, error } = await sb.from('entries')
      .upsert({ user_id: await myUserId(), date }, { onConflict: 'user_id,date' }).select('*').single();
    if (error) throw error;
    const created = { ...(data as Entry), places: [] };
    setEntry(created);
    return created;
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
      const paths = entry.places.flatMap((p) => p.media.flatMap((m) => [m.path, m.thumb_path]));
      const { error } = await sb.from('entries').delete().eq('id', entry.id);
      if (error) throw error;
      await deleteFromStorage(paths);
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
      setPhotoPrompt(true); // suggest adding photos from the places just shared
    });

  // ---- Media --------------------------------------------------------------
  /** Picking files first opens the review screen, which suggests where each one goes. */
  const uploadFiles = (files: File[], target: Place | null) => {
    if (!files.length) return;
    setPhotoPrompt(false);
    setReview({ files, target, places: entry?.places || [] });
  };

  /** Confirmed files go into the upload queue, which copes with bad connections. */
  const confirmUpload = async (items: UploadItem[]) => {
    const target = review?.target || null;
    setReview(null);
    await enqueue(items.filter((i) => i.prepared).map((i) => ({
      date, fileName: i.file.name, prepared: i.prepared as NonNullable<UploadItem['prepared']>, targetPlaceId: target?.id || null,
    })));
    setStatus(`${items.length} ${items.length === 1 ? 'file' : 'files'} queued for upload`);
  };

  const updateMedia = (m: Media, fields: Partial<Pick<Media, 'caption'>>) =>
    run('Saving…', async () => {
      const { error } = await sb.from('media').update(fields).eq('id', m.id);
      if (error) throw error;
    });

  const deleteComment = (c: Comment) =>
    run('Deleting comment…', async () => {
      const { error } = await sb.from('comments').delete().eq('id', c.id);
      if (error) throw error;
    });

  const deleteMedia = (m: Media) =>
    run('Deleting…', async () => {
      const { error } = await sb.from('media').delete().eq('id', m.id);
      if (error) throw error;
      await deleteFromStorage([m.path, m.thumb_path]);
    });

  // ---- Places -------------------------------------------------------------
  const updatePlace = (p: Place, fields: Partial<Pick<Place, 'name' | 'story'>>) =>
    run('Saving…', async () => {
      const { error } = await sb.from('places').update(fields).eq('id', p.id);
      if (error) throw error;
    });

  const deletePlace = (p: Place) =>
    run('Deleting…', async () => {
      const paths = p.media.flatMap((m) => [m.path, m.thumb_path]);
      const { error } = await sb.from('places').delete().eq('id', p.id);
      if (error) throw error;
      await deleteFromStorage(paths);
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
      {review && (
        <MediaReview
          files={review.files}
          date={date}
          places={review.places}
          target={review.target}
          onCancel={() => setReview(null)}
          onConfirm={confirmUpload}
        />
      )}
      <div className='flex items-center justify-between gap-4 flex-wrap'>
        <div>
          <h2 className='text-2xl sm:text-3xl dark:text-gray-200'>{formatDate(date)}</h2>
          <p className='text-sm text-gray-500 dark:text-gray-400'>
            {entry
              ? (entry.published
                ? (
                  <>
                    Visible at{' '}
                    <a
                      className='text-[#0071C5] hover:underline'
                      href={dayPath(handle, date)}
                      target='_blank'
                      rel='noreferrer'
                      onClick={(e) => { e.preventDefault(); openFresh(dayPath(handle, date)); }}
                    >
                      {dayPath(handle, date)} ↗
                    </a>
                  </>
                )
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
                  Visible on your blog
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

          {photoPrompt && !busy && (
            <div className='rounded-xl bg-[#0071C5]/10 p-4 text-sm dark:text-gray-200 flex items-center justify-between gap-3'>
              <span>Locations shared ✓ Now pick your photos and videos from this day, and they&#39;ll be matched to these places by their location.</span>
              <span className='shrink-0 font-bold text-[#0071C5] cursor-pointer hover:underline' onClick={() => dayUpload.current?.click()}>
                Add photos
              </span>
            </div>
          )}

          <div
            className='rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-4 text-center text-sm text-gray-600 dark:text-gray-400'
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) uploadFiles(Array.from(e.dataTransfer.files), null); }}
          >
            <p>Drop photos and videos here, or{' '}
              <span className='text-[#0071C5] cursor-pointer hover:underline' onClick={() => !busy && dayUpload.current?.click()}>choose files</span>.
            </p>
            <p className='text-xs mt-1 text-gray-500'>
              Pick a whole batch: you will see where each file goes before anything uploads (matched by its GPS location and time; a new place is created if needed).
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
              onDeleteComment={deleteComment}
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
