// Прогресс хранится как журнал событий: «ответил на карточку», «добавил в избранное», «занимался 40 секунд».
// Состояние (расписание, рейтинг, шкалы) каждый раз собирается из журнала. Поэтому журналы ноутбука и телефона
// можно просто сложить: ничего не затирается, даже если на обоих занимались без интернета.
import { reviewScore } from './srs.js';
import { dayOf, isDay } from './util.js';

export const LANGS = ['en', 'fr'];
export const LANG_NAMES = { en: 'Английский', fr: 'Французский' };

export const DEFAULT_SETTINGS = {
  new_per_day: 10,
  goal_min_fr: 35,
  goal_min_en: 15,
  goal_score_fr: 59,
  goal_score_en: 129,
  deadline: '2026-12-31',
  card_direction: 'front_to_back',
  cards_autoplay: false,
  dictation_autoplay: true,
  grammar_voice: false,
  random_voice: true,
  level_fr: 'A1',
  level_en: 'B1',
};
const RESULTS_KEPT = 50;

export const cardRef = (lang, front) => `${lang}:${front}`;

function newCard(lang, front, back, ex, exru, alt, level, source) {
  return {
    ref: cardRef(lang, front), lang, front, back, ex, exru, alt, level, source,
    fav: false, ease: 2.5, interval: 0, reps: 0, lapses: 0, due: null, introduced: null,
  };
}

const str = (x, max = 2000) => typeof x === 'string' && x.length <= max;

/** Проверка события перед тем, как ему поверить: журнал с другого устройства приходит из сети. */
export function validEvent(e) {
  if (!e || typeof e !== 'object' || !str(e.i, 80) || !Number.isFinite(e.t) || !str(e.d, 10) || !isDay(e.d)) return false;
  if (e.k === 'set') return Object.hasOwn(DEFAULT_SETTINGS, e.key) && typeof e.v === typeof DEFAULT_SETTINGS[e.key];
  if (!LANGS.includes(e.l)) return false;
  switch (e.k) {
    case 'ans': return str(e.s, 40) && str(e.r) && (e.a === undefined || (e.a >= 0 && e.a <= 1)) && (e.g === undefined || str(e.st, 4));
    case 'fav': return str(e.s, 40) && str(e.r);
    case 'time': return str(e.s, 40) && Number.isFinite(e.n) && e.n > 0 && e.n < 86400;
    case 'card': return str(e.front) && str(e.back) && [e.ex, e.exru, e.alt].every((x) => str(x));
    case 'duo': return Number.isFinite(e.score) && Number.isFinite(e.min);
    case 'up': return str(e.to, 4);
    default: return false;
  }
}

export function buildState(content, base) {
  const state = {
    cards: new Map(), mastery: new Map(), rating: {}, results: {}, time: {}, scores: { en: {}, fr: {} },
    favs: new Set(), settings: { ...DEFAULT_SETTINGS },
  };
  for (const lang of LANGS) {
    for (const [front, back, ex, exru, , alt] of content[lang].cards) {
      state.cards.set(cardRef(lang, front), newCard(lang, front, back, ex, exru, alt, content[lang].level, 'seed'));
    }
  }
  if (!base) return state;
  for (const c of base.cards) {
    const ref = cardRef(c.lang, c.front);
    if (c.own) state.cards.set(ref, newCard(c.lang, c.front, c.own.back, c.own.ex, c.own.exru, c.own.alt, '', 'user'));
    const card = state.cards.get(ref);
    if (!card) continue;
    for (const key of ['fav', 'ease', 'interval', 'reps', 'lapses', 'due', 'introduced']) card[key] = c[key];
  }
  for (const [key, good, last] of base.mastery) state.mastery.set(key, { good, last });
  Object.assign(state.rating, base.rating);
  for (const [key, list] of Object.entries(base.results)) state.results[key] = [...list];
  state.time = structuredClone(base.time);
  for (const lang of LANGS) Object.assign(state.scores[lang], base.scores[lang]);
  for (const f of base.favs) state.favs.add(f);
  for (const [key, v] of Object.entries(base.settings)) if (Object.hasOwn(DEFAULT_SETTINGS, key)) state.settings[key] = v;
  return state;
}

function applyAnswer(state, e) {
  if (e.a !== undefined) {
    const list = (state.results[`${e.l}|${e.s}`] ??= []);
    list.push(e.a);
    if (list.length > RESULTS_KEPT) list.shift();
  }
  const card = e.s === 'cards' ? state.cards.get(e.r) : null;
  if (card && e.a !== undefined) {
    Object.assign(card, reviewScore(card, e.a, e.d));
    card.introduced ??= e.d;
  }
  if (e.g === undefined) return;
  const rkey = `${e.l}|${e.st}|${e.s}`;
  state.rating[rkey] = (state.rating[rkey] ?? 0) + (e.g ? 1 : -2);
  const mkey = `${rkey}|${e.r}`;
  const m = state.mastery.get(mkey) ?? { good: 0, last: null };
  if (!e.g) m.good = 0;
  else if (m.last !== e.d) {
    m.good++;
    m.last = e.d;
  }
  state.mastery.set(mkey, m);
}

