// Темп и серия дней. Перенос lt/plan.py.
import { addDays, daysBetween } from './util.js';

export const STATUS_TEXT = {
  done: 'Цель достигнута',
  on_track: 'Успеваешь',
  behind: 'Отстаёшь от графика',
  unknown: 'Мало данных: запиши баллы ещё через несколько дней',
  late: 'Срок вышел',
};

export function computePlan(state, lang, day) {
  const goal = Number(state.settings[`goal_score_${lang}`]);
  const daysLeft = Math.max(0, daysBetween(day, state.settings.deadline));
  const pts = Object.entries(state.scores[lang]).sort(([a], [b]) => (a < b ? -1 : 1));
  if (!pts.length) return { goal, current: null, remaining: goal, daysLeft, needPerWeek: null, status: 'unknown' };

  const [lastDay, last] = pts.at(-1);
  const remaining = Math.max(0, goal - last);
  const from = addDays(lastDay, -28);
  let base = pts.find(([d]) => d >= from);
  if (base[0] === lastDay && pts.length >= 2) base = pts.at(-2);
  const span = daysBetween(base[0], lastDay);
  const pace = span >= 3 ? ((last - base[1]) * 7) / span : null;

  let status = 'behind';
  if (remaining === 0) status = 'done';
  else if (daysLeft === 0) status = 'late';
  else if (pace === null) status = 'unknown';
  else if (pace > 0 && addDays(day, Math.round((remaining / pace) * 7)) <= state.settings.deadline) status = 'on_track';
  return { goal, current: last, remaining, daysLeft, needPerWeek: daysLeft > 0 ? remaining / (daysLeft / 7) : null, status };
}

export function secondsOn(state, day, lang, pick = () => true) {
  return Object.entries(state.time[day]?.[lang] ?? {}).reduce((a, [kind, s]) => a + (pick(kind) ? s : 0), 0);
}

/** Сколько дней подряд были занятия. Если сегодня ещё не занимался, считаем от вчера. */
export function streak(state, day) {
  const active = (d) => secondsOn(state, d, 'en') + secondsOn(state, d, 'fr') > 0;
  let d = active(day) ? day : addDays(day, -1);
  let n = 0;
  while (active(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

export function cardCounts(state, lang, day, level) {
  const c = { total: 0, due: 0, newLeft: 0, introducedToday: 0, learned: 0, favorites: 0 };
  for (const card of state.cards.values()) {
    if (card.lang !== lang || (level && card.level && card.level !== level)) continue;
    c.total++;
    if (card.introduced === null) c.newLeft++;
    else if (card.due <= day) c.due++;
    if (card.introduced === day) c.introducedToday++;
    if (card.interval >= 21) c.learned++;
    if (card.fav) c.favorites++;
  }
  return c;
}
