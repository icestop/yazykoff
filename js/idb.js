// Хранилище на устройстве: IndexedDB. Журнал событий и отдельные значения (настройки устройства, ключ GitHub).
const wrap = (req) => new Promise((ok, fail) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
const finished = (tx) => new Promise((ok, fail) => {
  tx.oncomplete = () => ok();
  tx.onerror = tx.onabort = () => fail(tx.error);
});

export async function openDb(name = 'yazykoff') {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('events', { keyPath: 'i' });
    req.result.createObjectStore('kv');
  };
  const db = await wrap(req);
  db.onversionchange = () => db.close();
  return {
    get: (key) => wrap(db.transaction('kv').objectStore('kv').get(key)),
    set(key, value) {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      return finished(tx);
    },
    events: () => wrap(db.transaction('events').objectStore('events').getAll()),
    putEvents(list) {
      const tx = db.transaction('events', 'readwrite');
      for (const e of list) tx.objectStore('events').put(e);
      return finished(tx);
    },
  };
}
