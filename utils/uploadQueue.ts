/**
 * Upload queue that survives bad connections and closing the app.
 *
 * Picked photos/videos are read and resized first, then saved in this browser
 * (IndexedDB) and uploaded one by one. When the connection drops, the queue
 * waits and carries on by itself (and again when the admin is reopened).
 * Big files resume from the last 5 MiB part.
 */
import type { PreparedMedia } from './media';
import { Place } from './adventures';
import { ensureEntry, resolvePlaceFor, sortPlacesByTime } from './dayUpload';
import { getSupabase } from './supabase';
import {
  MultipartState, UploadError, isRetryable, putFile,
} from './robustUpload';

export interface QueueItem {
  id: string;
  date: string;
  targetPlaceId: string | null; // forced place ("+ Photos" on a place)
  fileName: string;
  prepared: PreparedMedia;
  addedAt: number;
  attempts: number;
  error: string | null; // set when it needs you (won't retry by itself)
  // progress kept between attempts
  placeId?: string;
  key?: string;
  thumbKey?: string | null;
  fileDone?: boolean;
  thumbDone?: boolean;
  multipart?: MultipartState | null;
}

export interface QueueState {
  items: Pick<QueueItem, 'id' | 'date' | 'fileName' | 'error' | 'attempts'>[];
  current: { id: string; fileName: string; fraction: number } | null;
  waiting: 'offline' | 'retry' | null; // why nothing is moving
  retryAt: number | null;
  doneThisSession: number; // files finished in the current batch
  finishedAt: number | null; // when the last batch completed
  finishedCount: number;
}

const DB = 'adventures-uploads';
const STORE = 'queue';

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
  const req = indexedDB.open(DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = () => reject(t.error);
  });
};

const allItems = async (): Promise<QueueItem[]> =>
  ((await tx<QueueItem[]>('readonly', (s) => s.getAll() as IDBRequest<QueueItem[]>)) || []).sort((a, b) => a.addedAt - b.addedAt);
const putItem = (item: QueueItem) => tx('readwrite', (s) => { s.put(item); });
const deleteItem = (id: string) => tx('readwrite', (s) => { s.delete(id); });

// ---- state + subscribers ----------------------------------------------------
let state: QueueState = {
  items: [], current: null, waiting: null, retryAt: null, doneThisSession: 0, finishedAt: null, finishedCount: 0,
};
const listeners = new Set<(s: QueueState) => void>();
const doneListeners = new Set<(date: string) => void>();
const emit = (patch: Partial<QueueState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
};
const refreshItems = async () => {
  const items = await allItems();
  emit({ items: items.map(({ id, date, fileName, error, attempts }) => ({ id, date, fileName, error, attempts })) });
  return items;
};

export const subscribeQueue = (fn: (s: QueueState) => void): (() => void) => {
  listeners.add(fn);
  fn(state);
  return () => { listeners.delete(fn); };
};

/** Called with the day each time a file has been added to it. */
export const onUploaded = (fn: (date: string) => void): (() => void) => {
  doneListeners.add(fn);
  return () => { doneListeners.delete(fn); };
};

// ---- adding ------------------------------------------------------------------
const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const enqueue = async (
  files: { date: string; fileName: string; prepared: PreparedMedia; targetPlaceId?: string | null }[],
): Promise<void> => {
  if (!files.length) return;
  navigator.storage?.persist?.().catch(() => undefined); // ask the browser not to clear the queue
  const now = Date.now();
  for (let i = 0; i < files.length; i += 1) {
    const f = files[i];
    await putItem({
      id: uuid(), date: f.date, fileName: f.fileName, prepared: f.prepared,
      targetPlaceId: f.targetPlaceId || null, addedAt: now + i, attempts: 0, error: null,
    });
  }
  await refreshItems();
  startQueue();
};

/** Fingerprints of files waiting in the queue (so they count as duplicates too). */
export const queuedFingerprints = async (): Promise<Set<string>> =>
  new Set((await allItems().catch(() => [])).map((i) => i.prepared.fingerprint).filter((f): f is string => Boolean(f)));

export const retryItem = async (id: string): Promise<void> => {
  const item = (await allItems()).find((i) => i.id === id);
  if (item) await putItem({ ...item, error: null, attempts: 0 });
  await refreshItems();
  startQueue(true);
};

export const retryAll = async (): Promise<void> => {
  const items = await allItems();
  await Promise.all(items.filter((i) => i.error).map((i) => putItem({ ...i, error: null, attempts: 0 })));
  await refreshItems();
  startQueue(true);
};

export const removeItem = async (id: string): Promise<void> => {
  await deleteItem(id);
  await refreshItems();
};

// ---- processing ----------------------------------------------------------------
const sleepUntil = (ms: number) => new Promise<void>((resolve) => {
  let done = false;
  const finish = () => { if (done) return; done = true; window.clearTimeout(t); window.removeEventListener('online', finish); wakeUp = null; resolve(); };
  const t = window.setTimeout(finish, ms);
  window.addEventListener('online', finish);
  wakeUp = finish;
});
let wakeUp: (() => void) | null = null;
let running = false;
let wakeLock: { release: () => Promise<void> } | null = null;

const keepScreenOn = async (on: boolean) => {
  try {
    if (on && !wakeLock && document.visibilityState === 'visible') {
      wakeLock = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } })
        .wakeLock?.request('screen') || null;
    } else if (!on && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
};