export function applyEvent(state, e) {
  switch (e.k) {
    case 'ans':
      applyAnswer(state, e);
      break;
    case 'fav':
      if (e.s === 'cards') {
        const card = state.cards.get(e.r);
        if (card) card.fav = Boolean(e.v);
      } else state.favs[e.v ? 'add' : 'delete'](`${e.l}|${e.s}|${e.r}`);
      break;
    case 'time': {
      const kinds = ((state.time[e.d] ??= {})[e.l] ??= {});
      kinds[e.s] = (kinds[e.s] ?? 0) + e.n;
      break;
    }
    case 'set':
      state.settings[e.key] = e.v;
      break;
    case 'card': {
      const ref = cardRef(e.l, e.front);
      if (!state.cards.has(ref)) state.cards.set(ref, newCard(e.l, e.front, e.back, e.ex, e.exru, e.alt, '', 'user'));
      break;
    }
    case 'duo':
      state.scores[e.l][e.d] = e.score;
      ((state.time[e.d] ??= {})[e.l] ??= {}).duolingo = e.min * 60;
      break;
    case 'up':
      state.settings[`level_${e.l}`] = e.to;
      break;
  }
}

const byTime = (a, b) => a.t - b.t || (a.i < b.i ? -1 : a.i > b.i ? 1 : 0);

/** db — хранилище на устройстве (в браузере IndexedDB, в тестах память). */
export class Store {
  constructor(db, content, now = () => Date.now()) {
    this.db = db;
    this.content = content;
    this.now = now;
    this.events = new Map();
    this.base = null;
    this.local = {};
    this.listeners = new Set();
    this.onError = () => {};
  }

  async load() {
    this.device = await this.db.get('device');
    if (!this.device) {
      this.device = Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) => x.toString(16).padStart(2, '0')).join('');
      await this.db.set('device', this.device);
    }
    this.local = (await this.db.get('local')) ?? {};
    this.base = (await this.db.get('base')) ?? null;
    for (const e of await this.db.events()) this.events.set(e.i, e);
    this.rebuild();
  }

  rebuild() {
    this.state = buildState(this.content, this.base);
    this.lastT = 0;
    for (const e of [...this.events.values()].sort(byTime)) {
      applyEvent(this.state, e);
      this.lastT = Math.max(this.lastT, e.t);
    }
    for (const f of this.listeners) f();
  }

  today() {
    return dayOf(this.now());
  }

  /** Записывает событие: сразу в состояние, следом на диск. */
  emit(event) {
    const t = this.now();
    const e = { i: `${this.device}-${t.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, t, d: dayOf(t), ...event };
    this.events.set(e.i, e);
    if (t >= this.lastT) {
      applyEvent(this.state, e);
      this.lastT = t;
    } else this.rebuild(); // часы другого устройства спешат: пересобираем, чтобы порядок везде был одинаковым
    this.saving = Promise.all([this.saving, this.db.putEvents([e])]).catch((err) => this.onError(err));
    return e;
  }

  set(key, v) {
    if (this.state.settings[key] !== v) this.emit({ k: 'set', key, v });
  }

  async setLocal(key, v) {
    this.local[key] = v;
    await this.db.set('local', this.local);
  }

  /** Добавляет события с другого устройства. Возвращает, сколько было новых. */
  async merge(events) {
    const fresh = events.filter((e) => validEvent(e) && !this.events.has(e.i));
    if (!fresh.length) return 0;
    await this.db.putEvents(fresh);
    for (const e of fresh) this.events.set(e.i, e);
    this.rebuild();
    return fresh.length;
  }

  async setBase(base) {
    if (!validBase(base)) throw new Error('Это не файл прогресса «Языкофф».');
    this.base = base;
    await this.db.set('base', base);
    this.rebuild();
  }

  backup() {
    return { format: 'yazykoff-backup', version: 1, base: this.base, events: [...this.events.values()].sort(byTime) };
  }

  async restore(file) {
    if (file?.format === 'yazykoff-base') {
      await this.setBase(file);
      return;
    }
    if (file?.format !== 'yazykoff-backup' || !Array.isArray(file.events)) throw new Error('Это не файл прогресса «Языкофф».');
    if (file.base && (!this.base || file.base.exported > this.base.exported)) await this.setBase(file.base);
    await this.merge(file.events);
  }
}

export function validBase(b) {
  return Boolean(b && b.format === 'yazykoff-base' && str(b.exported, 40) && Array.isArray(b.cards) && Array.isArray(b.mastery)
    && Array.isArray(b.favs) && [b.rating, b.results, b.time, b.scores, b.settings].every((x) => x && typeof x === 'object')
    && b.cards.every((c) => LANGS.includes(c.lang) && str(c.front)));
}
