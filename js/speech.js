// Озвучка голосами устройства: работает без интернета. На iPhone это голоса из Настроек, в Edge — нейросетевые.
import { toast } from './ui.js';

const LOCALES = { en: ['en-US', 'en-GB'], fr: ['fr-FR'] };
// шуточные и механические голоса Apple, для учёбы не годятся
const SILLY = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley|espeak/i;
const NAMES = { en: 'английского', fr: 'французского' };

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
    this.current = null;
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
    if (synth.speaking || synth.pending) synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = v ? locale(v) : LOCALES[lang][0];
    if (v) u.voice = v;
    u.rate = slow ? 0.65 : 0.95;
    u.onerror = (e) => {
      if (e.error === 'not-allowed') toast('Нажми «Слушать»: браузер ждёт твоего касания.');
      else if (!['interrupted', 'canceled'].includes(e.error)) toast('Не получилось озвучить. Проверь голос в Настройках.');
    };
    this.current = u; // иначе Safari может выбросить фразу из памяти до конца
    synth.resume();
    synth.speak(u);
  }

  stop() {
    synth?.cancel();
  }
}
