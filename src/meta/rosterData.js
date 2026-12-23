// STREET FC: OVERDRIVE — Roster database (pure module, no three/window/DOM).
// 24 unique street players: 6 Bronze, 6 Silver, 5 Gold, 4 Elite, 3 Icon.

export const RARITIES = Object.freeze([
  { id: 'bronze', name: 'Бронза', minOvr: 62, maxOvr: 68, color: 0xb87333 },
  { id: 'silver', name: 'Серебро', minOvr: 71, maxOvr: 77, color: 0xc0c6d0 },
  { id: 'gold', name: 'Золото', minOvr: 79, maxOvr: 84, color: 0xffd24a },
  { id: 'elite', name: 'Элита', minOvr: 86, maxOvr: 90, color: 0x8f6bff },
  { id: 'icon', name: 'Икона', minOvr: 93, maxOvr: 97, color: 0xffe08a },
]);

const BRONZE_BOOTS = 0x6b5a45;
const SILVER_BOOTS = 0xd7dde6;
const GOLD_BOOTS = 0xffd24a;
const ELITE_BOOTS = 0x9a7bff;
const ICON_BOOTS = 0xffe08a;

function mk(id, name, role, style, district, rarity, stats, ult, passive, look, aura = false) {
  return Object.freeze({
    id,
    name,
    role,
    style,
    district,
    rarity,
    stats: Object.freeze({ ...stats }),
    ult,
    passive,
    look: Object.freeze({ ...look }),
    aura,
  });
}

