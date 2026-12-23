// STREET FC: OVERDRIVE — Gacha boxes, drop tables, pity counters (pure module).
import { ROSTER } from './rosterData.js';
import { duplicateToShards } from './progression.js';
import { clamp } from '../core/math.js';

const RARITY_ORDER = ['bronze', 'silver', 'gold', 'elite', 'icon'];
const PITY_ORDER = ['icon', 'elite', 'gold', 'silver'];

function rankOf(rarity) {
  const i = RARITY_ORDER.indexOf(rarity);
  return i < 0 ? 0 : i;
}

export const BOXES = Object.freeze([
  Object.freeze({
    id: 'street',
    name: 'Уличный кейс',
    desc: 'Бесплатный кейс раз в 4 часа и за победы в матчах. Игроки 60–82 OVR, гарант Silver+ на 5-м открытии.',
    price: Object.freeze({}),
    pool: Object.freeze({ bronze: 0.62, silver: 0.30, gold: 0.08, elite: 0, icon: 0 }),
    pity: Object.freeze({ silver: 5 }),
    cooldownMs: 4 * 60 * 60 * 1000,
  }),
  Object.freeze({
    id: 'district',
    name: 'Районный бокс',
    desc: 'Сильные игроки района 72–88 OVR. Гарант Gold+ на 10-м открытии.',
    price: Object.freeze({ coins: 1200 }),
    pool: Object.freeze({ bronze: 0, silver: 0.55, gold: 0.38, elite: 0.07, icon: 0 }),
    pity: Object.freeze({ gold: 10 }),
  }),
  Object.freeze({
    id: 'neon',
    name: 'Неоновый бокс',
    desc: 'Элитные и иконические карты. Гарант Elite на 10-м и 100% Icon на 40-м открытии.',
    price: Object.freeze({ crystals: 150 }),
    pool: Object.freeze({ bronze: 0, silver: 0, gold: 0.80, elite: 0.199, icon: 0.001 }),
    pity: Object.freeze({ elite: 10, icon: 40 }),
  }),
  Object.freeze({
    id: 'position',
    name: 'Бокс позиции',
    desc: 'Выбери позицию GK / DF / FW и получи игрока 72–88 OVR именно на эту роль.',
    price: Object.freeze({ coins: 1800 }),
    pool: Object.freeze({ bronze: 0, silver: 0.45, gold: 0.42, elite: 0.13, icon: 0 }),
    pity: Object.freeze({}),
    position: true,
  }),
]);

const BOX_BY_ID = new Map(BOXES.map((b) => [b.id, b]));

export function getBox(boxId) {
  return BOX_BY_ID.get(boxId) || null;
}

function roll01(rng) {
  const fn = typeof rng === 'function' ? rng : Math.random;
  const v = Number(fn());
  if (!Number.isFinite(v)) return 0;
  return clamp(v, 0, 0.999999);
}

function rollRarity(pool, rng) {
  let r = roll01(rng);
  for (const rarity of RARITY_ORDER) {
    const w = Number(pool[rarity]) || 0;
    if (w <= 0) continue;
    if (r < w) return rarity;
    r -= w;
  }
  // Floating-point tail: return the rarest non-zero rarity.
  for (let i = RARITY_ORDER.length - 1; i >= 0; i--) {
    if ((Number(pool[RARITY_ORDER[i]]) || 0) > 0) return RARITY_ORDER[i];
  }
  return 'bronze';
}

function rollAtLeast(pool, floorRarity, rng) {
  const minRank = rankOf(floorRarity);
  let total = 0;
  for (const rarity of RARITY_ORDER) {
    if (rankOf(rarity) >= minRank) total += Math.max(0, Number(pool[rarity]) || 0);
  }
  if (total <= 0) return floorRarity;
  let r = roll01(rng) * total;
  for (const rarity of RARITY_ORDER) {
    if (rankOf(rarity) < minRank) continue;
    const w = Math.max(0, Number(pool[rarity]) || 0);
    if (w <= 0) continue;
    if (r < w) return rarity;
    r -= w;
  }
  return floorRarity;
}

export function defaultGachaState() {
  return {
    counters: { street: 0, district: 0, neon: 0, position: 0 },
    opened: 0,
  };
}

