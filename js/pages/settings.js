// «Настройки»: общий прогресс, учёба, голоса, резервная копия.
import { LANG_NAMES, LANGS } from '../store.js';
import { button, field, h } from '../ui.js';
import { isDay } from '../util.js';

const SAMPLE = { en: 'The team carried out a survey among customers.', fr: 'Le matin, je bois un café.' }; // эти фразы есть в записях

export class SettingsPage {
  constructor(app) {
    this.app = app;
    this.main = h('div', { class: 'narrow' });
    this.version = h('span', {}); // чтобы понимать, дошло ли обновление
    globalThis.caches?.keys().then((keys) => {
      const own = keys.filter((k) => k.startsWith('yazykoff-')).at(-1);
      if (own) this.version.textContent = ` · версия ${own.slice(9, 15)}`;
    }).catch(() => {});
    this.el = h('section', { class: 'page scroll', hidden: true }, h('header', { class: 'head' }, h('h1', {}, 'Настройки')), this.main);
  }

  refresh() {
    if (this.main.contains(document.activeElement) && document.activeElement.matches('input, select')) return; // не сбиваем ввод
    this.main.replaceChildren(this.syncCard(), this.studyCard(), this.voiceCard(), this.dataCard(),
      h('p', { class: 'muted center' }, `Ответов и других записей: ${this.app.store.events.size}`, this.version));
  }

