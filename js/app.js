// Запуск: задания, прогресс, экраны, учёт времени, обмен.
import { openDb } from './idb.js';
import { loadMorph } from './morph.js';
import { CardsPage } from './pages/cards.js';
import { DictationPage } from './pages/dictation.js';
import { GrammarPage } from './pages/grammar.js';
import { HomePage } from './pages/home.js';
import { LevelPage } from './pages/level.js';
import { SettingsPage } from './pages/settings.js';
import { Section } from './section.js';
import { Recordings } from './recordings.js';
import { Speech } from './speech.js';
import { Store } from './store.js';
import { Sync } from './sync.js';
import { button, h, icon, toast } from './ui.js';

const NAV = [
  ['home', 'Главное', HomePage], ['cards', 'Карточки', CardsPage], ['dictation', 'Диктант', DictationPage],
  ['grammar', 'Грамматика', GrammarPage], ['level', 'Прогресс', LevelPage], ['settings', 'Настройки', SettingsPage],
];
const LANG_TABS = [['en', 'English'], ['fr', 'Français']];
const IDLE_MS = 90_000; // без действий дольше — время занятия не идёт
const FLUSH_S = 120;
const SYNC_EVERY_MS = 180_000;

class App {
  constructor(store, content, voices) {
    this.store = store;
    this.content = content;
    this.lang = store.local.lang ?? 'en';
    this.toast = toast;
    this.speech = new Speech(store, new Recordings(voices));
    this.sync = new Sync(store);
    this.seconds = 0;
    this.lastAction = Date.now();
    this.lastSync = 0;
    this.pages = Object.fromEntries(NAV.map(([key, , Page]) => [key, new Page(this)]));

    const langs = () => h('div', { class: 'langs', role: 'group', 'aria-label': 'Язык занятий' },
      LANG_TABS.map(([l, text]) => button(text, { 'data-lang': l, onclick: () => this.setLang(l) })));
    const nav = (keys) => keys.map((key) => {
      const [, title] = NAV.find(([k]) => k === key);
      return h('button', { type: 'button', 'data-go': key, onclick: () => this.go(key) }, icon(key), h('span', {}, title));
    });
    this.root = h('div', { class: 'app' },
      h('nav', { class: 'side', 'aria-label': 'Разделы' }, h('p', { class: 'brand' }, 'Языкофф'), nav(['home', 'level']), langs(),
        h('div', { class: 'group' }, nav(['cards', 'dictation', 'grammar'])), h('div', { class: 'spacer' }), nav(['settings'])),
      h('header', { class: 'top' }, h('p', { class: 'brand' }, 'Языкофф'), langs(),
        h('button', { type: 'button', class: 'icon-btn', 'data-go': 'settings', 'aria-label': 'Настройки', onclick: () => this.go('settings') }, icon('settings'))),
      h('main', {}, Object.values(this.pages).map((p) => p.el)),
      h('nav', { class: 'tabs', 'aria-label': 'Разделы' }, nav(['home', 'cards', 'dictation', 'grammar', 'level'])));
    document.getElementById('app').replaceChildren(this.root);

    store.onError = () => toast('Не удалось сохранить ответ на устройстве. Проверь свободное место.', 8000);
    store.listeners.add(() => this.refresh());
    this.sync.onStatus = () => {
      if (['home', 'settings'].includes(this.current)) this.pages[this.current].refresh();
    };
    this.listen();
    this.setLang(this.lang);
    this.go('home');
    this.runSync();
  }

  get page() { return this.pages[this.current]; }
  get lesson() { return this.page instanceof Section && this.page.active ? this.page : null; }

  isPhone() { return matchMedia('(max-width: 899px)').matches; }

  /** iPhone, открыто в Safari, а не с иконки. */
  needsInstall() { return /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone; }

  go(key, lang) {
    if (lang && lang !== this.lang) this.setLang(lang);
    if (key !== this.current) {
      this.flushTime();
      if (this.lesson) this.lesson.pause();
      this.speech.stop();
      if (this.current) this.page.el.hidden = true;
      this.current = key;
      this.page.el.hidden = false;
    }
    for (const b of this.root.querySelectorAll('[data-go]')) b.toggleAttribute('aria-current', b.dataset.go === key);
    this.page.refresh();
    this.lessonChanged();
  }