function normalizeState(gachaState) {
  const src = gachaState && typeof gachaState === 'object' ? gachaState : {};
  const c = src.counters && typeof src.counters === 'object' ? src.counters : {};
  return {
    counters: {
      street: Math.max(0, Math.floor(Number(c.street) || 0)),
      district: Math.max(0, Math.floor(Number(c.district) || 0)),
      neon: Math.max(0, Math.floor(Number(c.neon) || 0)),
      position: Math.max(0, Math.floor(Number(c.position) || 0)),
    },
    opened: Math.max(0, Math.floor(Number(src.opened) || 0)),
  };
}

function ownedHas(owned, playerId) {
  if (!owned) return false;
  if (owned instanceof Set) return owned.has(playerId);
  if (Array.isArray(owned)) return owned.includes(playerId);
  if (typeof owned === 'object') return Boolean(owned[playerId]);
  return false;
}

function pickPlayer(rarity, boxId, opts) {
  let candidates = ROSTER.filter((p) => p.rarity === rarity);
  if (boxId === 'position' && opts && (opts.position === 'GK' || opts.position === 'DF' || opts.position === 'FW')) {
    const byRole = candidates.filter((p) => p.role === opts.position);
    if (byRole.length > 0) candidates = byRole;
  }
  if (candidates.length === 0) candidates = ROSTER.filter((p) => p.rarity === rarity);
  if (candidates.length === 0) candidates = ROSTER;
  return candidates;
}

/**
 * Open one box.
 * @param {string} boxId 'street' | 'district' | 'neon' | 'position'
 * @param {object} gachaState { counters:{...}, opened }
 * @param {function} rng () => [0,1)
 * @param {object} opts { owned?: Set|string[], position?: 'GK'|'DF'|'FW' }
 * @returns {{playerId:string, rarity:string, duplicate:boolean, shards:number, boxState:object, boxId:string}}
 */
export function openBox(boxId, gachaState, rng, opts = {}) {
  const box = BOX_BY_ID.get(boxId);
  if (!box) throw new Error(`Unknown box: ${boxId}`);
  const options = opts && typeof opts === 'object' ? opts : {};
  const state = normalizeState(gachaState);
  const counters = { ...state.counters };

  const count = counters[boxId] + 1;
  let rarity = rollRarity(box.pool, rng);

  // Pity: the highest threshold acts as the anchor counter. Reaching it forces the
  // top guarantee and resets the counter; lower thresholds fire on multiples of
  // their value while the anchor counter keeps running (e.g. neon: elite at
  // 10/20/30, icon at 40 -> reset). Highest-tier threshold wins on collision.
  const pity = box.pity || {};
  const tiers = PITY_ORDER
    .map((tier) => ({ tier, threshold: Number(pity[tier]) || 0 }))
    .filter((t) => t.threshold > 0);
  let pityTriggered = false;
  if (tiers.length > 0) {
    const anchor = tiers.reduce((a, b) => (b.threshold > a.threshold ? b : a));
    let forcedTier = null;
    if (count >= anchor.threshold) {
      forcedTier = anchor.tier;
      pityTriggered = true;
    } else {
      for (const t of tiers) {
        if (count % t.threshold === 0) {
          forcedTier = t.tier;
          pityTriggered = false; // partial guarantee: keep anchor counter running
          break;
        }
      }
    }
    if (forcedTier) {
      if (rankOf(rarity) < rankOf(forcedTier)) {
        rarity = rollAtLeast(box.pool, forcedTier, rng);
      }
      if (pityTriggered) counters[boxId] = 0;
      else counters[boxId] = count;
    } else {
      counters[boxId] = count;
    }
  } else {
    counters[boxId] = count;
  }

  const candidates = pickPlayer(rarity, boxId, options);
  const idx = Math.min(candidates.length - 1, Math.floor(roll01(rng) * candidates.length));
  const player = candidates[Math.max(0, idx)];

  const duplicate = ownedHas(options.owned, player.id);
  const shards = duplicate ? duplicateToShards(player.rarity) : 0;

  const boxState = {
    counters,
    opened: state.opened + 1,
  };

  return {
    playerId: player.id,
    rarity: player.rarity,
    duplicate,
    shards,
    boxState,
    boxId,
  };
}
