// Живые голоса: готовые записи слов и фраз. Лежат пачками примерно по сотне фраз и скачиваются по мере занятий,
// а в Настройках можно скачать все сразу. Пачки собирает web-tools/voice/pack.mjs.
const CACHE = 'voices-v1'; // отдельно от файлов приложения: при обновлении приложения записи не скачиваются заново
const KEPT = 12; // пачек в памяти

/** Короткое имя фразы (cyrb53). Считается мгновенно: iPhone разрешает звук только прямо в момент касания. */
export function phraseKey(text) {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export class Recordings {
  /** index: { per, en: { keys: [...], voices: [{ id, name, packs: [[файл, байт]], sizes: [...] }] }, fr: … } */
  constructor(index, base = 'voice/') {
    this.base = base;
    this.packs = new Map(); // файл → Blob, если уже в памяти, иначе Promise
    this.clips = {};
    this.lists = {};
    for (const lang of ['en', 'fr']) {
      const { keys = [], voices = [] } = index?.[lang] ?? {};
      this.lists[lang] = voices.map(({ id, name }) => ({ id, name, lang, recorded: true }));
      for (const v of voices) {
        const map = new Map();
        let at = 0;
        keys.forEach((key, i) => {
          if (i % index.per === 0) at = 0;
          if (v.sizes[i]) map.set(key, [v.packs[Math.floor(i / index.per)][0], at, v.sizes[i]]);
          at += v.sizes[i];
        });
        this.clips[v.id] = map;
      }
    }
    this.files = ['en', 'fr'].flatMap((l) => (index?.[l]?.voices ?? []).flatMap((v) => v.packs));
    this.bytes = this.files.reduce((s, [, n]) => s + n, 0);
  }

  voices(lang) { return this.lists[lang]; }

  has(voice, text) { return this.clips[voice.id]?.has(phraseKey(text)) ?? false; }

  /** Запись фразы: сразу Blob, если пачка уже в памяти, иначе Promise. Нет такой записи — null. */
  clip(voice, text) {
    const place = this.clips[voice.id]?.get(phraseKey(text));
    if (!place) return null;
    const [file, at, size] = place;
    const cut = (pack) => pack.slice(at, at + size, 'audio/mpeg');
    const pack = this.#pack(file);
    return pack instanceof Blob ? cut(pack) : pack.then(cut);
  }

  #pack(file) {
    const known = this.packs.get(file);
    this.packs.delete(file); // свежая пачка уходит в конец очереди на забывание
    const pack = known ?? this.#load(file).then((blob) => {
      this.packs.set(file, blob);
      return blob;
    }, (e) => {
      this.packs.delete(file); // не вышло — в следующий раз попробуем снова
      throw e;
    });
    this.packs.set(file, pack);
    for (const old of this.packs.keys()) {
      if (this.packs.size <= KEPT) break;
      this.packs.delete(old);
    }
    return pack;
  }

  async #load(file) {
    const url = this.base + file;
    const cache = await globalThis.caches?.open(CACHE).catch(() => null);
    const saved = await cache?.match(url);
    if (saved) return saved.blob();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${file}: ${res.status}`);
    await cache?.put(url, res.clone()).catch(() => {}); // нет места — голос всё равно прозвучит
    return res.blob();
  }

  /** Каких пачек ещё нет на устройстве. Заодно убирает записи, которых в приложении больше нет. */
  async missing() {
    const cache = await globalThis.caches?.open(CACHE).catch(() => null);
    if (!cache) return this.files;
    const have = new Set();
    for (const req of await cache.keys()) {
      const file = req.url.split('/').at(-1);
      if (this.files.some(([f]) => f === file)) have.add(file);
      else await cache.delete(req);
    }
    return this.files.filter(([f]) => !have.has(f));
  }

  /** Скачивает всё, чего нет. onStep(скачано, всего) — в байтах. */
  async download(onStep = () => {}) {
    const todo = await this.missing();
    const cache = await caches.open(CACHE);
    const total = todo.reduce((s, [, n]) => s + n, 0);
    let done = 0;
    const queue = [...todo];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        const res = await fetch(this.base + next[0]);
        if (!res.ok) throw new Error(`${next[0]}: ${res.status}`);
        await cache.put(this.base + next[0], res);
        done += next[1];
        onStep(done, total);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
}
