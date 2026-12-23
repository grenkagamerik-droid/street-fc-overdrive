// STREET FC: OVERDRIVE — Squad chemistry & synergy (pure module).
import { getPlayerById, overallOf } from './rosterData.js';
import { clamp } from '../core/math.js';

export const TEAM_PERKS = Object.freeze({
  tech: Object.freeze({
    id: 'tiki-taka',
    name: 'Тики-така',
    desc: 'Точность коротких пасов +12%, скорость приёма мяча +8%',
  }),
  speed: Object.freeze({
    id: 'street-press',
    name: 'Уличный прессинг',
    desc: 'Скорость отбора и смены игрока +10%, выносливость в рывке +8%',
  }),
  power: Object.freeze({
    id: 'iron-cage',
    name: 'Железная клетка',
    desc: 'Сила удара +10%, сопротивление корпусной борьбе +12%',
  }),
});

// Which stats each style/role boosts.
const STYLE_STATS = Object.freeze({
  tech: ['sho', 'drb'],
  power: ['pac', 'sho'],
  speed: ['pac', 'drb'],
});

const ALL_STYLES = ['tech', 'power', 'speed'];
const ALL_DISTRICTS = ['port', 'center', 'industrial', 'neon'];

function bonusForCount(count) {
  if (count >= 3) return 7;
  if (count === 2) return 3;
  return 0;
}

function profileStats(player) {
  if (player.role === 'GK' || player.role === 'DF') return ['def'];
  return STYLE_STATS[player.style] || [];
}

function emptyCounts(keys) {
  const out = {};
  for (const k of keys) out[k] = 0;
  return out;
}

function safeEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .map((e) => {
      if (!e || typeof e !== 'object') return null;
      const id = e.playerId;
      if (typeof id !== 'string') return null;
      const player = getPlayerById(id);
      if (!player) return null;
      return { playerId: id, level: Number(e.level) || 1, shards: Number(e.shards) || 0, player };
    })
    .filter(Boolean);
}

/**
 * Compute squad chemistry, adjusted stats and team OVR.
 * entries: [{ playerId, level, shards }] (3 starters or up to 5 with bench).
 */
export function computeSquad(entries) {
  const list = safeEntries(entries);
  const byStyle = emptyCounts(ALL_STYLES);
  const byDistrict = emptyCounts(ALL_DISTRICTS);

  // Icon gives x2 weight to chemistry links.
  for (const item of list) {
    const w = item.player.rarity === 'icon' ? 2 : 1;
    if (item.player.style in byStyle) byStyle[item.player.style] += w;
    if (item.player.district in byDistrict) byDistrict[item.player.district] += w;
  }

  const perks = [];
  for (const style of ALL_STYLES) {
    if (byStyle[style] >= 3 && TEAM_PERKS[style]) perks.push({ ...TEAM_PERKS[style] });
  }

  let linkCount = 0;
  for (const style of ALL_STYLES) {
    if (byStyle[style] >= 2) linkCount++;
  }
  for (const d of ALL_DISTRICTS) {
    if (byDistrict[d] >= 2) linkCount++;
  }

  const adjusted = [];
  let baseSum = 0;
  let adjustedSum = 0;
  for (const item of list) {
    const p = item.player;
    const styleBonus = bonusForCount(byStyle[p.style]);
    const districtBonus = bonusForCount(byDistrict[p.district]);
    const chemBonus = Math.max(styleBonus, districtBonus);

    const stats = { ...p.stats };
    if (chemBonus > 0) {
      for (const key of profileStats(p)) {
        stats[key] = (Number(stats[key]) || 0) + chemBonus;
      }
    }
    const baseOvr = overallOf(p.stats);
    const ovr = overallOf(stats);
    baseSum += baseOvr;
    adjustedSum += ovr;
    adjusted.push({
      playerId: p.id,
      name: p.name,
      role: p.role,
      style: p.style,
      district: p.district,
      rarity: p.rarity,
      level: item.level,
      stats,
      baseOvr,
      ovr,
      chemBonus,
    });
  }

  const n = list.length;
  const baseOvr = n ? Math.round(baseSum / n) : 0;
  const teamOvr = n ? Math.round(adjustedSum / n) : 0;

  // Monotone chemistry curve: base 25 (non-empty), links, perks, bench depth, icons.
  let chemistry = 0;
  if (n > 0) {
    const icons = list.filter((i) => i.player.rarity === 'icon').length;
    chemistry = 25
      + linkCount * 15
      + perks.length * 10
      + Math.min(2, Math.max(0, n - 3)) * 5
      + icons * 5;
    chemistry = clamp(Math.round(chemistry), 0, 100);
  }

  return {
    teamOvr,
    baseOvr,
    adjusted,
    links: { byStyle, byDistrict },
    perks,
    chemistry,
  };
}

export function createSquadFromOwned(ownedIds) {
  // Helper for UI: builds a valid 3-entry squad (GK/DF/FW) from owned player ids.
  const roles = ['GK', 'DF', 'FW'];
  const result = [];
  const ids = Array.isArray(ownedIds) ? ownedIds : [];
  for (const role of roles) {
    const found = ids.find((id) => {
      const p = getPlayerById(id);
      return p && p.role === role;
    });
    if (found) result.push({ playerId: found, level: 1, shards: 0 });
  }
  return result;
}
