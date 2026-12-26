// Уровни, рейтинг и шкалы. Перенос lt/levels.py: пороги и дни те же.
export const SECTIONS = ['cards', 'dictation', 'grammar', 'speaking', 'writing'];
export const TITLES = { cards: 'Карточки', dictation: 'Диктант', grammar: 'Грамматика', speaking: 'Говорение', writing: 'Письмо' };
export const TARGETS = { cards: 600, dictation: 200, grammar: 400, speaking: 200, writing: 50 };
export const THRESHOLDS = { cards: 1200, dictation: 400, grammar: 800, speaking: 400, writing: 75 };
export const MASTERY_DAYS = { cards: 3, dictation: 2, grammar: 2, speaking: 2, writing: 1 };
const CORRECT_FROM = { cards: 0.9, dictation: 0.95 };
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const AUTHORED = { fr: ['A1'], en: ['B1'] };

export const isCorrect = (section, score) => score >= CORRECT_FROM[section];
export const currentLevel = (state, lang) => state.settings[`level_${lang}`];
export const nextLevel = (level) => LEVELS[LEVELS.indexOf(level) + 1] ?? null;
export const isRated = (state, lang) => AUTHORED[lang].includes(currentLevel(state, lang));
export const contentLevel = (state, lang) => (isRated(state, lang) ? currentLevel(state, lang) : AUTHORED[lang].at(-1));
export const isAuthored = (lang, level) => AUTHORED[lang].includes(level);

/** Порядок заданий: сначала ошибки и новое, потом начатое, в конце освоенное. Внутри группы случайно. */
export function studyOrder(state, lang, section, refs, day) {
  const stage = currentLevel(state, lang);
  const tier = (ref) => {
    const m = state.mastery.get(`${lang}|${stage}|${section}|${ref}`);
    if (!m) return 1;
    if (m.good >= MASTERY_DAYS[section]) return 4;
    if (m.good === 0) return 0;
    return m.last === day ? 3 : 2;
  };
  return refs.map((r) => [tier(r), Math.random(), r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

export function status(state, lang) {
  const level = currentLevel(state, lang);
  const mastered = Object.fromEntries(SECTIONS.map((s) => [s, 0]));
  for (const [key, m] of state.mastery) {
    const [l, stage, section] = key.split('|', 3);
    if (l === lang && stage === level && m.good >= MASTERY_DAYS[section]) mastered[section]++;
  }
  const sections = SECTIONS.map((s) => {
    const rating = state.rating[`${lang}|${level}|${s}`] ?? 0;
    const done = Math.min(mastered[s], TARGETS[s]);
    return {
      section: s, rating, threshold: THRESHOLDS[s], mastered: done, target: TARGETS[s],
      percent: Math.floor((done * 100) / TARGETS[s]),
      done: done >= TARGETS[s] && rating >= THRESHOLDS[s],
    };
  });
  const next = nextLevel(level);
  const rated = isRated(state, lang);
  return {
    level, next, rated, sections,
    total: sections.reduce((a, s) => a + s.rating, 0),
    canLevelUp: rated && next !== null && sections.every((s) => s.done),
  };
}
