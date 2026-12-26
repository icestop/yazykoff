// Каркас занятия: заголовок, шестерёнка слева, звезда справа, «Начать» и красная «Закончить занятие».
import { accuracyKind, button, h, icon, menu, show } from './ui.js';
import { percent, plural } from './util.js';

export class Section {
  constructor(app, { kind, title, unit }) {
    Object.assign(this, { app, kind, title, unit });
    this.active = false;
    this.summary = '';
    this.done = 0;
    this.scores = [];

    this.badge = h('span', { class: 'badge', title: 'Средняя точность последних ответов' });
    this.gear = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Настройки занятия', onclick: () => menu(title, this.menu()) }, icon('gear'));
    this.star = h('button', { type: 'button', class: 'icon-btn star', 'aria-label': 'В избранное', 'aria-pressed': 'false', onclick: () => this.toggleStar() }, icon('star'));
    this.lblSummary = h('p', { class: 'muted' });
    this.idle = h('div', { class: 'idle' }, this.lblSummary, button('Начать', { class: 'start', onclick: () => this.start() }));
    this.body = h('div', { class: 'body' });
    this.stopBtn = button('Закончить занятие', { class: 'danger stop', onclick: () => this.stop() });
    this.el = h('section', { class: `page lesson ${kind}`, hidden: true },
      h('header', { class: 'head' }, h('h1', {}, title), this.badge),
      h('div', { class: 'card stage' }, h('div', { class: 'corner' }, this.gear, this.star), this.idle, this.body),
      this.stopBtn);
  }

  get store() { return this.app.store; }
  get state() { return this.app.store.state; }
  get lang() { return this.app.lang; }

  // наследники переопределяют
  begin() { return true; }
  started() {}
  end() {}
  pause() {}
  menu() { return []; }
  toggleStar() {}
  key() {}

  sync() {
    show(this.idle, !this.active);
    show(this.body, this.active);
    show(this.stopBtn, this.active);
    this.star.classList.toggle('off', !this.active);
    this.star.disabled = !this.active;
    this.lblSummary.textContent = this.summary;
    show(this.lblSummary, Boolean(this.summary));
    this.updateBadge();
    this.app.lessonChanged();
  }

  start() {
    this.done = 0;
    this.scores = [];
    this.summary = '';
    if (!this.begin()) {
      this.sync();
      return;
    }
    this.active = true;
    this.sync();
    this.started();
  }

  stop() {
    if (!this.active) return;
    this.end();
    this.app.speech.stop();
    const n = this.done;
    this.summary = n
      ? `Занятие завершено: ${n} ${plural(n, ...this.unit)}, средняя точность ${percent(this.scores.reduce((a, b) => a + b, 0) / this.scores.length)}`
      : '';
    this.active = false;
    this.sync();
    this.app.lessonEnded();
  }

  /** Остановить занятие и объяснить почему (например, в избранном пусто). */
  stopWith(text) {
    if (this.active) this.stop();
    this.summary = text;
    this.sync();
  }

  count(score) {
    this.done++;
    this.scores.push(score);
  }

  updateBadge() {
    const list = (this.state.results[`${this.lang}|${this.kind}`] ?? []).slice(-20);
    show(this.badge, list.length > 0);
    if (!list.length) return;
    const avg = list.reduce((a, b) => a + b, 0) / list.length;
    this.badge.textContent = percent(avg);
    this.badge.className = `badge ${accuracyKind(avg)}`;
  }

  setStar(on) {
    this.star.setAttribute('aria-pressed', String(on));
    this.star.setAttribute('aria-label', on ? 'Убрать из избранного' : 'В избранное');
  }

  /** Избранное в диктанте и грамматике. */
  toggleFav(ref) {
    const on = !this.state.favs.has(`${this.lang}|${this.kind}|${ref}`);
    this.store.emit({ k: 'fav', l: this.lang, s: this.kind, r: ref, v: on ? 1 : 0 });
    this.setStar(on);
    this.app.toast(on ? 'Добавлено в избранное.' : 'Убрано из избранного.', 2000);
  }

  isFav(ref) {
    return this.state.favs.has(`${this.lang}|${this.kind}|${ref}`);
  }

  langChanged() {
    if (this.active) this.stop();
    this.summary = '';
    this.sync();
  }

  refresh() {
    this.sync();
  }
}

export const EMPTY_FAV = 'В избранном пока ничего нет. Нажми звезду во время занятия.';
