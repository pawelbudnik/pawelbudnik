/**
 * Upload photos/videos into a day: used by the day editor and by "Share to Adventures".
 * Each file goes to the place matching its GPS (a new place is created when nothing is near),
 * otherwise to the place closest in time.
 */
import { Entry, Place, distanceM, fetchEntryByDate } from './adventures';
import { getSupabase, MEDIA_BUCKET } from './supabase';
import { reverseGeocode } from './geocode';
import { prepareMedia, uploadToStorage, PreparedMedia } from './media';

const SAME_PLACE_METRES = 400;

export const timeOf = (p: Pick<Place, 'arrived_at'>): number =>
  (p.arrived_at ? new Date(p.arrived_at).getTime() : Number.POSITIVE_INFINITY);

/** The day's entry with its places and media, created if it does not exist yet. */
export const ensureEntry = async (date: string): Promise<Entry> => {
  const existing = await fetchEntryByDate(date);
  if (existing) return existing;
  const { data, error } = await getSupabase().from('entries').upsert({ date }, { onConflict: 'date' }).select('*').single();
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

/** Pick the place a file belongs to: GPS nearest → time window → closest in time → newly created from GPS. */
const resolvePlaceFor = async (entry: Entry, places: Place[], m: PreparedMedia): Promise<Place> => {
  if (m.lat !== null && m.lng !== null) {
    const nearest = places
      .map((p) => ({ p, d: distanceM(p.lat, p.lng, m.lat as number, m.lng as number) }))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d <= SAME_PLACE_METRES) return nearest.p;
    const name = (await reverseGeocode(m.lat, m.lng)) || 'Somewhere';
    const created = await insertPlace(entry.id, {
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
      if (timed.length) return [...timed].sort((a, b) => Math.abs(timeOf(a) - t) - Math.abs(timeOf(b) - t))[0];
    }
    return places[places.length - 1];
  }
  throw new Error('has no GPS location and this day has no places yet. Share a Timeline location first, or add it to a place.');
};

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
  onProgress?: (done: number, total: number) => void,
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
    onProgress?.(i, items.length);
    try {
      const prepared = items[i].prepared || (await prepareMedia(file));
      const before = places.length;
      const place = target || (await resolvePlaceFor(entry, places, prepared));
      if (places.length > before) resort = true;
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
          resort = true;
        }
      }
    } catch (err) {
      const msg = (err as Error).message;
      failures.push(msg.startsWith(file.name) ? msg : `${file.name}: ${msg}`);
    }
  }
  onProgress?.(items.length, items.length);
  if (resort) await sortPlacesByTime(entry.id);
  return failures;
};
