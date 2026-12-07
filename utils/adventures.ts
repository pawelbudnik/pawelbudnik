import { getSupabase, MEDIA_BUCKET } from './supabase';

export type MediaType = 'image' | 'video';

export interface Media {
  id: string;
  place_id: string;
  path: string;
  type: MediaType;
  width: number | null;
  height: number | null;
  taken_at: string | null;
  caption: string | null;
  position: number;
}

export interface Place {
  id: string;
  entry_id: string;
  name: string;
  lat: number;
  lng: number;
  arrived_at: string | null;
  left_at: string | null;
  story: string | null;
  source: 'timeline' | 'photo' | 'manual';
  google_place_id: string | null;
  position: number;
  media: Media[];
}

export interface Entry {
  id: string;
  date: string; // YYYY-MM-DD
  title: string | null;
  story: string | null;
  published: boolean;
  places: Place[];
}

export const ENTRY_SELECT = '*, places(*, media(*))';

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/** Sort nested places/media by their position (PostgREST does not order embedded rows by default). */
export const normalizeEntry = (entry: Entry): Entry => ({
  ...entry,
  places: [...(entry.places || [])]
    .sort(byPosition)
    .map((p) => ({ ...p, media: [...(p.media || [])].sort(byPosition) })),
});

export const fetchPublishedEntries = async (): Promise<Entry[]> => {
  const { data, error } = await getSupabase()
    .from('entries')
    .select(ENTRY_SELECT)
    .eq('published', true)
    .order('date', { ascending: false });
  if (error) throw error;
  return (data as Entry[]).map(normalizeEntry);
};

export const fetchEntryByDate = async (date: string): Promise<Entry | null> => {
  const { data, error } = await getSupabase()
    .from('entries')
    .select(ENTRY_SELECT)
    .eq('date', date)
    .maybeSingle();
  if (error) throw error;
  return data ? normalizeEntry(data as Entry) : null;
};

export const mediaUrl = (path: string): string =>
  getSupabase().storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;

export const formatDate = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

export const formatTime = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';

export const todayISO = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Distance in metres between two coordinates. */
export const distanceM = (aLat: number, aLng: number, bLat: number, bLng: number): number => {
  const R = 6371000;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
