/**
 * Names for coordinates, using OpenStreetMap (free, no key).
 *
 * 1. Overpass: the best named point of interest nearby (waterfall, viewpoint, attraction, park,
 *    café…), so a stop at "Rainbow Falls" is not named after the road next to it.
 * 2. Nominatim: the town/village, and the fallback name when nothing notable is nearby.
 *
 * Both services ask for light use, so requests are queued (~1 per second) and cached in localStorage.
 */

const CACHE_KEY = 'adventures.geocode.v2';
let queue: Promise<unknown> = Promise.resolve();

const readCache = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
  } catch {
    return {};
  }
};

const cacheKey = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

const toRad = (x: number) => (x * Math.PI) / 180;
const metres = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const h = Math.sin(toRad(bLat - aLat) / 2) ** 2
    + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(toRad(bLng - aLng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
};

interface OsmElement {
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Lower is better: natural sights and attractions first, then parks/historic, then cafés, then shops. */
const weightOf = (t: Record<string, string>): number => {
  if (t.natural) return 0;
  if (t.tourism && /attraction|viewpoint|museum|gallery|zoo|aquarium|theme_park|artwork/.test(t.tourism)) return 0;
  if (t.leisure || t.historic) return 1;
  if (t.tourism) return 1.5; // hotels, campsites…
  if (t.amenity) return 2;
  return 3;
};

const nearbyPoi = async (lat: number, lng: number): Promise<string | null> => {
  const at = `${lat},${lng}`;
  const query = `[out:json][timeout:8];(
    nwr(around:300,${at})["name"]["natural"~"waterfall|peak|beach|bay|cave_entrance|volcano|spring|cape|glacier|hot_spring|cliff|arch|lake|water"];
    nwr(around:300,${at})["name"]["tourism"]["tourism"!="information"];
    nwr(around:250,${at})["name"]["leisure"~"park|nature_reserve|garden|beach_resort|marina|water_park"];
    nwr(around:200,${at})["name"]["historic"];
    nwr(around:120,${at})["name"]["amenity"~"restaurant|cafe|pub|bar|ice_cream|marketplace|place_of_worship|theatre|library|ferry_terminal"];
    nwr(around:60,${at})["name"]["shop"];
  );out center tags 50;`;
  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
  });
  if (!res.ok) return null;
  const { elements } = (await res.json()) as { elements: OsmElement[] };
  const ranked = (elements || [])
    .map((e) => {
      const eLat = e.lat ?? e.center?.lat;
      const eLng = e.lon ?? e.center?.lon;
      const tags = e.tags || {};
      if (eLat === undefined || eLng === undefined || !tags.name) return null;
      return { name: tags['name:en'] || tags.name, score: weightOf(tags) * 150 + metres(lat, lng, eLat, eLng) };
    })
    .filter((x): x is { name: string; score: number } => x !== null)
    .sort((a, b) => a.score - b.score);
  return ranked[0]?.name || null;
};

const nominatim = async (lat: number, lng: number): Promise<{ primary: string | null; locality: string | null; display: string | null }> => {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`,
    { headers: { 'Accept-Language': 'en' } },
  );
  if (!res.ok) return { primary: null, locality: null, display: null };
  const data = await res.json();
  const a = data?.address || {};
  return {
    primary: data?.name || a.tourism || a.amenity || a.leisure || a.natural || a.peak || a.shop || a.building || a.road || null,
    locality: a.village || a.town || a.city || a.suburb || a.municipality || a.county || null,
    display: data?.display_name || null,
  };
};

const pause = () => new Promise((r) => setTimeout(r, 1100));

export const reverseGeocode = (lat: number, lng: number): Promise<string | null> => {
  const key = cacheKey(lat, lng);
  const cached = readCache()[key];
  if (cached) return Promise.resolve(cached);

  const run = async (): Promise<string | null> => {
    const again = readCache()[key];
    if (again) return again;
    try {
      const poi = await nearbyPoi(lat, lng).catch(() => null);
      await pause();
      const n = await nominatim(lat, lng).catch(() => ({ primary: null, locality: null, display: null }));
      const primary = poi || n.primary;
      const parts = [primary, n.locality].filter((p, i, arr) => p && arr.indexOf(p) === i);
      const name = parts.length ? parts.join(', ') : n.display;
      if (name) {
        const cache = readCache();
        cache[key] = name;
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
      }
      return name;
    } catch {
      return null;
    } finally {
      await pause();
    }
  };

  const result = queue.then(run, run);
  queue = result.catch(() => null);
  return result;
};
