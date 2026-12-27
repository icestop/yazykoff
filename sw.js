// Работа без интернета: все файлы приложения сохраняются на устройстве. Список ниже обновляет web-tools/stamp.mjs.
const VERSION = 'd12cc6802f53';
const FILES = [
  'css/app.css',
  'data/en.json',
  'data/fr.json',
  'data/morph.txt',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  './',
  'js/answer.js',
  'js/app.js',
  'js/idb.js',
  'js/levels.js',
  'js/morph.js',
  'js/pages/cards.js',
  'js/pages/dictation.js',
  'js/pages/grammar.js',
  'js/pages/home.js',
  'js/pages/level.js',
  'js/pages/settings.js',
  'js/plan.js',
  'js/recordings.js',
  'js/section.js',
  'js/speech.js',
  'js/srs.js',
  'js/store.js',
  'js/sync.js',
  'js/textdiff.js',
  'js/ui.js',
  'js/util.js',
  'manifest.webmanifest',
  'voice/index.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(`yazykoff-${VERSION}`)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('yazykoff-') && k !== `yazykoff-${VERSION}`).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // обмен с GitHub идёт мимо кэша
  e.respondWith(caches.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }).then((hit) => hit ?? fetch(e.request)));
});
