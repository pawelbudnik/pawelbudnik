/**
 * Upload photos/videos into a day: used by the day editor and by "Share to Adventures".
 * Each file goes to the place matching its GPS (a new place is created when nothing is near),
 * otherwise to the place closest in time.
 */
import { Entry, Place, distanceM, fetchEntryByDate, myUserId } from './adventures';
import { getSupabase } from './supabase';
import { reverseGeocode } from './geocode';
import {
  deleteFromStorage, prepareMedia, uploadToStorage, PreparedMedia,
} from './media';

const SAME_PLACE_METRES = 400;

export const timeOf = (p: Pick<Place, 'arrived_at'>): number =>
  (p.arrived_at ? new Date(p.arrived_at).getTime() : Number.POSITIVE_INFINITY);

/** The day's entry with its places and media, created if it does not exist yet. */
export const ensureEntry = async (date: string): Promise<Entry> => {
  const userId = await myUserId();
  const existing = await fetchEntryByDate(userId, date);
  if (existing) return existing;
  const { data, error } = await getSupabase().from('entries')
    .upsert({ user_id: userId, date }, { onConflict: 'user_id,date' }).select('*').single();
  if (error) throw error;
  return { ...(data as Entry), places: [] };
};

/** Re-number places by arrival time (places without a time keep their relative order at the end). */
export const sortPlacesByTime = async (entryId: string): Promise<void> => {
  const sb = getSupabase();
  const { data, error } = await sb.from('places').select('id, arrived_at, position').eq('entry_id', entryId);
  if (error) throw error;
  const sorted = [...(data as Place[])].sort((a, b) => (timeOf(a) - timeOf(b)) || (a.position - b.position));
  await Promise.all(sorted.map((p, i) => (p.position === i ? null : sb.from('places').update({ position: i }).eq('id', p.id))));
};

export const insertPlace = async (entryId: string, fields: Partial<Place>): Promise<Place> => {
  const { data, error } = await getSupabase().from('places')
    .insert({ entry_id: entryId, position: 9999, ...fields }).select('*').single();
  if (error) throw error;
  return { ...(data as Place), media: [] };
};

export const SAME_PLACE_LIMIT_METRES = SAME_PLACE_METRES;

/** Where a file would go, without changing anything (used to preview uploads). */
export type Suggestion =
  | { kind: 'near'; place: Place; distance: number }   // GPS within ~400 m of a place
  | { kind: 'new'; lat: number; lng: number }          // GPS, but nothing near: a new place
  | { kind: 'time'; place: Place }                      // no GPS: the place matching its time
  | { kind: 'none' };                                   // no GPS and no places yet

export const suggestPlace = (places: Place[], m: Pick<PreparedMedia, 'lat' | 'lng' | 'takenAt'>): Suggestion => {
  if (m.lat !== null && m.lng !== null) {
    const nearest = places
      .map((p) => ({ p, d: distanceM(p.lat, p.lng, m.lat as number, m.lng as number) }))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d <= SAME_PLACE_METRES) return { kind: 'near', place: nearest.p, distance: nearest.d };
    return { kind: 'new', lat: m.lat, lng: m.lng };
  }
  if (places.length) {
    if (m.takenAt) {
      const t = new Date(m.takenAt).getTime();
      const inside = places.find((p) => p.arrived_at && p.left_at
        && new Date(p.arrived_at).getTime() <= t && t <= new Date(p.left_at).getTime());
      if (inside) return { kind: 'time', place: inside };
      const timed = places.filter((p) => p.arrived_at);
      if (timed.length) {
        return { kind: 'time', place: [...timed].sort((a, b) => Math.abs(timeOf(a) - t) - Math.abs(timeOf(b) - t))[0] };
      }
    }
    return { kind: 'time', place: places[places.length - 1] };
  }
  return { kind: 'none' };
};

/** Pick the place a file belongs to: GPS nearest → time window → closest in time → newly created from GPS. */
const resolvePlaceFor = async (entry: Entry, places: Place[], m: PreparedMedia): Promise<Place> => {
  const s = suggestPlace(places, m);
  if (s.kind === 'near' || s.kind === 'time') return s.place;
  if (s.kind === 'new') {
    const name = (await reverseGeocode(s.lat, s.lng)) || 'Somewhere';
    const created = await insertPlace(entry.id, {
      name, lat: s.lat, lng: s.lng, arrived_at: m.takenAt, left_at: m.takenAt, source: 'photo',
    });
    places.push(created);
    return created;
  }
  throw new Error('has no GPS location and this day has no places yet. Share a Timeline location first, or add it to a place.');
};

export interface UploadProgress {
  index: number;        // 0-based index of the current file
  total: number;        // number of files
  fileName: string;
  phase: 'reading' | 'uploading' | 'saving' | 'done';
  fraction: number;     // 0..1 progress of the current file
  overall: number;      // 0..1 progress of the whole batch
}

export interface UploadItem {
  file: File;
  prepared?: PreparedMedia; // already read (e.g. to find its date); otherwise read here
}

/**
 * Upload files into the given day. Returns one message per file that failed (empty when all went fine).
 * `target` forces every file onto one place (dropping onto a place card).
 */
export const uploadFilesToDate = async (
  date: string,
  items: UploadItem[],
  target: Place | null = null,
  onProgress?: (p: UploadProgress) => void,
): Promise<string[]> => {
  const sb = getSupabase();
  const entry = await ensureEntry(date);
  const places = [...entry.places];
  const nextPos: Record<string, number> = {};
  places.forEach((p) => { nextPos[p.id] = p.media.length; });
  const failures: string[] = [];
  let resort = false;

  for (let i = 0; i < items.length; i += 1) {
    const { file } = items[i];
    const report = (phase: UploadProgress['phase'], fraction: number) => onProgress?.({
      index: i, total: items.length, fileName: file.name, phase, fraction,
      // reading ≈ 10%, uploading ≈ 85%, saving ≈ 5% of each file
      overall: (i + (phase === 'reading' ? 0.1 * fraction : phase === 'uploading' ? 0.1 + 0.85 * fraction : 0.95 + 0.05 * fraction)) / items.length,
    });
    report('reading', 0);
    try {
      const prepared = items[i].prepared || (await prepareMedia(file));
      report('uploading', 0);
      const before = places.length;
      const place = target || (await resolvePlaceFor(entry, places, prepared));
      if (places.length > before) resort = true;
      const { path, thumbPath } = await uploadToStorage(prepared, date, (loaded, total) => report('uploading', total ? loaded / total : 0));
      report('saving', 0);
      const { error } = await sb.from('media').insert({
        place_id: place.id,
        path,
        thumb_path: thumbPath,
        type: prepared.type,
        width: prepared.width,
        height: prepared.height,
        taken_at: prepared.takenAt,
        position: nextPos[place.id] ?? 0,
      });
      if (error) {
        await deleteFromStorage([path, thumbPath]);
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
          resort = true;
        }
      }
    } catch (err) {
      const msg = (err as Error).message;
      failures.push(msg.startsWith(file.name) ? msg : `${file.name}: ${msg}`);
    }
  }
  onProgress?.({ index: items.length, total: items.length, fileName: '', phase: 'done', fraction: 1, overall: 1 });
  if (resort) await sortPlacesByTime(entry.id);
  return failures;
};
