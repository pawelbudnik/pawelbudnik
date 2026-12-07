/**
 * Parses a Google Maps Timeline export into a flat list of visits.
 *
 * Supported formats:
 *  - Android on-device export (Timeline.json with "semanticSegments", latLng "47.68°, 7.86°")
 *  - iOS on-device export (top-level array, placeLocation "geo:47.68,7.86")
 *  - Legacy Google Takeout "Semantic Location History" monthly files ("timelineObjects" / "placeVisit")
 */

export interface TimelineVisit {
  key: string;
  startTime: string; // ISO with original offset when available
  endTime: string;
  lat: number;
  lng: number;
  placeId: string | null;
  semanticType: string | null; // HOME, WORK, INFERRED_HOME, ...
  name: string | null;         // only the legacy format includes names
}

const STORAGE_KEY = 'adventures.timeline.v1';

const parseLatLngString = (s: string | undefined): [number, number] | null => {
  if (!s) return null;
  const nums = s.replace('geo:', '').match(/-?\d+(\.\d+)?/g);
  if (!nums || nums.length < 2) return null;
  const lat = parseFloat(nums[0]);
  const lng = parseFloat(nums[1]);
  return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
};

const makeVisit = (
  startTime: string, endTime: string, coords: [number, number] | null,
  placeId: string | null, semanticType: string | null, name: string | null,
): TimelineVisit | null => {
  if (!coords || !startTime) return null;
  return {
    key: `${startTime}|${coords[0].toFixed(5)},${coords[1].toFixed(5)}`,
    startTime,
    endTime: endTime || startTime,
    lat: coords[0],
    lng: coords[1],
    placeId,
    semanticType,
    name,
  };
};

/* eslint-disable @typescript-eslint/no-explicit-any */
const fromSegment = (seg: any): TimelineVisit | null => {
  const visit = seg?.visit;
  if (!visit) return null;
  const top = visit.topCandidate || {};
  const loc = top.placeLocation;
  const coords = typeof loc === 'string'
    ? parseLatLngString(loc)
    : parseLatLngString(loc?.latLng);
  return makeVisit(
    seg.startTime, seg.endTime, coords,
    top.placeId || top.placeID || null,
    top.semanticType || null,
    null,
  );
};

const fromLegacy = (obj: any): TimelineVisit | null => {
  const pv = obj?.placeVisit;
  if (!pv) return null;
  const loc = pv.location || {};
  const coords: [number, number] | null =
    typeof loc.latitudeE7 === 'number' ? [loc.latitudeE7 / 1e7, loc.longitudeE7 / 1e7] : null;
  const d = pv.duration || {};
  const start = d.startTimestamp || (d.startTimestampMs && new Date(Number(d.startTimestampMs)).toISOString());
  const end = d.endTimestamp || (d.endTimestampMs && new Date(Number(d.endTimestampMs)).toISOString());
  return makeVisit(start, end, coords, loc.placeId || null, loc.semanticType || null, loc.name || null);
};

export const parseTimeline = (json: any): TimelineVisit[] => {
  let raw: (TimelineVisit | null)[] = [];
  if (Array.isArray(json?.semanticSegments)) {
    raw = json.semanticSegments.map(fromSegment);
  } else if (Array.isArray(json?.timelineObjects)) {
    raw = json.timelineObjects.map(fromLegacy);
  } else if (Array.isArray(json)) {
    raw = json.map((item: any) => (item?.placeVisit ? fromLegacy(item) : fromSegment(item)));
  } else {
    throw new Error('Unrecognised file. Export it from Google Maps → Settings → Location → Timeline → Export.');
  }
  return raw.filter((v): v is TimelineVisit => v !== null);
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Local calendar date (YYYY-MM-DD) of an ISO timestamp, keeping its own UTC offset if it has one. */
export const localDate = (iso: string): string => {
  if (/[+-]\d{2}:\d{2}$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Visits that overlap the given calendar day, in time order. */
export const visitsOnDate = (visits: TimelineVisit[], date: string): TimelineVisit[] =>
  visits
    .filter((v) => localDate(v.startTime) <= date && localDate(v.endTime) >= date)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));

/** Merge new visits into what was stored before (exports from different devices / periods). */
export const mergeVisits = (existing: TimelineVisit[], incoming: TimelineVisit[]): TimelineVisit[] => {
  const map = new Map(existing.map((v) => [v.key, v]));
  incoming.forEach((v) => map.set(v.key, v));
  return Array.from(map.values()).sort((a, b) => a.startTime.localeCompare(b.startTime));
};

export const loadStoredVisits = (): TimelineVisit[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  } catch {
    return [];
  }
};

export const storeVisits = (visits: TimelineVisit[]): void => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(visits));
};

export const isPrivateType = (t: string | null): boolean =>
  !!t && /HOME|WORK/i.test(t);
