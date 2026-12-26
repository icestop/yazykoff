// «Прогресс»: шкалы и рейтинг по разделам, переход на следующий уровень, баллы Duolingo.
import { TITLES, isAuthored, status } from '../levels.js';
import { secondsOn } from '../plan.js';
import { LANG_NAMES } from '../store.js';
import { button, field, h } from '../ui.js';

const LATER = ['speaking', 'writing'];

export class LevelPage {
  constructor(app) {
    this.app = app;
    this.main = h('div', { class: 'narrow' });
    this.el = h('section', { class: 'page scroll', hidden: true }, h('header', { class: 'head' }, h('h1', {}, 'Прогресс')), this.main);
  }

  refresh() {
    const { lang, store } = this.app;
    const st = status(store.state, lang);
    const hint = !st.next ? 'Это высший уровень.'
      : !st.rated ? `Для уровня ${st.level} заданий в приложении пока нет, рейтинг не ведётся.`
        : st.canLevelUp ? `Все условия выполнены: можно переходить на ${st.next}.`
          : `Чтобы открыть ${st.next}, в каждом разделе шкала должна быть на 100% и рейтинг не ниже порога.`;
    this.main.replaceChildren(
      h('div', { class: 'card center' },
        h('p', { class: 'prompt' }, st.next ? `${st.level} → ${st.next}` : st.level),
        h('p', { class: 'muted' }, `${LANG_NAMES[lang]} · общий рейтинг ${st.total}`),
        h('div', { class: 'levels' }, st.sections.map((s) => h('div', { class: 'level' },
          h('div', { class: 'level-head' }, h('b', {}, TITLES[s.section]), h('span', { class: 'stat' }, `${s.percent}%`)),
          h('progress', { max: '100', value: String(s.percent), 'aria-label': `${TITLES[s.section]}: шкала` }),
          h('div', { class: 'level-foot muted' },
            h('span', {}, LATER.includes(s.section) ? 'раздел появится позже' : `освоено ${s.mastered} из ${s.target}`),
            h('span', { class: s.rating >= s.threshold ? 'ok' : s.rating < 0 ? 'bad' : '' }, `рейтинг ${s.rating} / ${s.threshold}`))))),
        h('p', { class: 'muted' }, hint),
        st.next && button(`Перейти на ${st.next}`, { class: 'primary wide', disabled: !st.canLevelUp, onclick: () => this.levelUp(st) })),
      this.duolingo(lang));
  }

  levelUp(st) {
    const { app } = this;
    if (!status(app.store.state, app.lang).canLevelUp) return;
    app.store.emit({ k: 'up', l: app.lang, from: st.level, to: st.next });
    app.toast(isAuthored(app.lang, st.next) ? `Новый уровень: ${st.next}. Рейтинг и шкалы начинаются с нуля.`
      : `Теперь уровень ${st.next}. Заданий для него ещё нет: занятия идут по прежним, рейтинг не ведётся.`, 9000);
    this.refresh();
  }

  duolingo(lang) {
    const { app } = this;
    const { state } = app.store;
    const day = app.store.today();
    const last = Object.entries(state.scores[lang]).sort(([a], [b]) => (a < b ? 1 : -1))[0]?.[1] ?? 0;
    const number = (value, max) => h('input', { type: 'number', inputmode: 'numeric', min: '0', max: String(max), value: String(value) });
    const score = number(last, 160);
    const min = number(Math.round(secondsOn(state, day, lang, (k) => k === 'duolingo') / 60), 600);
    return h('form', {
      class: 'card form',
      onsubmit: (e) => {
        e.preventDefault();
        app.store.emit({ k: 'duo', l: lang, score: Math.min(160, Math.max(0, Math.round(Number(score.value) || 0))), min: Math.min(600, Math.max(0, Math.round(Number(min.value) || 0))) });
        app.toast('Сохранено.');
      },
    }, h('h2', {}, `Duolingo сегодня · ${LANG_NAMES[lang]}`), h('div', { class: 'pair' }, field('Баллы сейчас', score), field('Минут сегодня', min)), h('button', { type: 'submit', class: 'primary' }, 'Сохранить'));
  }
}
