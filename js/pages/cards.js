// Карточки: бесконечный поток, ответ печатается, процент совпадения решает, когда карточка вернётся.
import { evaluate, skipped } from '../answer.js';
import { contentLevel, currentLevel, isCorrect, isRated } from '../levels.js';
import { cardCounts } from '../plan.js';
import { EMPTY_FAV, Section } from '../section.js';
import { reshowGap } from '../srs.js';
import { cardRef, LANG_NAMES } from '../store.js';
import { button, choices, field, h, sheet, show } from '../ui.js';

const IN_LANG = { fr: 'по-французски', en: 'по-английски' };

export class CardsPage extends Section {
  constructor(app) {
    super(app, { kind: 'cards', title: 'Карточки', unit: ['карточка', 'карточки', 'карточек'] });
    this.deck = 'all';
    this.reset();

    this.prompt = h('p', { class: 'prompt' });
    this.speakBtn = button('Слушать слово', { class: 'pill', onclick: () => this.speak('front') }, 'sound');
    this.input = h('input', {
      type: 'text', class: 'answer', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
    });
    this.msg = h('p', { class: 'muted' });
    this.form = h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); this.check(); } },
      this.input, this.msg,
      h('div', { class: 'pair' }, button('Не знаю', { class: 'danger', onclick: () => this.skip() }), h('button', { type: 'submit', class: 'primary' }, 'Проверить')));

    this.verdictEl = h('p', { class: 'verdict' });
    this.answerEl = h('p', { class: 'translation' });
    this.exEl = h('p', { class: 'example' });
    this.exruEl = h('p', { class: 'muted' });
    this.speakEx = button('Слушать пример', { class: 'pill', onclick: () => this.speak('ex') }, 'sound');
    this.yours = h('p', { class: 'muted' });
    this.result = h('div', { class: 'result', role: 'status' }, this.verdictEl, this.answerEl, this.exEl, this.exruEl, this.speakEx,
      button('Дальше', { class: 'primary next', onclick: () => this.next() }), this.yours);
    this.body.append(this.prompt, this.speakBtn, this.form, this.result);
  }

  reset() {
    this.ref = null;
    this.phase = 'ask';
    this.verdict = null;
    this.typed = '';
    this.pending = false;
    this.wasNew = false;
    this.step = 0;
    this.sinceNew = 0;
    this.reshow = [];
    this.seen = new Set();
  }

  get card() { return this.ref && this.state.cards.get(this.ref); }
  get direction() { return this.state.settings.card_direction; }
  get reverse() { return this.direction === 'back_to_front'; }

  menu() {
    const { store } = this;
    return [
      { title: 'Что показывать', items: choices(this.direction, [['Слово → перевод', 'front_to_back'], ['Перевод → слово', 'back_to_front']], (v) => this.setDirection(v)) },
      { title: 'Озвучка', items: choices(this.state.settings.cards_autoplay, [['Озвучивать слово', true], ['Не озвучивать слово', false]], (v) => store.set('cards_autoplay', v)) },
      { title: 'Что повторять', items: choices(this.deck, [['Все карточки', 'all'], ['Только избранное', 'fav']], (v) => this.setDeck(v)) },
      { title: 'Свои карточки', items: [{ text: 'Создать карточку…', pick: () => this.createCard() }, { text: 'Импорт файла…', pick: () => this.importFile() }] },
    ];
  }

  setDirection(v) {
    if (v === this.direction) return;
    this.commit();
    this.store.set('card_direction', v);
    if (this.active) this.advance();
  }

  setDeck(v) {
    if (v === this.deck) return;
    this.commit();
    this.deck = v;
    this.reshow = [];
    this.seen.clear();
    if (this.active) this.advance();
  }

  // ---- выбор следующей карточки ----
  pick() {
    const day = this.store.today();
    const level = contentLevel(this.state, this.lang);
    const pool = [...this.state.cards.values()].filter((c) => c.lang === this.lang && (!c.level || c.level === level) && (this.deck === 'all' || c.fav));
    const order = (a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.ease - b.ease);
    const fresh = (c) => !this.seen.has(c.ref);
    const firstNew = () => pool.find((c) => c.introduced === null && fresh(c));
    for (let attempt = 0; attempt < 2; attempt++) {
      const k = this.reshow.findIndex(([step]) => step <= this.step);
      if (k >= 0) return this.reshow.splice(k, 1)[0][1];
      const quota = this.state.settings.new_per_day - cardCounts(this.state, this.lang, day, level).introducedToday;
      const mix = quota > 0 && this.sinceNew >= 3 ? firstNew() : null; // новые подмешиваются между повторами
      const due = () => pool.filter((c) => c.introduced !== null && c.due <= day && fresh(c)).sort(order)[0];
      const c = mix ?? due() ?? firstNew();
      if (c) return c.ref;
      if (this.reshow.length) return this.reshow.sort((a, b) => a[0] - b[0]).shift()[1];
      const ahead = pool.filter((x) => x.introduced !== null && x.due > day && fresh(x)).sort(order)[0];
      if (ahead) return ahead.ref;
      if (!this.seen.size) return null;
      this.seen.clear(); // прошли всё: новый круг, самые слабые первыми
    }
    return null;
  }

  begin() {
    this.reset();
    this.ref = this.pick();
    if (!this.ref) this.summary = this.deck === 'fav' ? EMPTY_FAV : 'Карточек для занятия не нашлось.';
    return Boolean(this.ref);
  }

  started() {
    this.ask(this.ref);
  }

  advance() {
    const ref = this.pick();
    if (ref) this.ask(ref);
    else this.stopWith(this.deck === 'fav' ? EMPTY_FAV : 'Карточек для занятия не нашлось.');
  }

  ask(ref) {
    this.ref = ref;
    this.phase = 'ask';
    this.verdict = null;
    this.typed = '';
    this.pending = false;
    this.wasNew = this.card.introduced === null;
    this.input.value = '';
    this.msg.textContent = '';
    this.render();
    this.input.focus({ preventScroll: true });
    this.app.speech.prepare([this.card.front, this.card.ex], this.lang);
    if (this.state.settings.cards_autoplay && !this.reverse) this.speak('front');
  }

  render() {
    const c = this.card;
    if (!c) return;
    const ask = this.phase === 'ask';
    this.prompt.textContent = ask && this.reverse ? c.back : c.front;
    this.prompt.classList.toggle('long', this.prompt.textContent.length > 18);
    this.prompt.lang = ask && this.reverse ? 'ru' : c.lang;
    show(this.speakBtn, ask && !this.reverse);
    show(this.form, ask);
    show(this.msg, Boolean(this.msg.textContent));
    show(this.result, !ask);
    this.input.placeholder = this.reverse ? `Слово ${IN_LANG[this.lang]}` : 'Перевод на русский';
    this.input.setAttribute('aria-label', this.input.placeholder);
    this.setStar(c.fav);
    if (ask) return;
    const v = this.verdict;
    this.verdictEl.textContent = `${v.label} · ${v.percent}%`;
    this.verdictEl.className = `verdict ${v.score >= 0.9 ? 'ok' : v.score >= 0.6 ? 'warn' : 'bad'}`;
    this.answerEl.textContent = c.back;
    this.exEl.textContent = c.ex;
    this.exEl.lang = c.lang;
    this.exruEl.textContent = c.exru;
    this.yours.textContent = `Твой ответ: ${this.typed}`;
    show(this.exEl, Boolean(c.ex));
    show(this.exruEl, Boolean(c.ex && c.exru));
    show(this.speakEx, Boolean(c.ex));
    show(this.yours, Boolean(this.typed));
  }

  // ---- ответ ----
  check() {
    if (!this.active || this.phase !== 'ask') return;
    const typed = this.input.value.normalize('NFC').trim();
    if (!typed) {
      this.msg.textContent = 'Введи ответ или нажми «Не знаю».';
      this.render();
      return;
    }
    this.typed = typed;
    this.reveal(evaluate(this.card, typed, this.direction));
  }

  skip() {
    if (!this.active || this.phase !== 'ask') return;
    this.typed = '';
    this.reveal(skipped());
  }

  reveal(verdict) {
    this.verdict = verdict;
    this.phase = 'result';
    this.pending = true;
    this.input.blur();
    this.render();
    if (this.reverse && this.state.settings.cards_autoplay) this.speak('front');
  }

  /** Записывает показанный результат в расписание, историю и рейтинг. */
  commit() {
    if (!this.pending) return;
    this.pending = false;
    const c = this.card;
    const { score } = this.verdict;
    const level = currentLevel(this.state, c.lang);
    const rated = c.level === level && isRated(this.state, c.lang); // свои карточки в рейтинг не идут
    this.store.emit({ k: 'ans', l: c.lang, s: 'cards', r: c.ref, a: score, ...(rated && { g: isCorrect('cards', score) ? 1 : 0, st: level }) });
    this.count(score);
    this.seen.add(c.ref);
    this.step++;
    this.sinceNew = this.wasNew ? 0 : this.sinceNew + 1;
    const gap = reshowGap(score);
    if (gap !== null) this.reshow.push([this.step + gap, c.ref]);
    this.updateBadge();
  }

  next() {
    if (!this.active || this.phase !== 'result') return;
    this.commit();
    this.advance();
  }

  end() {
    this.commit();
  }

  pause() {
    this.commit();
  }

  key(e) {
    if (this.active && this.phase === 'result' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      this.next();
    }
  }

  toggleStar() {
    const c = this.card;
    if (!c) return;
    const on = !c.fav;
    this.store.emit({ k: 'fav', l: c.lang, s: 'cards', r: c.ref, v: on ? 1 : 0 });
    this.setStar(on);
    this.app.toast(on ? 'Добавлено в избранное.' : 'Убрано из избранного.', 2000);
  }

  speak(what) {
    const text = this.card?.[what];
    if (text) this.app.speech.speak(text, this.lang);
  }

  // ---- свои карточки ----
  add(front, back, ex = '', exru = '', alt = '') {
    if (this.state.cards.has(cardRef(this.lang, front))) return false;
    this.store.emit({ k: 'card', l: this.lang, front, back, ex, exru, alt });
    return true;
  }

  createCard() {
    const input = (placeholder) => h('input', { type: 'text', placeholder, autocomplete: 'off', autocapitalize: 'off' });
    const f = {
      front: input(this.lang === 'en' ? 'например: take over' : 'например: la gare'),
      back: input('например: взять на себя, принять руководство'),
      ex: input('предложение с этим словом'),
      exru: input('то же предложение по-русски'),
      alt: input('перенять; брать на себя'),
    };
    const error = h('p', { class: 'bad', role: 'alert' });
    sheet(`Новая карточка · ${LANG_NAMES[this.lang]}`, (close) => h('form', {
      class: 'form',
      onsubmit: (e) => {
        e.preventDefault();
        const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.normalize('NFC').trim()]));
        if (!v.front || !v.back) error.textContent = 'Нужны и слово, и перевод.';
        else if (!this.add(v.front, v.back, v.ex, v.exru, v.alt)) error.textContent = 'Такая карточка уже есть.';
        else {
          if (this.active) this.reshow.unshift([this.step, cardRef(this.lang, v.front)]);
          this.app.toast('Карточка создана.');
          close();
        }
      },
    },
    field('Слово или фраза', f.front),
    field('Перевод', f.back, 'Если переводов несколько, напиши через запятую: засчитается любой.'),
    field('Пример (необязательно)', f.ex),
    field('Перевод примера (необязательно)', f.exru),
    field('Другие верные ответы (необязательно)', f.alt, 'Через точку с запятой.'),
    error,
    h('div', { class: 'pair' }, button('Отмена', { onclick: close }), h('button', { type: 'submit', class: 'primary' }, 'Создать'))));
  }

  importFile() {
    const pick = h('input', { type: 'file', accept: '.csv,.txt,.tsv,text/plain,text/csv' });
    pick.addEventListener('change', async () => {
      const text = (await pick.files[0]?.text())?.replace(/^\ufeff/, '');
      if (!text) return;
      let added = 0;
      let skippedRows = 0;
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const p = line.split(line.includes('\t') ? '\t' : ';').map((x) => x.trim());
        if (p[0] && p[1] && this.add(p[0], p[1], p[2], p[3])) added++;
        else skippedRows++;
      }
      this.app.toast(`Добавлено: ${added}, пропущено: ${skippedRows}. Строка: слово;перевод;пример;перевод примера`, 8000);
    });
    pick.click();
  }
}
