// Five division bosses: tactics, skill curve and stat boosts. Pure module.

export const TACTICS = Object.freeze({
  press: {
    id: 'press', name: 'Уличный прессинг',
    lineHeight: 0.72,      // how far up the pitch the defenders hold
    pressDist: 7.5,        // radius in which the nearest defender hunts the ball
    supportZ: 6.2,
    sprintBias: 0.9,
    slideBias: 0.55,
    shotDist: 13.5,
    passBias: 0.55,
  },
  balanced: {
    id: 'balanced', name: 'Баланс',
    lineHeight: 0.5,
    pressDist: 6.0,
    supportZ: 5.2,
    sprintBias: 0.6,
    slideBias: 0.3,
    shotDist: 12.0,
    passBias: 0.5,
  },
  counter: {
    id: 'counter', name: 'Контратака',
    lineHeight: 0.34,
    pressDist: 5.0,
    supportZ: 4.2,
    sprintBias: 0.95,
    slideBias: 0.35,
    shotDist: 11.0,
    passBias: 0.42,
  },
});

export const BOSS_PROFILES = Object.freeze([
  {
    id: 'boss_asphalt', name: 'Кузя «Стенка»', division: 0, arenaId: 'asphalt',
    tactic: 'balanced', aggression: 0.35, skill: 0.35, statBoost: 0,
    reactionMin: 0.15, reactionMax: 0.19, keeperDef: 62, cardId: 'g1',
  },
  {
    id: 'boss_rooftop', name: 'Тень с Крыши', division: 1, arenaId: 'rooftop',
    tactic: 'press', aggression: 0.55, skill: 0.5, statBoost: 4,
    reactionMin: 0.13, reactionMax: 0.18, keeperDef: 68, cardId: 'g3',
  },
  {
    id: 'boss_port', name: 'Краб из Порта', division: 2, arenaId: 'port',
    tactic: 'counter', aggression: 0.6, skill: 0.62, statBoost: 7,
    reactionMin: 0.12, reactionMax: 0.17, keeperDef: 74, cardId: 'e1',
  },
  {
    id: 'boss_neon', name: 'Вольт', division: 3, arenaId: 'neon',
    tactic: 'press', aggression: 0.75, skill: 0.78, statBoost: 10,
    reactionMin: 0.11, reactionMax: 0.155, keeperDef: 80, cardId: 'e3',
  },
  {
    id: 'boss_champions', name: 'Король Клетки', division: 4, arenaId: 'champions',
    tactic: 'balanced', aggression: 0.8, skill: 0.92, statBoost: 14,
    reactionMin: 0.1, reactionMax: 0.14, keeperDef: 88, cardId: 'i1',
  },
]);

export const PROFILES_BY_DIVISION = BOSS_PROFILES;

export function getBossProfile(divisionOrId) {
  if (typeof divisionOrId === 'string') {
    return BOSS_PROFILES.find((p) => p.id === divisionOrId) || BOSS_PROFILES[0];
  }
  const d = Math.max(0, Math.min(BOSS_PROFILES.length - 1, divisionOrId | 0));
  return BOSS_PROFILES[d];
}

export function tacticOf(profile) {
  return TACTICS[(profile && profile.tactic) || 'balanced'] || TACTICS.balanced;
}

/** Return a copy of the roster with boosted stats (never mutates the input). */
export function applyBossProfile(roster, profile) {
  if (!profile) return roster.map((p) => ({ ...p, stats: { ...p.stats } }));
  const boost = profile.statBoost || 0;
  const reactionMin = profile.reactionMin ?? 0.13;
  const reactionMax = profile.reactionMax ?? 0.18;
  return roster.map((p) => {
    const stats = {
      pac: Math.min(99, (p.stats?.pac ?? 60) + boost),
      sho: Math.min(99, (p.stats?.sho ?? 60) + boost),
      drb: Math.min(99, (p.stats?.drb ?? 60) + boost),
      def: Math.min(99, (p.stats?.def ?? 60) + boost),
    };
    if (p.role === 'GK') stats.def = Math.max(stats.def, profile.keeperDef ?? stats.def);
    stats.ovr = Math.round((stats.pac + stats.sho + stats.drb + stats.def) / 4);
    return {
      ...p,
      stats,
      reactionMin,
      reactionMax,
      aggression: profile.aggression ?? 0.5,
      skill: profile.skill ?? 0.5,
      tactic: profile.tactic || 'balanced',
    };
  });
}

/** Profile for the player's own AI teammates: solid, never unfair. */
export const HUMAN_TEAM_PROFILE = Object.freeze({
  id: 'human_team', name: 'Команда', division: -1, arenaId: 'asphalt',
  tactic: 'balanced', aggression: 0.4, skill: 0.55, statBoost: 0,
  reactionMin: 0.13, reactionMax: 0.18, keeperDef: 66, cardId: null,
});

/**
 * Difficulty for skill challenges / friendly AI.
 * level 0 (novice) .. 1 (boss): scales skill, reaction and aggression only.
 */
export function difficultyProfile(level = 0.5, tactic = 'balanced') {
  const l = Math.max(0, Math.min(1, level));
  return {
    id: 'difficulty',
    name: 'Custom',
    division: -1,
    arenaId: 'asphalt',
    tactic,
    aggression: 0.25 + 0.6 * l,
    skill: 0.2 + 0.78 * l,
    statBoost: Math.round(l * 8),
    reactionMin: 0.17 - 0.07 * l,
    reactionMax: 0.19 - 0.05 * l,
    keeperDef: Math.round(56 + 34 * l),
    cardId: null,
  };
}
