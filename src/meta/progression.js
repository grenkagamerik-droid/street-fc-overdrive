// STREET FC: OVERDRIVE — Progression: levels, shards, quests, divisions, rewards.
import { clamp } from '../core/math.js';

export const LEVEL_MAX = 20;
export const LEVEL_MAX_RANKED = 25;
export const RANK_SHARDS_FOR_25 = 10;

/** XP required to advance from `level` to `level + 1`. Lv.1 -> 20, grows linearly. */
export function XP_PER_LEVEL(level) {
  const l = Math.max(1, Math.floor(Number(level) || 1));
  return 20 + (l - 1) * 12;
}

/** Rank shards upgrade the level cap from 20 to 25 once >= 10 shards are collected. */
export function maxLevelFor(rankShards) {
  return (Number(rankShards) || 0) >= RANK_SHARDS_FOR_25 ? LEVEL_MAX_RANKED : LEVEL_MAX;
}

/** Duplicate card -> rank shards. */
export function duplicateToShards(rarity) {
  switch (rarity) {
    case 'silver': return 2;
    case 'gold': return 4;
    case 'elite': return 8;
    case 'icon': return 15;
    case 'bronze':
    default: return 1;
  }
}

function normalizeProg(prog) {
  return {
    level: Math.max(1, Math.floor(Number(prog && prog.level) || 1)),
    xp: Math.max(0, Number(prog && prog.xp) || 0),
    shards: Math.max(0, Number(prog && prog.shards) || 0),
    coins: Number(prog && prog.coins) || 0,
    crystals: Number(prog && prog.crystals) || 0,
  };
}

/**
 * Add XP to a player progression record.
 * Returns a new record { level, xp, shards, coins, crystals } with level-ups applied.
 */
export function addXp(prog, xp) {
  const p = normalizeProg(prog);
  const gain = Math.max(0, Number(xp) || 0);
  const cap = maxLevelFor(p.shards);
  let level = p.level;
  let cur = p.xp + gain;

  while (level < cap && cur >= XP_PER_LEVEL(level)) {
    cur -= XP_PER_LEVEL(level);
    level++;
  }
  if (level >= cap) {
    level = cap;
    cur = 0; // XP does not accumulate past the current cap
  }
  return { level, xp: cur, shards: p.shards, coins: p.coins, crystals: p.crystals };
}

export function levelProgress(prog) {
  const p = normalizeProg(prog);
  const cap = maxLevelFor(p.shards);
  const need = level >= cap ? 0 : XP_PER_LEVEL(level);
  return {
    level: p.level,
    xp: p.xp,
    need,
    maxLevel: cap,
    fraction: need > 0 ? clamp(p.xp / need, 0, 1) : 1,
    maxed: level >= cap,
  };
}

// ---------------- Quests ----------------

export const QUESTS = Object.freeze([
  Object.freeze({
    id: 'wins',
    name: 'Хозяин двора',
    desc: 'Выиграй 3 матча в Уличной Лиге',
    target: 3,
    reward: Object.freeze({ coins: 400, crystals: 5 }),
  }),
  Object.freeze({
    id: 'goals',
    name: 'Снайпер',
    desc: 'Забей 15 голов',
    target: 15,
    reward: Object.freeze({ coins: 600, crystals: 8 }),
  }),
  Object.freeze({
    id: 'boxes',
    name: 'Коллекционер',
    desc: 'Открой 5 боксов',
    target: 5,
    reward: Object.freeze({ coins: 300, crystals: 4 }),
  }),
  Object.freeze({
    id: 'ults',
    name: 'Перегрузка',
    desc: 'Активируй ульту 4 раза',
    target: 4,
    reward: Object.freeze({ coins: 350, crystals: 6 }),
  }),
  Object.freeze({
    id: 'blitz',
    name: 'Король Блица',
    desc: 'Выиграй 3 матча в режиме Блиц',
    target: 3,
    reward: Object.freeze({ coins: 500, crystals: 7 }),
  }),
  Object.freeze({
    id: 'ghost',
    name: 'Охотник за призраками',
    desc: 'Победи 2 состава-призрака',
    target: 2,
    reward: Object.freeze({ coins: 450, crystals: 10 }),
  }),
]);

/** Backwards-compatible alias some UI modules expect. */
export const QUIET = QUESTS;

export function createQuests() {
  return QUESTS.map((q) => ({
    id: q.id,
    name: q.name,
    desc: q.desc,
    target: q.target,
    reward: { ...q.reward },
    progress: 0,
    done: false,
    claimed: false,
  }));
}

/**
 * Apply a game event to quest states: event = { type, amount = 1 }.
 * Returns a new array; never mutates the input.
 */