export const ROSTER = Object.freeze([
  // ---------------- BRONZE (OVR 62-68, no ult) ----------------
  mk('b1', 'Кирпич', 'GK', 'power', 'port', 'bronze',
    { pac: 60, sho: 52, drb: 54, def: 82 }, null, null,
    { skin: 2, hair: 'Ежик', boots: BRONZE_BOOTS, gloves: 0xd94f3d }),
  mk('b2', 'Шпала', 'DF', 'tech', 'center', 'bronze',
    { pac: 62, sho: 54, drb: 68, def: 72 }, null, null,
    { skin: 1, hair: 'Короткая', boots: BRONZE_BOOTS, gloves: 0x9aa0a8 }),
  mk('b3', 'Гвоздь', 'DF', 'power', 'industrial', 'bronze',
    { pac: 64, sho: 58, drb: 60, def: 82 }, null, null,
    { skin: 4, hair: 'Бритая', boots: BRONZE_BOOTS, gloves: 0x9aa0a8 }),
  mk('b4', 'Белка', 'FW', 'speed', 'neon', 'bronze',
    { pac: 76, sho: 64, drb: 60, def: 52 }, null, null,
    { skin: 3, hair: 'Хвост', boots: BRONZE_BOOTS, gloves: 0x9aa0a8 }),
  mk('b5', 'Юрок', 'FW', 'tech', 'port', 'bronze',
    { pac: 68, sho: 68, drb: 72, def: 60 }, null, null,
    { skin: 2, hair: 'Кудри', boots: BRONZE_BOOTS, gloves: 0x9aa0a8 }),
  mk('b6', 'Чижик', 'FW', 'speed', 'industrial', 'bronze',
    { pac: 74, sho: 62, drb: 64, def: 60 }, null, null,
    { skin: 5, hair: 'Дреды', boots: BRONZE_BOOTS, gloves: 0x9aa0a8 }),

  // ---------------- SILVER (OVR 71-77, passive bonus) ----------------
  mk('s1', 'Молот', 'GK', 'tech', 'neon', 'silver',
    { pac: 62, sho: 58, drb: 66, def: 98 }, null, 'Реакция вратаря +8% на удар с подкруткой',
    { skin: 1, hair: 'Короткая', boots: SILVER_BOOTS, gloves: 0x4bd6ff }),
  mk('s2', 'Буран', 'DF', 'power', 'port', 'silver',
    { pac: 68, sho: 62, drb: 68, def: 94 }, null, 'Отбор корпусом: сопротивление толчкам +12%',
    { skin: 6, hair: 'Бритая', boots: SILVER_BOOTS, gloves: 0x9aa0a8 }),
  mk('s3', 'Клещ', 'DF', 'speed', 'center', 'silver',
    { pac: 80, sho: 60, drb: 76, def: 84 }, null, 'Рывок в отбор: восстановление подката -10%',
    { skin: 3, hair: 'Ежик', boots: SILVER_BOOTS, gloves: 0x9aa0a8 }),
  mk('s4', 'Штрих', 'FW', 'tech', 'industrial', 'silver',
    { pac: 76, sho: 74, drb: 76, def: 70 }, null, 'Первое касание: гашение мяча +10%',
    { skin: 2, hair: 'Кудри', boots: SILVER_BOOTS, gloves: 0x9aa0a8 }),
  mk('s5', 'Вихрь', 'FW', 'speed', 'port', 'silver',
    { pac: 86, sho: 78, drb: 76, def: 68 }, null, 'Спринт: расход стамины -8%',
    { skin: 4, hair: 'Хвост', boots: SILVER_BOOTS, gloves: 0x9aa0a8 }),
  mk('s6', 'Гранит', 'FW', 'power', 'neon', 'silver',
    { pac: 74, sho: 78, drb: 66, def: 70 }, null, 'Удар в упор: сила выстрела +6%',
    { skin: 5, hair: 'Дреды', boots: SILVER_BOOTS, gloves: 0x9aa0a8 }),

  // ---------------- GOLD (OVR 79-84, base ult) ----------------
  mk('g1', 'Титан', 'GK', 'tech', 'port', 'gold',
    { pac: 74, sho: 65, drb: 79, def: 99 }, 'wall', null,
    { skin: 1, hair: 'Короткая', boots: GOLD_BOOTS, gloves: 0xffc83d }),
  mk('g2', 'Бетон', 'DF', 'power', 'industrial', 'gold',
    { pac: 78, sho: 70, drb: 78, def: 99 }, 'wall', null,
    { skin: 6, hair: 'Бритая', boots: GOLD_BOOTS, gloves: 0x9aa0a8 }),
  mk('g3', 'Маэстро', 'FW', 'tech', 'center', 'gold',
    { pac: 84, sho: 86, drb: 88, def: 74 }, 'finesse', null,
    { skin: 2, hair: 'Кудри', boots: GOLD_BOOTS, gloves: 0x9aa0a8 }),
  mk('g4', 'Стрела', 'FW', 'speed', 'neon', 'gold',
    { pac: 92, sho: 82, drb: 88, def: 74 }, 'phantom', null,
    { skin: 3, hair: 'Хвост', boots: GOLD_BOOTS, gloves: 0x9aa0a8 }),
  mk('g5', 'Танк', 'FW', 'power', 'port', 'gold',
    { pac: 84, sho: 86, drb: 78, def: 72 }, 'cannon', null,
    { skin: 4, hair: 'Ежик', boots: GOLD_BOOTS, gloves: 0x9aa0a8 }),

  // ---------------- ELITE (OVR 86-90, enhanced ult) ----------------
  mk('e1', 'Гром', 'GK', 'power', 'port', 'elite',
    { pac: 82, sho: 76, drb: 86, def: 99 }, 'wall',
    'Усиленная ульта: «Стена» +25% радиуса и длительности',
    { skin: 1, hair: 'Бритая', boots: ELITE_BOOTS, gloves: 0x9a7bff }),
  mk('e2', 'Бастион', 'DF', 'power', 'center', 'elite',
    { pac: 86, sho: 80, drb: 88, def: 99 }, 'wall',
    'Усиленная ульта: «Стена» +25% радиуса и длительности',
    { skin: 5, hair: 'Бритая', boots: ELITE_BOOTS, gloves: 0x9a7bff }),
  mk('e3', 'Импульс', 'FW', 'tech', 'neon', 'elite',
    { pac: 90, sho: 92, drb: 94, def: 80 }, 'finesse',
    'Усиленная ульта: «Сухой лист» — Магнус x1.25, шлейф ярче',
    { skin: 3, hair: 'Кудри', boots: ELITE_BOOTS, gloves: 0x9aa0a8 }),
  mk('e4', 'Мираж', 'FW', 'speed', 'industrial', 'elite',
    { pac: 96, sho: 86, drb: 90, def: 76 }, 'phantom',
    'Усиленная ульта: «Фантом» +0.6 с и +8% скорости',
    { skin: 6, hair: 'Дреды', boots: ELITE_BOOTS, gloves: 0x9aa0a8 }),

  // ---------------- ICON (OVR 93-97, aura, x2 chemistry) ----------------
  mk('i1', 'Архитектор', 'FW', 'tech', 'center', 'icon',
    { pac: 94, sho: 96, drb: 97, def: 93 }, 'finesse',
    'Легенда: удар с подкруткой не теряет точность на дистанции',
    { skin: 2, hair: 'Кудри', boots: ICON_BOOTS, gloves: 0x9aa0a8 }, true),
  mk('i2', 'Комета', 'DF', 'speed', 'neon', 'icon',
    { pac: 99, sho: 96, drb: 98, def: 95 }, 'wall',
    'Легенда: перехват в рывке +15% радиуса',
    { skin: 4, hair: 'Хвост', boots: ICON_BOOTS, gloves: 0xffe08a }, true),
  mk('i3', 'Барон', 'GK', 'power', 'port', 'icon',
    { pac: 91, sho: 89, drb: 93, def: 99 }, 'wall',
    'Легенда: «Стена» отражает удар обратно в атаку',
    { skin: 1, hair: 'Короткая', boots: ICON_BOOTS, gloves: 0xffe08a }, true),
]);

const BY_ID = new Map(ROSTER.map((p) => [p.id, p]));

/** Overall rating = rounded average of the 4 stats. */
export function overallOf(stats) {
  if (!stats) return 0;
  const s = (Number(stats.pac) || 0) + (Number(stats.sho) || 0)
    + (Number(stats.drb) || 0) + (Number(stats.def) || 0);
  return Math.round(s / 4);
}

export function getPlayerOvr(id) {
  const p = BY_ID.get(id);
  return p ? overallOf(p.stats) : 0;
}

export function getPlayerById(id) {
  return BY_ID.get(id) || null;
}

export function getRosterByRarity(rarity) {
  return ROSTER.filter((p) => p.rarity === rarity);
}

export function getRosterByRole(role) {
  return ROSTER.filter((p) => p.role === role);
}
