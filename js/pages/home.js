// «Главное»: серия, срок и план на день.
import { STATUS_TEXT, cardCounts, computePlan, secondsOn, streak } from '../plan.js';
import { LANGS, LANG_NAMES } from '../store.js';
import { button, h } from '../ui.js';
import { daysBetween } from '../util.js';

const GO = [['cards', 'Карточки'], ['dictation', 'Диктант'], ['grammar', 'Грамматика'], ['level', 'Прогресс']];

export class HomePage {
  constructor(app) {
    this.app = app;
    this.main = h('div', { class: 'home' });
    this.el = h('section', { class: 'page scroll', hidden: true }, h('header', { class: 'head' }, h('h1', {}, 'Главное')), this.main);
  }

  refresh() {
    const { app } = this;
    const { state } = app.store;
    const day = app.store.today();
    const left = Math.max(0, daysBetween(day, state.settings.deadline));
    this.main.replaceChildren(...[
      app.needsInstall() && h('div', { class: 'card note' }, h('h2', {}, 'Поставь на экран «Домой»'),
        h('p', {}, 'В Safari нажми «Поделиться», затем «На экран „Домой“» и дальше открывай с иконки. Прогресс в Safari и в приложении хранится отдельно, поэтому занимайся сразу в приложении.')),
      h('div', { class: 'chips' }, h('span', { class: 'chip orange' }, `Серия: ${streak(state, day)} дн.`), h('span', { class: 'chip red' }, `Осталось: ${left} дн.`)),
      h('div', { class: 'cols' }, LANGS.map((l) => this.column(l, day))),
      this.syncLine(),
    ].filter(Boolean));
  }

  column(lang, day) {
    const { app } = this;
    const { state } = app.store;
    const { settings } = state;
    const plan = computePlan(state, lang, day);
    const goal = Math.max(1, settings[`goal_min_${lang}`]);
    const done = Math.floor(secondsOn(state, day, lang) / 60);
    const c = cardCounts(state, lang, day);
    const fresh = Math.min(c.newLeft, Math.max(0, settings.new_per_day - c.introducedToday));
    const need = plan.needPerWeek !== null && plan.remaining ? `, нужно ${plan.needPerWeek.toFixed(1).replace('.', ',')} б./нед` : '';
    return h('div', { class: `card col ${lang === app.lang ? 'current' : ''}` },
      h('h2', {}, LANG_NAMES[lang]),
      h('p', { class: 'muted' }, plan.current === null ? 'Запиши баллы Duolingo на экране «Прогресс».' : `Duolingo: ${plan.current} из ${plan.goal} · осталось ${plan.remaining}${need}`),
      plan.current !== null && h('p', {}, STATUS_TEXT[plan.status]),
      h('div', { class: 'bar-row' }, h('span', {}, 'Сегодня'), h('progress', { max: String(goal), value: String(Math.min(goal, done)), 'aria-label': 'Время сегодня' }), h('span', {}, `${done} из ${goal} мин`)),
      h('h3', {}, 'План на сегодня'),
      h('ul', {}, h('li', {}, `Карточки: ${c.due} к повторению, ${fresh} новых`), h('li', {}, 'Диктант: 3 предложения'), h('li', {}, 'Грамматика: 10 предложений')),
      h('div', { class: 'go' }, GO.map(([key, text]) => button(text, { class: 'primary', onclick: () => app.go(key, lang) }))));
  }

  syncLine() {
    const { sync, store } = this.app;
    const at = store.local.syncedAt;
    const text = !sync.ready ? 'Общий прогресс не подключён'
      : sync.status.state === 'busy' ? 'Обмен прогрессом…'
        : sync.status.state === 'error' ? sync.status.text
          : at ? `Прогресс обновлён ${new Date(at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Прогресс ещё не обменивался';
    return button(text, { class: `link ${sync.status.state === 'error' ? 'bad' : ''}`, onclick: () => (sync.ready && sync.status.state !== 'error' ? this.app.runSync() : this.app.go('settings')) });
  }
}
