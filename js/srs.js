// Интервальное повторение. Перенос lt/srs.py: расписание зависит от процента совпадения.
import { addDays, pyRound } from './util.js';

const AGAIN = 0;
const HARD = 1;
const GOOD = 2;
const EASY = 3;
const MIN_EASE = 1.3;
const MAX_EASE = 3;

function review(c, grade, day) {
  const { ease, interval, lapses } = c;
  let { reps } = c;
  if (grade === AGAIN) {
    return { ease: Math.max(MIN_EASE, ease - 0.2), interval: 0, reps: 0, lapses: lapses + (reps > 0 ? 1 : 0), due: day };
  }
  let next;
  let nextEase = ease;
  if (grade === HARD) {
    next = interval <= 0 ? 1 : Math.max(interval + 1, pyRound(interval * 1.2));
    nextEase = Math.max(MIN_EASE, ease - 0.15);
    reps = Math.max(reps, 1);
  } else {
    reps += 1;
    if (grade === GOOD) {
      next = reps === 1 ? 1 : reps === 2 ? 6 : Math.max(interval + 1, pyRound(interval * ease));
    } else {
      next = reps === 1 ? 4 : Math.max(interval + 2, pyRound(Math.max(interval, 1) * ease * 1.3));
      nextEase = Math.min(MAX_EASE, ease + 0.15);
    }
  }
  return { ease: nextEase, interval: next, reps, lapses, due: addDays(day, next) };
}

/** Новые поля карточки по оценке 0..1. Чем хуже ответ, тем раньше она вернётся. */
export function reviewScore(c, score, day) {
  if (score < 0.4) return review(c, AGAIN, day);
  if (score < 0.7) {
    return { ease: Math.max(MIN_EASE, c.ease - 0.1), interval: 0, reps: Math.min(c.reps, 1), lapses: c.lapses, due: day };
  }
  if (score < 0.9) return review(c, HARD, day);
  return review(c, score >= 0.98 && c.reps >= 3 ? EASY : GOOD, day);
}

/** Через сколько карточек показать эту же ещё раз в текущем занятии (null — не показывать). */
export function reshowGap(score) {
  if (score < 0.4) return 3;
  if (score < 0.7) return 6;
  return score < 0.9 ? 12 : null;
}
