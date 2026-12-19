/* Test fixture: leaves data behind that the attacker must not be able to see. Plain worker code. */
const keep = async () => {
  await new Promise((resolve, reject) => {
    const open = indexedDB.open('victim-db', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('s').put('secret', 'k');
    open.onsuccess = () => resolve(open.result.close());
    open.onerror = () => reject(open.error);
  });
  try {
    const cache = await caches.open('victim-cache');
    await cache.put('/secret', new Response('secret'));
  } catch {
    /* no Cache API for this scheme: nothing to see either */
  }
};

keep()
  .then(() => 'kept')
  .catch((e) => `failed: ${e?.name}`)
  .then((state) => {
    const message = `RESULT ${JSON.stringify({ victim: state })}`;
    self.postMessage({ v: 1, id: 1, method: 'log.info', params: { message } });
  });
