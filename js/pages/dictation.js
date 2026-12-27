// Диктант: слушаешь предложение, печатаешь, видишь ошибки пословно.
import { currentLevel, isCorrect, isRated, studyOrder } from '../levels.js';
import { EMPTY_FAV, Section } from '../section.js';
import { compare, tokenize } from '../textdiff.js';
import { accuracyKind, button, choices, h, show } from '../ui.js';
import { percent, shuffle } from '../util.js';

export class DictationPage extends Section {
  constructor(app) {
    super(app, { kind: 'dictation', title: 'Диктант', unit: ['предложение', 'предложения', 'предложений'] });
    this.source = 'bank';
    this.deck = 'all';
    this.items = [];
    this.pos = -1;
    this.cur = null;

    this.input = h('textarea', {
      rows: '3', class: 'answer', placeholder: 'Напиши то, что слышишь', 'aria-label': 'Напиши то, что слышишь',
      autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done',
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        if (this.checked !== null && this.checked === this.input.value) this.next();
        else this.check();
      },
    });
    this.lblResult = h('p', { class: 'verdict small' });
    this.diff = h('p', { class: 'diff' });
    this.right = h('p', { class: 'example' });
    this.tr = h('p', { class: 'muted' });
    this.box = h('div', { class: 'box', role: 'status' }, this.lblResult, this.diff, this.right, this.tr);
    this.body.append(
      h('div', { class: 'pair' }, button('Слушать', { class: 'primary', onclick: () => this.play(false) }, 'sound'), button('Медленно', { onclick: () => this.play(true) }, 'slow')),
      this.input,
      h('div', { class: 'trio' }, button('Проверить', { class: 'primary', onclick: () => this.check() }),
        button('Ответ', { 'aria-label': 'Показать ответ', onclick: () => this.reveal() }), button('Следующее', { onclick: () => this.next() })),
      this.box);
  }

  menu() {
    const { settings } = this.state;
    return [
      { title: 'Предложения', items: choices(this.source, [['Готовые предложения', 'bank'], ['Примеры из моих карточек', 'cards']], (v) => this.filter({ source: v })) },
      { title: 'Что повторять', items: choices(this.deck, [['Все предложения', 'all'], ['Только избранное', 'fav']], (v) => this.filter({ deck: v })) },
      { title: 'Озвучка', items: [{ text: 'Проигрывать сразу', checked: settings.dictation_autoplay, pick: () => this.store.set('dictation_autoplay', !settings.dictation_autoplay) }] },
    ];
  }

  filter(change) {
    Object.assign(this, change);
    if (!this.active) return;
    if (this.begin()) this.next(false);
    else this.stopWith(this.summary);
  }

  begin() {
    let items;
    if (this.source === 'bank') {
      items = this.app.content[this.lang].dictation.map(([text, tr], i) => ({ id: `${this.lang}-d${String(i + 1).padStart(3, '0')}`, text, tr, rated: true }));
    } else {
      items = shuffle([...this.state.cards.values()].filter((c) => c.lang === this.lang && c.ex)).slice(0, 60)
        .map((c) => ({ id: `card-${c.ref}`, text: c.ex, tr: c.exru, rated: false }));
    }
    if (this.deck === 'fav') items = items.filter((it) => this.isFav(it.id));
    if (this.source === 'bank') { // сначала то, что ещё не освоено
      const byId = new Map(items.map((it) => [it.id, it]));
      items = studyOrder(this.state, this.lang, 'dictation', [...byId.keys()], this.store.today()).map((id) => byId.get(id));
    }
    this.items = items;
    this.pos = -1;
    if (!items.length) this.summary = this.deck === 'fav' ? EMPTY_FAV : 'Нет предложений для диктанта. Добавь карточки с примерами.';
    return items.length > 0;
  }

  started() {
    this.next();
  }

  next(autoplay = true) {
    this.pos = (this.pos + 1) % this.items.length;
    this.cur = this.items[this.pos];
    this.voice = this.app.speech.pick(this.lang, true);
    this.app.speech.prepare([this.cur.text], this.lang, this.voice);
    this.scored = false;
    this.checked = null;
    this.input.value = '';
    show(this.box, false);
    this.setStar(this.isFav(this.cur.id));
    this.input.focus({ preventScroll: true });
    if (autoplay && this.state.settings.dictation_autoplay) this.play(false);
  }

  play(slow) {
    if (this.cur) this.app.speech.speak(this.cur.text, this.lang, { slow, voice: this.voice });
  }

  /** В рейтинг идёт только первый ответ на предложение; «Показать ответ» без попытки считается ошибкой. */
  record(accuracy) {
    const first = !this.scored;
    this.scored = true;
    const level = currentLevel(this.state, this.lang);
    const rated = first && this.cur.rated && isRated(this.state, this.lang);
    if (accuracy !== null || rated) {
      this.store.emit({
        k: 'ans', l: this.lang, s: 'dictation', r: this.cur.id, ...(accuracy !== null && { a: accuracy }),
        ...(rated && { g: accuracy !== null && isCorrect('dictation', accuracy) ? 1 : 0, st: level }),
      });
    }
    if (first) this.count(accuracy ?? 0);
    this.updateBadge();
  }

  check() {
    if (!this.active || !this.cur) return;
    const attempt = this.input.value.normalize('NFC');
    if (!tokenize(attempt).length) {
      this.showBox('Сначала напиши то, что слышишь.', 'warn', false);
      return;
    }
    const c = compare(this.cur.text, attempt);
    this.checked = this.input.value;
    this.showBox(`Точность: ${percent(c.accuracy)} · ошибок: ${c.errors}`, accuracyKind(c.accuracy), true);
    this.diff.replaceChildren(...c.segs.flatMap((s) => [...this.word(s), ' ']));
    show(this.diff, true);
    this.record(c.accuracy);
  }

  word({ kind, ref, hyp }) {
    if (kind === 'ok') return [ref];
    if (kind === 'missing') return [h('b', { class: 'ok' }, `[${ref}]`)];
    if (kind === 'extra') return [h('s', { class: 'bad' }, hyp)];
    const soft = kind !== 'wrong'; // акцент или опечатка
    return [h('s', { class: soft ? 'warn' : 'bad' }, hyp), ' ', h('b', { class: soft ? 'warn' : 'ok' }, ref)];
  }

  reveal() {
    if (!this.active || !this.cur) return;
    if (!this.scored) this.record(null);
    this.checked = this.input.value;
    this.showBox('', '', true);
  }

  showBox(text, kind, answer) {
    this.lblResult.textContent = text;
    this.lblResult.className = `verdict small ${kind}`;
    show(this.lblResult, Boolean(text));
    show(this.diff, false);
    this.right.replaceChildren('Правильно: ', h('b', { lang: this.lang }, this.cur.text));
    show(this.right, answer);
    this.tr.textContent = this.cur.tr;
    show(this.tr, answer && Boolean(this.cur.tr));
    show(this.box, true);
    if (answer && this.app.isPhone()) this.input.blur(); // убираем клавиатуру, чтобы был виден разбор
    this.box.scrollIntoView({ block: 'nearest' });
  }

  key(e) {
    if (this.active && this.checked !== null && e.key === 'Enter') {
      e.preventDefault();
      this.next();
    }
  }

  toggleStar() {
    if (this.cur) this.toggleFav(this.cur.id);
  }

  langChanged() {
    this.deck = 'all';
    super.langChanged();
  }
}
