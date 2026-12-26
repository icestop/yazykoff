// Формы русских слов из переводов карточек: «заботится» -> «заботиться». Таблица готовится скриптом
// web-tools/export_content.py, потому что словарь pymorphy3 для телефона слишком большой.

const toLemma = new Map();
const lemmas = new Set();

export function loadMorph(text) {
  toLemma.clear();
  lemmas.clear();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const [lemma, prefix, tails] = line.split(' ');
    lemmas.add(lemma);
    if (prefix === undefined) continue;
    const p = prefix === '-' ? '' : prefix;
    for (const t of (tails ?? '').split(',')) toLemma.set(p + t, lemma);
  }
}

export const known = (w) => toLemma.has(w) || lemmas.has(w);
export const lemma = (w) => toLemma.get(w) ?? w;

const ENDINGS = [
  'ировать', 'ироваться', 'ствовать', 'ыванию', 'ованию', 'ениями', 'ениям', 'ениях', 'ением', 'ости', 'ость',
  'ться', 'ается', 'яется', 'ются', 'ится', 'ется', 'ами', 'ями', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими',
  'ать', 'ять', 'ить', 'еть', 'уть', 'ыть', 'ют', 'ут', 'ат', 'ят', 'ет', 'ит', 'ешь', 'ишь', 'ем', 'им',
  'ов', 'ев', 'ей', 'ой', 'ый', 'ий', 'ая', 'яя', 'ое', 'ее', 'ом', 'ам', 'ям', 'ах', 'ях', 'ую', 'юю',
  'ся', 'сь', 'ть', 'ла', 'ло', 'ли', 'ал', 'ял', 'ил', 'ел', 'а', 'я', 'ы', 'и', 'у', 'ю', 'е', 'о', 'ь', 'й',
];

/** Грубое отбрасывание окончания: только для слов из своих карточек, которых нет в таблице. */
export function stem(w) {
  if (w.length <= 4) return w;
  for (const e of ENDINGS) if (w.endsWith(e) && w.length - e.length >= 3) return w.slice(0, -e.length);
  return w;
}
