/**
 * Reverse geocoding through OpenStreetMap Nominatim (free, no key).
 * Their usage policy allows at most 1 request per second, so requests are queued
 * and results cached in localStorage.
 */

const CACHE_KEY = 'adventures.geocode.v1';
let queue: Promise<unknown> = Promise.resolve();

const readCache = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
};

const cacheKey = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

/* eslint-disable @typescript-eslint/no-explicit-any */
const buildName = (data: any): string | null => {
  const a = data?.address || {};
  const primary = data?.name || a.tourism || a.amenity || a.leisure || a.natural || a.peak
    || a.shop || a.building || a.road || null;
  const locality = a.village || a.town || a.city || a.municipality || a.county || null;
  const parts = [primary, locality].filter((p, i, arr) => p && arr.indexOf(p) === i);
  return parts.length ? parts.join(', ') : data?.display_name || null;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

export const reverseGeocode = (lat: number, lng: number): Promise<string | null> => {
  const key = cacheKey(lat, lng);
  const cached = readCache()[key];
  if (cached) return Promise.resolve(cached);

  const run = async (): Promise<string | null> => {
    const again = readCache()[key];
    if (again) return again;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`,
        { headers: { 'Accept-Language': 'en' } },
      );
      if (!res.ok) return null;
      const name = buildName(await res.json());
      if (name) {
        const cache = readCache();
        cache[key] = name;
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      }
      return name;
    } catch {
      return null;
    } finally {
      await new Promise((r) => setTimeout(r, 1100));
    }
  };

  const result = queue.then(run, run);
  queue = result.catch(() => null);
  return result;
};
