// Озвучка голосами устройства: работает без интернета. На iPhone это голоса из Настроек, в Edge — нейросетевые.
import { toast } from './ui.js';

const LOCALES = { en: ['en-US', 'en-GB'], fr: ['fr-FR'] };
// шуточные и механические голоса Apple, для учёбы не годятся
const SILLY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley|espeak/i;
const NAMES = { en: 'английского', fr: 'французского' };

const GAP_MS = 250; // пауза между отменой и новой фразой
const LOCAL_WAIT_MS = 2500; // сколько ждать первого звука
const REMOTE_WAIT_MS = 6000; // голоса Google в Chrome грузятся из интернета

const synth = globalThis.speechSynthesis;
const locale = (v) => v.lang.replace('_', '-');

function quality(v) {
  let q = 0;
  if (/premium|natural|neural|enhanced|улучш|siri/i.test(`${v.name} ${v.voiceURI}`)) q += 10;
  if (/google/i.test(v.name)) q += 4;
  if (/samantha|daniel|thomas|audrey|amélie/i.test(v.name)) q += 2;
  if (v.default) q += 1;
  return q;
}

export class Speech {
  constructor(store) {
    this.store = store;
    this.list = [];
    this.job = null;
    this.cancelledAt = -Infinity;
    if (!synth) return;
    const load = () => {
      this.list = synth.getVoices();
    };
    load();
    synth.addEventListener?.('voiceschanged', load);
  }

  voices(lang) {
    if (synth && !this.list.length) this.list = synth.getVoices();
    const fit = this.list.filter((v) => locale(v).startsWith(lang) && !SILLY.test(v.name) && (navigator.onLine || v.localService));
    const main = fit.filter((v) => LOCALES[lang].includes(locale(v)));
    return (main.length ? main : fit).sort((a, b) => quality(b) - quality(a));
  }

  /** Голос по умолчанию — выбранный в Настройках, иначе лучший. random — случайный из лучших, чтобы привыкать к разным. */
  pick(lang, random = false) {
    const list = this.voices(lang);
    if (random && this.store.state.settings.random_voice && list.length) {
      const top = list.filter((v) => quality(v) >= quality(list[0]) - 3).slice(0, 6);
      return top[Math.floor(Math.random() * top.length)];
    }
    return list.find((v) => v.voiceURI === this.store.local[`voice_${lang}`]) ?? list[0] ?? null;
  }

  speak(text, lang, { slow = false, voice = null } = {}) {
    if (!synth) {
      toast('Этот браузер не умеет озвучивать.');
      return;
    }
    const v = voice ?? this.pick(lang);
    if (!v && this.list.length) {
      toast(`На устройстве нет ${NAMES[lang]} голоса. Добавь его в настройках системы.`, 7000);
      return;
    }
    const key = `${lang}|${slow}|${v?.voiceURI}|${text}`;
    if (this.job?.key === key && !this.job.started) return; // та же фраза уже на подходе: повторное нажатие её не сбивает
    this.stop();
    this.job = { key, text, lang, slow, voice: v, started: false, tries: 0 };
    this.#say(this.job);
  }

  stop() {
    clearTimeout(this.timer);
    this.job = null;
    if (!synth?.speaking && !synth?.pending) return; // отмена вхолостую в Safari тоже портит следующую фразу
    synth.cancel();
    this.cancelledAt = performance.now();
  }

  /** Safari на iPhone молча теряет фразу, сказанную сразу после отмены (ошибка WebKit 238189), поэтому выжидаем. */
  #say(job) {
    const rest = GAP_MS - (performance.now() - this.cancelledAt);
    if (rest > 0) this.timer = setTimeout(() => this.#start(job), rest);
    else this.#start(job); // без задержки: первую фразу iPhone разрешает только прямо в момент касания
  }

  #start(job) {
    if (job !== this.job) return;
    const v = job.voice && (synth.getVoices().find((x) => x.voiceURI === job.voice.voiceURI) ?? job.voice);
    const u = new SpeechSynthesisUtterance(job.text);
    u.lang = v ? locale(v) : LOCALES[job.lang][0];
    if (v) u.voice = v;
    u.rate = job.slow ? 0.65 : 0.95;
    u.onstart = () => {
      job.started = true;
      if (job === this.job) clearTimeout(this.timer);
    };
    u.onend = () => {
      if (job !== this.job) return;
      clearTimeout(this.timer);
      this.job = null;
    };
    u.onerror = (e) => {
      if (job !== this.job || job.utterance !== u) return; // это наша же отмена
      if (e.error === 'not-allowed') {
        this.stop();
        toast('Нажми «Слушать»: браузер ждёт твоего касания.');
      } else this.#retry(job);
    };
    job.utterance = u; // иначе Safari может выбросить фразу из памяти до конца
    if (synth.paused) synth.resume(); // после сворачивания iPhone оставляет озвучку на паузе
    synth.speak(u);
    this.timer = setTimeout(() => !job.started && this.#retry(job), v && !v.localService ? REMOTE_WAIT_MS : LOCAL_WAIT_MS);
  }

  /** Голос не заговорил: пробуем ещё раз, а вместо голоса из интернета берём голос устройства. */
  #retry(job) {
    this.stop();
    // На iOS 27 озвучка в беззвучном режиме не начинается вовсе (ошибка WebKit 333519), обойти это сайт не может.
    const phone = /iPhone|iPad/.test(navigator.userAgent);
    if (phone) toast('Голоса не слышно? Выключи на iPhone беззвучный режим: в нём озвучка не работает.', 7000);
    if (job.tries >= 1) {
      if (!phone) toast('Голос не отвечает. Закрой приложение совсем и открой снова или выбери другой голос в Настройках.', 7000);
      return;
    }
    const local = job.voice && !job.voice.localService && this.voices(job.lang).find((x) => x.localService);
    this.job = { ...job, voice: local || job.voice, started: false, tries: job.tries + 1 };
    this.#say(this.job);
  }
}
