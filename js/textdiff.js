// Пословное сравнение для диктанта. Перенос lt/textdiff.py.
import { stripAccents } from './answer.js';

const WORD = /\p{L}+(?:'\p{L}+)*|\p{Nd}+/gu;

export const tokenize = (text) => text.replace(/[’‘`´]/g, "'").toLowerCase().match(WORD) ?? [];

/** Похожесть строк 0..1, как SequenceMatcher.ratio() в Python. */
function ratio(a, b) {
  if (!a.length && !b.length) return 1;
  const stack = [[0, a.length, 0, b.length]];
  let matched = 0;
  while (stack.length) {
    const [al, ah, bl, bh] = stack.pop();
    let [bi, bj, size] = [al, bl, 0];
    let prev = new Map();
    for (let i = al; i < ah; i++) {
      const cur = new Map();
      for (let j = bl; j < bh; j++) {
        if (a[i] !== b[j]) continue;
        const k = (prev.get(j - 1) ?? 0) + 1;
        cur.set(j, k);
        if (k > size) [bi, bj, size] = [i - k + 1, j - k + 1, k];
      }
      prev = cur;
    }
    if (size) {
      matched += size;
      stack.push([al, bi, bl, bj], [bi + size, ah, bj + size, bh]);
    }
  }
  return (2 * matched) / (a.length + b.length);
}

function classify(ref, hyp) {
  if (ref === hyp) return 'ok';
  if (stripAccents(ref) === stripAccents(hyp)) return 'accent';
  if (ref.length >= 4 && ratio(ref, hyp) >= 0.75) return 'typo';
  return 'wrong';
}

const COST = { ok: 0, accent: 0.5, typo: 0.5, wrong: 1 };

function align(ref, hyp) {
  const n = ref.length;
  const m = hyp.length;
  const kind = ref.map((r) => hyp.map((h) => classify(r, h)));
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 1; i <= n; i++) dp[i][0] = i;
  for (let j = 1; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = Math.min(dp[i - 1][j - 1] + COST[kind[i - 1][j - 1]], dp[i - 1][j] + 1, dp[i][j - 1] + 1);
    }
  }
  const segs = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + COST[kind[i - 1][j - 1]]) {
      segs.push({ kind: kind[i - 1][j - 1], ref: ref[i - 1], hyp: hyp[j - 1] });
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      segs.push({ kind: 'missing', ref: ref[i - 1], hyp: '' });
      i--;
    } else {
      segs.push({ kind: 'extra', ref: '', hyp: hyp[j - 1] });
      j--;
    }
  }
  return segs.reverse();
}

export function compare(reference, attempt) {
  const ref = tokenize(reference);
  if (!ref.length) return { accuracy: 0, segs: [], errors: 0 };
  const segs = align(ref, tokenize(attempt));
  const count = (...kinds) => segs.filter((s) => kinds.includes(s.kind)).length;
  const points = count('ok') + 0.5 * count('accent', 'typo') - 0.5 * count('extra');
  return { accuracy: Math.max(0, Math.min(1, points / ref.length)), segs, errors: segs.length - count('ok') };
}
