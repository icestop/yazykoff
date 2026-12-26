// Оценка ответа на карточку от 0 до 1. Перенос lt/answer.py: числа и порядок действий те же.
import { known, lemma, stem } from './morph.js';
import { pyRound } from './util.js';

const SYNONYM_WEIGHT = 0.92;
const MAX_VARIANTS = 24;
const TOKEN = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export const KIND_TEXT = {
  exact: 'Верно',
  synonym: 'Засчитан синоним',
  close: 'Почти верно',
  partial: 'Частично верно',
  wrong: 'Неверно',
  skipped: 'Не знаю',
  empty: 'Пустой ответ',
};

const verdict = (score, kind, matched = '') => ({
  score, kind, matched, percent: pyRound(score * 100), label: KIND_TEXT[kind],
});

export const stripAccents = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '');
export const tokens = (s) => s.toLowerCase().replaceAll('ё', 'е').replaceAll('’', "'").match(TOKEN) ?? [];

const clean = (s) => s.replace(/\([^)]*\)/g, ' ').replaceAll('…', ' ').replaceAll('...', ' ').replace(/\s+/g, ' ').trim();

export function editDistance(a, b) {
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return Math.max(la, lb);
  const d = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) d[i][0] = i;
  for (let j = 0; j <= lb; j++) d[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[la][lb];
}

function charCredit(a, b) {
  if (a === b) return 1;
  const longest = Math.max(a.length, b.length);
  const d = editDistance(a, b);
  if (longest <= 2) return 0;
  if (d === 1) return longest >= 5 ? 0.9 : 0.45;
  if (d === 2 && longest >= 8) return 0.72;
  return Math.max(0, (1 - d / longest - 0.6) / 0.4) * 0.6;
}

const negated = (a, b) => ['не', 'без', 'бес'].some((p) => a === p + b || b === p + a);

function tokenCredit(a, b, latin) {
  if (a === b) return 1;
  if (latin) {
    const sa = stripAccents(a);
    const sb = stripAccents(b);
    if (sa === sb) return 0.92;
    let best = charCredit(sa, sb) * 0.97;
    for (const [x, y] of [[sa, sb], [sb, sa]]) {
      const k = y.indexOf("'");
      if (k >= 0 && k <= 2 && y.slice(k + 1)) best = Math.max(best, charCredit(x, y.slice(k + 1)) * 0.85);
    }
    return best;
  }
  const la = lemma(a);
  const lb = lemma(b);
  if (negated(a, b) || negated(la, lb)) return 0.05;
  if (la === lb) return 0.98;
  if (!known(b) && /[а-я]/.test(b) && stem(a) === stem(b)) return 0.98; // слово из своей карточки
  return Math.max(charCredit(a, b), charCredit(la, lb) * 0.97);
}

function softF1(typed, variant, latin) {
  if (!typed.length || !variant.length) return 0;
  const pairs = [];
  typed.forEach((t, i) => variant.forEach((v, j) => {
    const c = tokenCredit(t, v, latin);
    if (c >= 0.4) pairs.push([c, i, j]);
  }));
  pairs.sort((x, y) => y[0] - x[0] || y[1] - x[1] || y[2] - x[2]);
  const usedT = new Set();
  const usedV = new Set();
  let total = 0;
  for (const [c, i, j] of pairs) {
    if (usedT.has(i) || usedV.has(j)) continue;
    usedT.add(i);
    usedV.add(j);
    total += c;
  }
  const p = total / typed.length;
  const r = total / variant.length;
  return p + r === 0 ? 0 : (2 * p * r) / (p + r);
}

function splitTop(s, seps) {
  const parts = [];
  let cur = '';
  for (const ch of s) {
    if (seps.includes(ch)) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** Допустимые полные ответы на русском по полю «перевод». */
export function answerVariants(front, back) {
  const text = clean(back);
  if (!text) return [];
  const fSlash = splitTop(clean(front), '/');
  const bSlash = splitTop(text, '/');
  const out = [];
  if (fSlash.length > 1 && bSlash.length === fSlash.length) {
    const groups = bSlash.map((g) => {
      const s = splitTop(g, ',;');
      return s.length ? s : [g];
    });
    let combos = [[]];
    for (const g of groups) combos = combos.flatMap((c) => g.map((x) => [...c, x]));
    for (const c of combos.slice(0, MAX_VARIANTS)) out.push(c.join(' '));
  } else {
    const fComma = splitTop(clean(front), ',');
    const bComma = splitTop(text, ',');
    if (fComma.length > 1 && bComma.length === fComma.length) out.push(bComma.join(' '));
    else out.push(splitTop(text, ',;/').join(' '), ...splitTop(text, ',;/'));
  }
  const seen = new Set();
  return out.filter((v) => {
    const key = tokens(v).join(' ');
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function kindOf(score, fromSynonym) {
  if (score >= 0.97) return 'exact';
  if (score >= 0.85) return fromSynonym ? 'synonym' : 'close';
  return score >= 0.55 ? 'partial' : 'wrong';
}

export function evaluate(card, typedRaw, direction = 'front_to_back') {
  const typed = clean(typedRaw ?? '');
  const typedTokens = tokens(typed);
  if (!typedTokens.length) return verdict(0, 'empty');
  const latin = direction === 'back_to_front';
  let cands;
  if (latin) {
    const c = clean(card.front);
    cands = c ? [[c, 1, false]] : [];
  } else {
    cands = answerVariants(card.front, card.back).map((v) => [v, 1, false]);
    for (const p of (card.alt ?? '').split(';')) if (clean(p)) cands.push([clean(p), SYNONYM_WEIGHT, true]);
  }
  const forms = [[typedTokens, 1]];
  const parts = splitTop(typed, ',;/');
  if (parts.length > 1) for (const p of parts) if (tokens(p).length) forms.push([tokens(p), 0.95]);

  let best = 0;
  let bestText = '';
  let bestSyn = false;
  for (const [v, weight, isSyn] of cands) {
    const vt = tokens(v);
    for (const [tt, tw] of forms) {
      const s = softF1(tt, vt, latin) * weight * tw;
      if (s > best) [best, bestText, bestSyn] = [s, v, isSyn];
    }
  }
  best = Math.min(1, best);
  return verdict(best, kindOf(best, bestSyn), bestText);
}

export const skipped = () => verdict(0, 'skipped');
