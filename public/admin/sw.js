/* Adventures admin service worker: receives files shared from Android's Share menu.
 * Scope is /admin/ only, so it never touches the rest of the site. */

const DB_NAME = 'adventures-share';
const STORE = 'inbox';

const openDb = () => new Promise((resolve, reject) => {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE, { autoIncrement: true });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const saveFiles = async (files) => {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    files.forEach((file) => tx.objectStore(STORE).add({ file, receivedAt: Date.now() }));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
};

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || !url.pathname.startsWith('/admin/share-target')) return;
  event.respondWith((async () => {
    try {
      const form = await event.request.formData();
      const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'size' in f);
      if (files.length) await saveFiles(files);
    } catch (e) {
      // fall through: the admin page will simply find nothing to import
    }
    return Response.redirect('/admin/?shared=1', 303);
  })());
});