  setLang(lang) {
    this.flushTime();
    this.lang = lang;
    this.store.setLocal('lang', lang);
    for (const b of this.root.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    for (const p of Object.values(this.pages)) if (p instanceof Section) p.langChanged();
    if (this.current) this.page.refresh();
  }

  refresh() {
    if (this.lesson) this.lesson.updateBadge();
    else this.page?.refresh();
  }

  lessonChanged() {
    this.root?.classList.toggle('in-lesson', Boolean(this.current && this.lesson));
  }

  lessonEnded() {
    this.flushTime();
    this.runSync();
  }

  // ---- время занятий ----
  tick() {
    if (!this.lesson || document.hidden || Date.now() - this.lastAction > IDLE_MS) return;
    this.seconds++;
    if (this.seconds >= FLUSH_S) this.flushTime();
  }

  flushTime() {
    if (this.seconds > 0 && this.page instanceof Section) this.store.emit({ k: 'time', l: this.lang, s: this.page.kind, n: this.seconds });
    this.seconds = 0;
  }

  // ---- обмен ----
  async runSync() {
    this.lastSync = Date.now();
    return this.sync.sync();
  }

  listen() {
    setInterval(() => {
      this.tick();
      if (this.lesson && !document.hidden && Date.now() - this.lastSync > SYNC_EVERY_MS) this.runSync();
    }, 1000);
    for (const ev of ['pointerdown', 'keydown', 'input']) document.addEventListener(ev, () => { this.lastAction = Date.now(); }, true);
    document.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.target.closest?.('input, textarea, select') || (e.target.closest?.('button') && e.key !== 'Enter' && !/^[1-6]$/.test(e.key))) return;
      if (e.target.closest?.('button') && e.key === 'Enter') return; // кнопка нажмётся сама
      if (this.lesson) this.lesson.key(e);
      else if (this.page instanceof Section && e.key === 'Enter') this.page.start();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.lesson) this.lesson.pause(); // показанный ответ не потеряется, если приложение закроют
        this.speech.stop();
        this.flushTime();
        this.runSync();
      } else {
        this.refresh();
        if (Date.now() - this.lastSync > 30_000) this.runSync();
      }
    });
    addEventListener('online', () => this.runSync());

    // Клавиатура iPhone не меняет высоту страницы, поэтому высоту берём у видимой части экрана.
    const vv = window.visualViewport;
    if (vv) {
      const fit = () => {
        if (vv.scale > 1.01) return;
        document.documentElement.style.setProperty('--vh', `${vv.height}px`);
        const typing = document.activeElement?.matches('input, textarea') ?? false;
        this.root.classList.toggle('typing', typing && this.isPhone() && vv.height < 560);
        if (this.isPhone()) scrollTo(0, 0);
      };
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
      document.addEventListener('focusin', fit);
      document.addEventListener('focusout', () => setTimeout(fit, 50));
      fit();
    }
  }
}

async function boot() {
  const load = async (path, kind) => {
    const res = await fetch(path);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return res[kind]();
  };
  const [en, fr, morph, voices, db] = await Promise.all([load('data/en.json', 'json'), load('data/fr.json', 'json'), load('data/morph.txt', 'text'), load('voice/index.json', 'json').catch(() => null), openDb()]);
  loadMorph(morph);
  const store = new Store(db, { en, fr });
  await store.load();
  new App(store, { en, fr }, voices);
  navigator.storage?.persist?.().catch(() => {});
  const local = location.hostname === 'localhost'; // при разработке кэш мешает, включается адресом ?sw
  if ('serviceWorker' in navigator && (local ? location.search === '?sw' : location.protocol === 'https:')) {
    const had = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => had && toast('Есть новая версия: откроется при следующем запуске.', 6000));
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

boot().catch((e) => {
  console.error(e);
  document.getElementById('app').replaceChildren(h('div', { class: 'boot' }, h('p', {}, 'Не удалось открыть приложение.'), h('p', { class: 'muted' }, String(e.message ?? e)),
    button('Попробовать ещё раз', { class: 'primary', onclick: () => location.reload() })));
});