const processItem = async (item: QueueItem, onFraction: (f: number) => void): Promise<void> => {
  let it = item;
  const save = async (patch: Partial<QueueItem>) => { it = { ...it, ...patch }; await putItem(it); };
  const sb = getSupabase();
  const p = it.prepared;

  // 1. The day and the place
  const entry = await ensureEntry(it.date);
  const places: Place[] = [...entry.places];
  let place = places.find((x) => x.id === (it.placeId || it.targetPlaceId));
  if (!place) place = await resolvePlaceFor(entry, places, p);
  if (it.placeId !== place.id) await save({ placeId: place.id });

  // 2. Storage keys (kept, so retries write to the same files)
  if (!it.key) {
    const { data } = await sb.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) throw new UploadError('Signed out. Sign in again and the upload continues.', true, 401);
    const base = `${uid}/${it.date}/${it.id}`;
    await save({ key: `${base}.${p.ext}`, thumbKey: p.thumb ? `${base}.thumb.jpg` : null });
  }

  // 3. Files
  const thumbShare = p.thumb ? 0.05 : 0;
  if (!it.fileDone) {
    const type = p.blob.type || (p.type === 'video' ? 'video/mp4' : 'image/jpeg');
    await putFile(it.key as string, p.blob, type, (f) => onFraction(f * (1 - thumbShare)), it.multipart || null,
      (m) => save({ multipart: m }));
    await save({ fileDone: true, multipart: null });
  }
  if (p.thumb && it.thumbKey && !it.thumbDone) {
    await putFile(it.thumbKey, p.thumb, 'image/jpeg', (f) => onFraction(1 - thumbShare + f * thumbShare), null, async () => undefined);
    await save({ thumbDone: true });
  }

  // 4. The database row (once)
  const { data: existing } = await sb.from('media').select('id').eq('path', it.key as string).maybeSingle();
  if (!existing) {
    const { count } = await sb.from('media').select('id', { count: 'exact', head: true }).eq('place_id', place.id);
    const { error } = await sb.from('media').insert({
      place_id: place.id,
      path: it.key,
      thumb_path: it.thumbDone ? it.thumbKey : null,
      type: p.type,
      width: p.width,
      height: p.height,
      taken_at: p.takenAt,
      fingerprint: p.fingerprint,
      position: count || 0,
    });
    if (error) throw new Error(error.message);
  }

  // 5. Places made from photos get their time range from the photos
  let resort = places.length > entry.places.length;
  if (place.source === 'photo' && p.takenAt) {
    const ms = (iso: string) => new Date(iso).getTime();
    const arrived = !place.arrived_at || ms(p.takenAt) < ms(place.arrived_at) ? p.takenAt : place.arrived_at;
    const left = !place.left_at || ms(p.takenAt) > ms(place.left_at) ? p.takenAt : place.left_at;
    if (arrived !== place.arrived_at || left !== place.left_at) {
      await sb.from('places').update({ arrived_at: arrived, left_at: left }).eq('id', place.id);
      resort = true;
    }
  }
  if (resort) await sortPlacesByTime(entry.id);
};

const BACKOFF = [5, 15, 30, 60, 120, 300]; // seconds

/** Start (or nudge) the queue. Safe to call any time. */
export const startQueue = (now = false): void => {
  if (now && wakeUp) wakeUp();
  if (running || typeof window === 'undefined') return;
  running = true;
  (async () => {
    try {
      for (;;) {
        const items = await refreshItems();
        const next = items.find((i) => !i.error);
        if (!next) break;
        if (!navigator.onLine) {
          emit({ waiting: 'offline', retryAt: null, current: null });
          await sleepUntil(60000);
          continue;
        }
        emit({ waiting: null, retryAt: null, current: { id: next.id, fileName: next.fileName, fraction: 0 } });
        keepScreenOn(true);
        try {
          await processItem(next, (fraction) => emit({ current: { id: next.id, fileName: next.fileName, fraction } }));
          await deleteItem(next.id);
          emit({ doneThisSession: state.doneThisSession + 1, current: null });
          doneListeners.forEach((l) => l(next.date));
        } catch (e) {
          const fresh = (await allItems()).find((i) => i.id === next.id) || next;
          const attempts = fresh.attempts + 1;
          if (isRetryable(e) || !navigator.onLine) {
            await putItem({ ...fresh, attempts });
            const wait = BACKOFF[Math.min(attempts - 1, BACKOFF.length - 1)] * 1000;
            emit({ current: null, waiting: navigator.onLine ? 'retry' : 'offline', retryAt: Date.now() + wait });
            await sleepUntil(wait);
          } else {
            await putItem({ ...fresh, attempts, error: (e as Error).message || 'Failed' });
            emit({ current: null });
          }
        }
      }
    } finally {
      running = false;
      const left = state.items.filter((i) => !i.error).length;
      emit({
        current: null,
        waiting: null,
        retryAt: null,
        ...(!left && state.doneThisSession ? { finishedAt: Date.now(), finishedCount: state.doneThisSession, doneThisSession: 0 } : {}),
      });
      keepScreenOn(false);
    }
  })().catch(() => { running = false; });
};

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => startQueue(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') startQueue(true);
  });
}
