// Грамматика: в предложении пропуск, нужно выбрать верную форму.
import { currentLevel, isRated, studyOrder } from '../levels.js';
import { EMPTY_FAV, Section } from '../section.js';
import { button, choices, h, show } from '../ui.js';
import { shuffle } from '../util.js';

const MAX_OPTIONS = 6;
const COME_BACK_AFTER = 5;

export class GrammarPage extends Section {
  constructor(app) {
    super(app, { kind: 'grammar', title: 'Грамматика', unit: ['предложение', 'предложения', 'предложений'] });
    this.group = 'all';
    this.deck = 'all';
    this.items = [];
    this.pos = -1;
    this.cur = null;
    this.chosen = null;

    this.sentence = h('p', { class: 'sentence' });
    this.grid = h('div', { class: 'choices' });
    this.verdictEl = h('p', { class: 'verdict' });
    this.explainBtn = button('Объяснить', { onclick: () => this.toggleBox() });
    this.after = h('div', { class: 'after', role: 'status' }, this.verdictEl,
      h('div', { class: 'pair' }, this.explainBtn, button('Дальше', { class: 'primary', onclick: () => this.next() })));
    this.box = h('div', { class: 'box explain' });
    this.hintBtn = button('Подсказка', { class: 'hint', onclick: () => this.toggleBox() });
    this.body.append(this.sentence, this.grid, this.after, this.box);
    this.body.after(this.hintBtn);
  }

  sync() {
    super.sync();
    if (!this.active) show(this.hintBtn, false);
  }

  /** Подсказка до ответа и объяснение после — один и тот же текст. */
  toggleBox(on = this.box.hidden) {
    show(this.box, on);
    for (const [btn, text] of [[this.hintBtn, 'Подсказка'], [this.explainBtn, 'Объяснить']]) {
      btn.textContent = on ? 'Скрыть' : text;
      btn.setAttribute('aria-expanded', String(on));
    }
    if (on) this.box.scrollIntoView({ block: 'nearest' });
  }

  menu() {
    const { settings } = this.state;
    const groups = this.app.content[this.lang].groups;
    return [
      { title: 'Что повторять', items: choices(this.deck, [['Все предложения', 'all'], ['Только избранное', 'fav']], (v) => this.filter({ deck: v })) },
      { title: 'Озвучка', items: [{ text: 'Озвучивать предложение', checked: settings.grammar_voice, pick: () => this.store.set('grammar_voice', !settings.grammar_voice) }] },
      { title: 'Тема', items: choices(this.group, [['Все темы', 'all'], ...groups.map((g) => [g, g])], (v) => this.filter({ group: v })) },
    ];
  }

  filter(change) {
    Object.assign(this, change);
    if (!this.active) return;
    if (this.begin()) this.next();
    else this.stopWith(this.summary);
  }

  begin() {
    const byId = new Map();
    this.app.content[this.lang].grammar.forEach(([, group, sentence, correct, wrongs, , rule, here], i) => {
      const id = `${this.lang}-g${String(i + 1).padStart(3, '0')}`;
      if ((this.group === 'all' || this.group === group) && (this.deck === 'all' || this.isFav(id))) byId.set(id, { id, sentence, correct, wrongs, rule, here });
    });
    this.items = studyOrder(this.state, this.lang, 'grammar', [...byId.keys()], this.store.today()).map((id) => byId.get(id));
    this.pos = -1;
    if (!this.items.length) this.summary = this.deck === 'fav' ? EMPTY_FAV : 'Для этой темы пока нет заданий.';
    return this.items.length > 0;
  }

  started() {
    this.next();
  }

  next() {
    this.pos = (this.pos + 1) % this.items.length;
    this.cur = this.items[this.pos];
    this.options = shuffle([this.cur.correct, ...shuffle(this.cur.wrongs).slice(0, MAX_OPTIONS - 1)]);
    this.chosen = null;
    this.spoken = this.cur.sentence.replace('___', this.cur.correct);
    this.voice = this.app.speech.pick(this.lang, true);
    if (this.state.settings.grammar_voice) this.app.speech.prepare([this.spoken], this.lang, this.voice);
    this.setStar(this.isFav(this.cur.id));
    this.box.replaceChildren(
      h('p', {}, h('b', {}, 'Правило. '), this.cur.rule),
      h('p', {}, h('b', {}, 'Здесь. '), this.cur.here));
    this.toggleBox(false);
    this.render();
  }

  render() {
    const { cur, chosen } = this;
    const done = chosen !== null;
    const [before, ...rest] = cur.sentence.split('___');
    this.sentence.lang = this.lang;
    this.sentence.replaceChildren(before, h('b', { class: done ? 'ok' : 'gap' }, done ? cur.correct : '_____'), rest.join('___'));
    this.grid.replaceChildren(...this.options.map((o, i) => button(o, {
      lang: this.lang, disabled: done, onclick: () => this.choose(i),
      class: `choice${done && o === cur.correct ? ' right' : done && o === chosen ? ' wrong' : ''}`,
    })));
    show(this.after, done);
    show(this.hintBtn, !done);
    if (!done) return;
    const ok = chosen === cur.correct;
    this.verdictEl.textContent = ok ? 'Верно' : 'Неверно';
    this.verdictEl.className = `verdict ${ok ? 'ok' : 'bad'}`;
  }

  choose(i) {
    if (!this.active || this.chosen !== null || i >= this.options.length) return;
    this.chosen = this.options[i];
    const ok = this.chosen === this.cur.correct;
    this.store.emit({
      k: 'ans', l: this.lang, s: 'grammar', r: this.cur.id, a: ok ? 1 : 0,
      ...(isRated(this.state, this.lang) && { g: ok ? 1 : 0, st: currentLevel(this.state, this.lang) }),
    });
    this.count(ok ? 1 : 0);
    if (!ok && this.items.length > 1) this.items.splice(Math.min(this.items.length, this.pos + 1 + COME_BACK_AFTER), 0, this.cur);
    this.render();
    this.updateBadge();
    if (this.state.settings.grammar_voice) this.app.speech.speak(this.spoken, this.lang, { voice: this.voice });
  }

  key(e) {
    if (!this.active) return;
    if (/^[1-6]$/.test(e.key)) this.choose(Number(e.key) - 1);
    else if (this.chosen !== null && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      this.next();
    }
  }

  toggleStar() {
    if (this.cur) this.toggleFav(this.cur.id);
  }

  langChanged() {
    this.group = 'all';
    this.deck = 'all';
    super.langChanged();
  }
}