export function updateQuests(quests, event) {
  const list = Array.isArray(quests) ? quests : createQuests();
  const type = event && typeof event.type === 'string' ? event.type : null;
  const questId = event && typeof event.questId === 'string' ? event.questId : null;
  const amount = Math.max(0, Number(event && event.amount) || (event ? 1 : 0));
  return list.map((q) => {
    const base = {
      ...q,
      reward: q.reward ? { ...q.reward } : { coins: 0, crystals: 0 },
      progress: Math.max(0, Number(q.progress) || 0),
      done: Boolean(q.done),
      claimed: Boolean(q.claimed),
    };
    const target = Math.max(1, Number(q.target) || 1);
    const matches = (type && q.id === type) || (questId && q.id === questId);
    if (matches) {
      base.progress = Math.min(target, base.progress + amount);
    }
    base.done = base.progress >= target;
    return base;
  });
}

export function claimQuest(quests, questId) {
  const list = Array.isArray(quests) ? quests : [];
  return list.map((q) => {
    if (q.id !== questId || !q.done || q.claimed) return { ...q };
    return { ...q, claimed: true };
  });
}

// ---------------- Divisions (Уличная Лига) ----------------

export const DIVISIONS = Object.freeze([
  Object.freeze({
    id: 'd1',
    name: 'Дивизион 1 — Дворовая клетка',
    arenaId: 'asphalt',
    matches: 3,
    bossName: 'Штрих',
    bossOvr: 74,
    rewardCoins: 600,
    rewardCrystals: 10,
    playerCardId: 's4',
  }),
  Object.freeze({
    id: 'd2',
    name: 'Дивизион 2 — Крыша парковки',
    arenaId: 'rooftop',
    matches: 3,
    bossName: 'Бетон',
    bossOvr: 80,
    rewardCoins: 900,
    rewardCrystals: 15,
    playerCardId: 'g2',
  }),
  Object.freeze({
    id: 'd3',
    name: 'Дивизион 3 — Ночной порт',
    arenaId: 'port',
    matches: 3,
    bossName: 'Стрела',
    bossOvr: 84,
    rewardCoins: 1300,
    rewardCrystals: 25,
    playerCardId: 'g4',
  }),
  Object.freeze({
    id: 'd4',
    name: 'Дивизион 4 — Неон-Сити',
    arenaId: 'neon',
    matches: 3,
    bossName: 'Мираж',
    bossOvr: 90,
    rewardCoins: 1800,
    rewardCrystals: 40,
    playerCardId: 'e4',
  }),
  Object.freeze({
    id: 'd5',
    name: 'Дивизион 5 — Стадион Чемпионов',
    arenaId: 'champions',
    matches: 3,
    bossName: 'Комета',
    bossOvr: 97,
    rewardCoins: 2600,
    rewardCrystals: 80,
    playerCardId: 'i2',
  }),
]);

export function getDivision(idOrIndex) {
  if (typeof idOrIndex === 'number') {
    return DIVISIONS[clamp(Math.floor(idOrIndex), 0, DIVISIONS.length - 1)];
  }
  return DIVISIONS.find((d) => d.id === idOrIndex) || DIVISIONS[0];
}

/**
 * Reward for a finished match. mode: 'league' | 'blitz' | 'challenge' | 'ghost'.
 * Always returns finite numbers.
 */
export function matchReward({ win = false, goals = 0, mode = 'league' } = {}) {
  const w = Boolean(win);
  const g = Math.max(0, Math.floor(Number(goals) || 0));
  const modeKey = typeof mode === 'string' ? mode : 'league';

  let baseCoins = w ? 150 : 40;
  let baseXp = w ? 80 : 25;
  let crystals = 0;
  let boxCredits = w ? 1 : 0;

  switch (modeKey) {
    case 'blitz':
      baseCoins = w ? 110 : 30;
      baseXp = w ? 60 : 20;
      crystals = w ? 1 : 0;
      boxCredits = w ? 1 : 0;
      break;
    case 'challenge':
      baseCoins = w ? 180 : 50;
      baseXp = w ? 90 : 30;
      crystals = w ? 3 : 0;
      boxCredits = w ? 1 : 0;
      break;
    case 'ghost':
      baseCoins = w ? 200 : 60;
      baseXp = w ? 100 : 35;
      crystals = w ? 4 : 0;
      boxCredits = w ? 1 : 0;
      break;
    case 'league':
    default:
      crystals = w ? 2 : 0;
      break;
  }

  return {
    coins: baseCoins + g * 20,
    xp: baseXp + g * 10,
    crystals,
    boxCredits,
  };
}
