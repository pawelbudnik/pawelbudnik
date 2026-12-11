/** Files shared to the Adventures app (stored by public/admin/sw.js until the admin page processes them). */

const DB_NAME = 'adventures-share';
const STORE = 'inbox';

export interface InboxItem {
  key: IDBValidKey;
  file: File;
}

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export const readInbox = async (): Promise<InboxItem[]> => {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const items: InboxItem[] = [];
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) { resolve(items); return; }
      const file = (cursor.value as { file: File }).file;
      if (file) items.push({ key: cursor.key, file });
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
};

export const removeFromInbox = async (keys: IDBValidKey[]): Promise<void> => {
  if (!keys.length) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    keys.forEach((k) => tx.objectStore(STORE).delete(k));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
};

export const isTimelineFile = (f: File): boolean =>
  /\.json$/i.test(f.name) || f.type === 'application/json';
