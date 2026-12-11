/**
 * Auto-import of Google Timeline exports from a folder the user links once.
 * Uses the File System Access API (Chrome / Edge on desktop). The folder handle is
 * kept in IndexedDB; each visit re-reads the folder and imports new or changed .json files.
 */
import { loadStoredVisits, mergeVisits, parseTimeline, storeVisits, TimelineVisit } from './timeline';

type DirHandle = any;

const DB_NAME = 'adventures';
const STORE = 'handles';
const KEY = 'timelineFolder';
const SEEN_KEY = 'adventures.timeline.seenFiles.v1';

export const autoImportSupported = (): boolean =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window && 'indexedDB' in window;

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const idb = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
};

export const getLinkedFolder = (): Promise<DirHandle | null> =>
  idb<DirHandle | undefined>('readonly', (s) => s.get(KEY)).then((h) => h || null).catch(() => null);

export const linkFolder = async (): Promise<DirHandle> => {
  const handle = await (window as any).showDirectoryPicker({ id: 'timeline', mode: 'read' });
  await idb('readwrite', (s) => s.put(handle, KEY));
  localStorage.removeItem(SEEN_KEY);
  return handle;
};

export const unlinkFolder = async (): Promise<void> => {
  await idb('readwrite', (s) => s.delete(KEY));
  localStorage.removeItem(SEEN_KEY);
};

export type Permission = 'granted' | 'prompt' | 'denied';

export const checkPermission = async (handle: DirHandle): Promise<Permission> =>
  (await handle.queryPermission({ mode: 'read' })) as Permission;

/** Must be called from a click (browser rule). */
export const requestPermission = async (handle: DirHandle): Promise<Permission> =>
  (await handle.requestPermission({ mode: 'read' })) as Permission;

export interface AutoImportResult {
  filesRead: number;
  newVisits: number;
  total: number;
  visits: TimelineVisit[];
  errors: string[];
}

/** Read new/changed .json files in the folder and merge them into the stored visits. */
export const runAutoImport = async (handle: DirHandle): Promise<AutoImportResult> => {
  const seen: Record<string, string> = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
  let visits = loadStoredVisits();
  const before = visits.length;
  let filesRead = 0;
  const errors: string[] = [];

  for await (const entry of handle.values()) {
    if (entry.kind !== 'file' || !/\.json$/i.test(entry.name)) continue;
    const file: File = await entry.getFile();
    const stamp = `${file.lastModified}:${file.size}`;
    if (seen[entry.name] === stamp) continue;
    try {
      visits = mergeVisits(visits, parseTimeline(JSON.parse(await file.text())));
      filesRead += 1;
    } catch (e) {
      errors.push(`${entry.name}: ${(e as Error).message}`);
    }
    seen[entry.name] = stamp; // don't retry unchanged broken files on every visit
  }

  if (filesRead) storeVisits(visits);
  localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
  return { filesRead, newVisits: visits.length - before, total: visits.length, visits, errors };
};