  syncCard() {
    const { app } = this;
    const { sync, store } = app;
    if (sync.ready) {
      const { state, text } = sync.status;
      return h('div', { class: 'card form' }, h('h2', {}, 'Общий прогресс'),
        h('p', {}, 'Хранилище: ', h('b', {}, store.local.repo)),
        h('p', { class: state === 'error' ? 'bad' : 'muted', role: 'status' }, state === 'busy' ? 'Обмен…' : state === 'error' ? text
          : store.local.syncedAt ? `Обновлён ${new Date(store.local.syncedAt).toLocaleString('ru-RU')}` : 'Ещё не обменивались.'),
        h('div', { class: 'pair' }, button('Отключить', { onclick: () => this.disconnect() }), button('Обновить', { class: 'primary', disabled: state === 'busy', onclick: () => app.runSync() })));
    }
    const repo = h('input', { type: 'text', placeholder: 'имя/yazykoff-progress', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off', value: store.local.repo ?? '' });
    const token = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
    const error = h('p', { class: 'bad', role: 'alert' });
    const submit = h('button', { type: 'submit', class: 'primary' }, 'Подключить');
    return h('form', {
      class: 'card form',
      onsubmit: async (e) => {
        e.preventDefault();
        const name = repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, '');
        if (!/^[\w.-]+\/[\w.-]+$/.test(name)) {
          error.textContent = 'Имя хранилища пишется так: имя/yazykoff-progress';
          return;
        }
        if (!token.value.trim()) {
          error.textContent = 'Вставь ключ.';
          return;
        }
        submit.disabled = true;
        await store.setLocal('repo', name);
        await store.setLocal('token', token.value.trim());
        if (await app.runSync()) {
          app.toast('Подключено. Прогресс теперь общий.');
          document.activeElement?.blur();
          this.refresh();
          return;
        }
        error.textContent = sync.status.text;
        await store.setLocal('token', ''); // неподошедший ключ не храним
        submit.disabled = false;
      },
    }, h('h2', {}, 'Общий прогресс'), h('p', { class: 'muted' }, 'Чтобы ноутбук и телефон видели одни и те же ответы, подключи закрытое хранилище на GitHub.'),
    app.needsInstall() && h('p', { class: 'warn' }, 'Сначала поставь приложение на экран «Домой» и введи ключ уже в нём.'),
    field('Хранилище', repo), field('Ключ доступа', token, 'Хранится только на этом устройстве.'), error, submit);
  }

  async disconnect() {
    await this.app.store.setLocal('token', '');
    this.app.sync.status = { state: 'idle', text: '' };
    this.app.toast('Отключено. Прогресс на этом устройстве остался.');
    this.refresh();
  }

  studyCard() {
    const { store } = this.app;
    const { settings } = store.state;
    const number = (key, max) => h('input', {
      type: 'number', inputmode: 'numeric', min: '0', max: String(max), value: String(settings[key]),
      onchange: (e) => {
        const v = Math.round(Number(e.target.value));
        if (Number.isFinite(v) && v >= 0 && v <= max) store.set(key, v);
        else e.target.value = store.state.settings[key];
      },
    });
    const deadline = h('input', { type: 'date', value: settings.deadline, onchange: (e) => (isDay(e.target.value) ? store.set('deadline', e.target.value) : (e.target.value = store.state.settings.deadline)) });
    return h('div', { class: 'card form' }, h('h2', {}, 'Учёба'),
      h('div', { class: 'pair' }, field('Новых карточек в день', number('new_per_day', 100)), field('Срок цели', deadline)),
      LANGS.map((l) => h('div', { class: 'pair' }, field(`${LANG_NAMES[l]}: минут в день`, number(`goal_min_${l}`, 600)), field('Цель в Duolingo', number(`goal_score_${l}`, 160)))));
  }

  voiceCard() {
    const { speech, store } = this.app;
    const { settings } = store.state;
    return h('div', { class: 'card form' }, h('h2', {}, 'Голоса'),
      LANGS.map((l) => {
        const live = speech.recordings.voices(l);
        const device = speech.voices(l);
        const group = (label, list) => (list.length ? h('optgroup', { label }, list) : null);
        const select = h('select', { onchange: (e) => store.setLocal(`speaker_${l}`, e.target.value) },
          live.length || device.length ? null : h('option', {}, 'голосов нет'),
          group('Живые голоса', live.map((v) => h('option', { value: v.id }, v.name))),
          group('Голоса устройства', device.map((v) => h('option', { value: v.voiceURI }, `${v.name} (${v.lang})`))));
        const cur = speech.pick(l);
        if (cur) select.value = cur.id ?? cur.voiceURI;
        return h('div', { class: 'voice' }, field(LANG_NAMES[l], select), button('Послушать', { onclick: () => speech.speak(SAMPLE[l], l) }, 'sound'));
      }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: settings.random_voice, onchange: (e) => store.set('random_voice', e.target.checked) }), 'В диктанте и грамматике голоса меняются'),
      this.offlineVoices(),
      h('p', { class: 'muted' }, 'Твои собственные карточки читает голос устройства. На iPhone в беззвучном режиме он молчит.'));
  }

  /** Живые голоса качаются по мере занятий, а здесь можно скачать все разом. */
  offlineVoices() {
    const { recordings } = this.app.speech;
    const box = h('div', { class: 'offline' });
    if (!recordings.files.length || !globalThis.caches) return box;
    const mb = (n) => `${Math.max(1, Math.round(n / 1e6))} МБ`;
    const draw = async () => {
      if (this.loading) {
        box.replaceChildren(this.loading);
        return;
      }
      const left = (await recordings.missing()).reduce((s, [, n]) => s + n, 0);
      box.replaceChildren(left
        ? button(`Скачать голоса для занятий без интернета (${mb(left)})`, { onclick: load })
        : h('p', { class: 'muted' }, 'Живые голоса сохранены на этом устройстве и работают без интернета.'));
    };
    const load = async () => {
      const bar = h('progress', { max: 1, value: 0, 'aria-label': 'Скачивание голосов' });
      const text = h('p', { class: 'muted' }, 'Скачиваю голоса…');
      this.loading = h('div', {}, text, bar);
      draw();
      try {
        await recordings.download((done, total) => {
          bar.value = done / total;
          text.textContent = `Скачиваю голоса: ${mb(done)} из ${mb(total)}`;
        });
      } catch {
        this.app.toast('Скачать удалось не всё. Проверь интернет и нажми ещё раз: скачанное не пропадёт.', 7000);
      }
      this.loading = null;
      this.refresh();
    };
    draw();
    return box;
  }

  dataCard() {
    const { app } = this;
    const { store } = app;
    const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.addEventListener('change', async () => {
      try {
        await store.restore(JSON.parse(await file.files[0].text()));
        app.toast('Прогресс загружен.');
        app.runSync();
      } catch (e) {
        app.toast(e instanceof SyntaxError ? 'Файл не читается: это не прогресс «Языкофф».' : e.message, 7000);
      }
      file.value = '';
    });
    return h('div', { class: 'card form' }, h('h2', {}, 'Резервная копия'),
      h('p', { class: 'muted' }, 'Сюда же загружается прогресс из прежней программы на компьютере. Загрузка ничего не стирает.'),
      h('div', { class: 'pair' }, button('Загрузить файл', { onclick: () => file.click() }), button('Сохранить копию', { onclick: () => this.save() })), file);
  }

  async save() {
    const { app } = this;
    const name = `yazykoff-${app.store.today()}.json`;
    const blob = new Blob([JSON.stringify(app.store.backup())], { type: 'application/json' });
    const shared = new File([blob], name, { type: blob.type });
    if (app.isPhone() && navigator.canShare?.({ files: [shared] })) {
      await navigator.share({ files: [shared] }).catch(() => {});
      return;
    }
    const url = URL.createObjectURL(blob);
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
