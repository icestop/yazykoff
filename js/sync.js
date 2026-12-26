// Общий прогресс через закрытое хранилище на GitHub.
// Каждое устройство пишет только в свои файлы events/<устройство>/<месяц>.jsonl, а читает файлы всех остальных.
// Поэтому два устройства не могут затереть записи друг друга. base.json — прогресс, перенесённый с прежней программы.
import { validBase } from './store.js';

const API = 'https://api.github.com';
const EVENT_FILE = /^events\/([0-9a-z]+)\/\d{4}-\d{2}\.jsonl$/;

export class SyncError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

const TEXT = {
  401: 'GitHub не принял ключ: он введён с ошибкой или истёк. Создай новый и вставь его в Настройках.',
  403: 'У ключа нет прав на запись. Нужно право Contents: Read and write.',
  404: 'Хранилище не найдено. Проверь имя и то, что ключ выдан именно на него.',
};

export function encode(text) {
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export class Sync {
  constructor(store, { fetch = (...a) => globalThis.fetch(...a), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.store = store;
    this.fetch = fetch;
    this.wait = wait;
    this.running = null;
    this.status = { state: 'idle', text: '' };
    this.onStatus = () => {};
  }

  get ready() {
    return Boolean(this.store.local.repo && this.store.local.token);
  }

  #report(state, text) {
    this.status = { state, text };
    this.onStatus(this.status);
  }

  async #api(path, { method = 'GET', body, raw = false } = {}) {
    let res;
    try {
      res = await this.fetch(`${API}/repos/${this.store.local.repo}${path}`, {
        method,
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${this.store.local.token}`,
          Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new SyncError('Нет связи с GitHub. Ответы сохранены здесь и уйдут позже.');
    }
    if (!res.ok) throw new SyncError(TEXT[res.status] ?? `GitHub ответил ошибкой ${res.status}. Попробую позже.`, res.status);
    return raw ? res.text() : res.json();
  }

  /** Забрать чужое, отправить своё. Повторный вызов во время работы ждёт тот же обмен. */
  sync() {
    if (!this.ready) return Promise.resolve(false);
    this.running ??= this.#run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  async #run() {
    this.#report('busy', 'Обмен…');
    try {
      const repo = await this.#api('');
      if (!repo.private) {
        throw new SyncError('Это хранилище открытое: твой прогресс увидели бы все. Сделай его закрытым (Private).');
      }
      for (let attempt = 0; ; attempt++) {
        const files = await this.#list(repo.default_branch);
        await this.#pull(files);
        try {
          await this.#push(files);
          break;
        } catch (e) {
          if (![409, 422].includes(e.status) || attempt >= 4) throw e; // второе устройство пишет одновременно с нами
          await this.wait(400 * 2 ** attempt * (1 + Math.random()));
        }
      }
      this.#report('ok', '');
      await this.store.setLocal('syncedAt', this.store.now());
      return true;
    } catch (e) {
      this.#report('error', e instanceof SyncError ? e.message : `Обмен не удался: ${e.message}`);
      return false;
    }
  }

  async #list(branch) {
    try {
      const { tree } = await this.#api(`/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      return new Map(tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]));
    } catch (e) {
      if (e.status === 409 || e.status === 404) return new Map(); // хранилище ещё пустое
      throw e;
    }
  }

  async #pull(files) {
    const seen = (await this.store.db.get('seen')) ?? {};
    const got = [];
    const jobs = [...files].filter(([path, sha]) => {
      const m = EVENT_FILE.exec(path);
      return m && m[1] !== this.store.device && seen[path] !== sha;
    });
    await Promise.all(jobs.map(async ([path, sha]) => {
      const text = await this.#api(`/git/blobs/${sha}`, { raw: true });
      for (const line of text.split('\n')) {
        if (!line.trim()) continue;
        try {
          got.push(JSON.parse(line));
        } catch { /* испорченную строку пропускаем, остальные годятся */ }
      }
      seen[path] = sha;
    }));
    const baseSha = files.get('base.json');
    if (baseSha && seen['base.json'] !== baseSha) {
      const base = JSON.parse(await this.#api(`/git/blobs/${baseSha}`, { raw: true }));
      if (validBase(base) && (!this.store.base || base.exported > this.store.base.exported)) await this.store.setBase(base);
      seen['base.json'] = baseSha;
      await this.store.db.set('remoteBase', base.exported);
    }
    await this.store.merge(got);
    await this.store.db.set('seen', seen);
  }

  async #put(path, text, sha) {
    const { content } = await this.#api(`/contents/${path}`, {
      method: 'PUT',
      body: { message: 'Прогресс', content: encode(text), ...(sha ? { sha } : {}) },
    });
    return content.sha;
  }

  async #push(files) {
    const { store } = this;
    const { base } = store;
    if (base && base.exported !== ((await store.db.get('remoteBase')) ?? '')) {
      const seen = (await store.db.get('seen')) ?? {};
      const sha = await this.#put('base.json', JSON.stringify(base), files.get('base.json'));
      files.set('base.json', sha);
      await store.db.set('seen', { ...seen, 'base.json': sha });
      await store.db.set('remoteBase', base.exported);
    }
    await store.saving;
    const months = new Map();
    for (const e of await store.db.events()) { // с диска, а не из памяти: приложение может быть открыто в двух вкладках
      if (!e.i.startsWith(`${store.device}-`)) continue;
      const month = e.d.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(e);
    }
    const pushed = (await store.db.get('pushed')) ?? {};
    for (const [month, list] of months) {
      const path = `events/${store.device}/${month}.jsonl`;
      if (pushed[month] === list.length && files.has(path)) continue;
      list.sort((a, b) => a.t - b.t);
      files.set(path, await this.#put(path, `${list.map((e) => JSON.stringify(e)).join('\n')}\n`, files.get(path)));
      pushed[month] = list.length;
      await store.db.set('pushed', pushed);
    }
  }
}
