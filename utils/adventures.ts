import tzlookup from '@photostructure/tz-lookup';
import { getSupabase } from './supabase';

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
  created_at?: string;
  thumb_path?: string | null; // small JPEG (photo thumbnail or video poster)
}

export interface Comment {
  id: string;
  place_id: string;
  media_id: string | null; // set when the comment is on a photo/video
  parent_id?: string | null; // set on the blogger's replies
  is_author?: boolean; // written by the blogger
  handled_at?: string | null; // the blogger replied or skipped it
  name: string;
  body: string;
  created_at: string;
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
  created_at?: string;
  content_at?: string;
  media: Media[];
  comments?: Comment[];
}

export interface Entry {
  id: string;
  user_id: string;
  date: string; // YYYY-MM-DD
  title: string | null;
  story: string | null;
  published: boolean;
  created_at?: string;
  content_at?: string;
  places: Place[];
}

/** Someone with a blog. Their blog lives at /adventures/<handle> (the site owner's at /adventures). */
export interface Blogger {
  user_id: string;
  handle: string;
  display_name: string;
}

/** The original blog, served at /adventures. */
export const DEFAULT_HANDLE = 'pawel';

export const blogPath = (handle: string): string =>
  (handle === DEFAULT_HANDLE ? '/adventures' : `/adventures/${handle}`);

export const dayPath = (handle: string, date: string): string => `${blogPath(handle)}/${date}`;

/** Open a public page in a new tab, skipping the ~30 s page cache so the latest edits show. */
export const openFresh = (path: string): void => {
  const [base, hash] = path.split('#');
  window.open(`${base}${base.endsWith('/') ? '' : '/'}?preview=${Date.now()}${hash ? `#${hash}` : ''}`, '_blank', 'noopener');
};

export const rssPath = (handle: string): string => `${blogPath(handle)}/rss.xml`;

export const firstName = (displayName: string): string => displayName.trim().split(/\s+/)[0] || displayName;

export const fetchBlogger = async (handle: string): Promise<Blogger | null> => {
  const { data, error } = await getSupabase()
    .from('bloggers').select('user_id, handle, display_name').eq('handle', handle).maybeSingle();
  if (error) throw error;
  return (data as Blogger) || null;
};

/** Id of the signed-in user (from the stored session, no network call). */
export const myUserId = async (): Promise<string> => {
  const { data } = await getSupabase().auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('you are signed out. Sign in again and retry.');
  return id;
};

/** When anything was last added to a day: text, a place or a photo/video. */
export const lastActivity = (e: Entry): number => {
  const times = [e.content_at, e.created_at];
  e.places.forEach((p) => {
    times.push(p.created_at, p.content_at);
    p.media.forEach((m) => times.push(m.created_at));
  });
  return Math.max(0, ...times.filter(Boolean).map((t) => new Date(t as string).getTime()));
};

export const COMMENT_COLUMNS = 'id, place_id, media_id, parent_id, is_author, handled_at, name, body, created_at';
export const ENTRY_SELECT = '*, places(*, media(*), comments(id, place_id, media_id, parent_id, is_author, handled_at, name, body, created_at))';

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/** Sort nested places/media by their position (PostgREST does not order embedded rows by default). */
export const normalizeEntry = (entry: Entry): Entry => ({
  ...entry,
  places: [...(entry.places || [])]
    .sort(byPosition)
    .map((p) => ({
      ...p,
      media: [...(p.media || [])].sort(byPosition),
      comments: [...(p.comments || [])].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    })),
});

export const fetchPublishedEntries = async (userId: string): Promise<Entry[]> => {
  const { data, error } = await getSupabase()
    .from('entries')
    .select(ENTRY_SELECT)
    .eq('user_id', userId)
    .eq('published', true)
    .order('date', { ascending: false });
  if (error) throw error;
  return (data as Entry[]).map(normalizeEntry);
};

export const fetchEntryByDate = async (userId: string, date: string): Promise<Entry | null> => {
  const { data, error } = await getSupabase()
    .from('entries')
    .select(ENTRY_SELECT)
    .eq('user_id', userId)
    .eq('date', date)
    .maybeSingle();
  if (error) throw error;
  return data ? normalizeEntry(data as Entry) : null;
};

/** Photos and videos are served from Cloudflare R2 (infra/adventures-media), which has no bandwidth fees. */
export const MEDIA_BASE = process.env.NEXT_PUBLIC_MEDIA_URL || 'https://media.pawelbudnik.com';

export const mediaUrl = (path: string): string =>
  `${MEDIA_BASE}/${path.split('/').map(encodeURIComponent).join('/')}`;

/** Small version for grids and previews: the thumbnail, or the full photo for old items without one. */
export const thumbUrl = (m: Pick<Media, 'path' | 'type' | 'thumb_path'>): string | null =>
  (m.thumb_path ? mediaUrl(m.thumb_path) : m.type === 'image' ? mediaUrl(m.path) : null);

export const formatDate = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

/** IANA time zone at a coordinate, e.g. Pacific/Auckland. */
export const timeZoneAt = (lat: number, lng: number): string | undefined => {
  try {
    return tzlookup(lat, lng);
  } catch {
    return undefined;
  }
};

/**
 * Time of day in the local time of where it happened (pass the place's coordinates).
 * Without coordinates it falls back to New Zealand time.
 */
export const formatTime = (iso: string | null, lat?: number | null, lng?: number | null): string => {
  if (!iso) return '';
  const timeZone = (typeof lat === 'number' && typeof lng === 'number' && timeZoneAt(lat, lng)) || 'Pacific/Auckland';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone });
};

/** Calendar date (YYYY-MM-DD) of a moment in a given time zone. */
export const dateInZone = (iso: string, timeZone?: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

/** Google Maps link for a place (uses Google's place id when known, so the real place page opens). */
export const mapsUrl = (lat: number, lng: number, placeId?: string | null): string =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}${placeId ? `&query_place_id=${encodeURIComponent(placeId)}` : ''}`;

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
