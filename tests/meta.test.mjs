// Meta-layer test suite (node tests/meta.test.mjs). Pure modules only — no DOM/three.
import assert from 'node:assert/strict';
import { makeRng } from '../src/core/math.js';
import { ARENAS } from '../src/core/constants.js';
import { ROSTER, RARITIES, getPlayerById, getRosterByRarity, overallOf } from '../src/meta/rosterData.js';
import { TEAM_PERKS, computeSquad } from '../src/meta/chemistry.js';
import {
  XP_PER_LEVEL, LEVEL_MAX, addXp, duplicateToShards, maxLevelFor,
  QUESTS, createQuests, updateQuests, DIVISIONS, getDivision, matchReward,
} from '../src/meta/progression.js';
import { BOXES, getBox, openBox, defaultGachaState } from '../src/meta/gachaBoxes.js';
import { encodeGhost, decodeGhost } from '../src/meta/ghostPvp.js';
import {
  createSaveProfile, loadSave, saveProfile, exportSave, importSave, resetProgress,
} from '../src/meta/saveManager.js';
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
// ---------------- Roster ----------------
test('roster: 24 unique players, rarity counts 6/6/5/4/3', () => {
  assert.equal(ROSTER.length, 24);
  assert.equal(new Set(ROSTER.map((p) => p.id)).size, 24);
  assert.equal(new Set(ROSTER.map((p) => p.name)).size, 24);
  const expected = { bronze: 6, silver: 6, gold: 5, elite: 4, icon: 3 };
  for (const r of RARITIES) assert.equal(getRosterByRarity(r.id).length, expected[r.id], r.id);
  assert.equal(RARITIES.length, 5);
});
test('roster: OVR inside rarity range and fields are valid', () => {
  for (const p of ROSTER) {
    const meta = RARITIES.find((r) => r.id === p.rarity);
    const ovr = overallOf(p.stats);
    assert.ok(ovr >= meta.minOvr && ovr <= meta.maxOvr, `${p.id} ${p.name} ovr ${ovr}`);
    for (const k of ['pac', 'sho', 'drb', 'def']) {
      assert.ok(Number.isFinite(p.stats[k]) && p.stats[k] > 0 && p.stats[k] <= 99, `${p.id} ${k}`);
    }
    assert.ok(['GK', 'DF', 'FW'].includes(p.role));
    assert.ok(['tech', 'power', 'speed'].includes(p.style));
    assert.ok(['port', 'center', 'industrial', 'neon'].includes(p.district));
    assert.ok(Number.isFinite(p.look.skin) && typeof p.look.hair === 'string');
    assert.ok(Number.isFinite(p.look.boots) && Number.isFinite(p.look.gloves));
  }
});
test('roster: every rarity has GK/DF/FW and total GK >= 4', () => {
  for (const r of RARITIES) {
    const roles = new Set(getRosterByRarity(r.id).map((p) => p.role));
    assert.ok(roles.has('GK') && roles.has('DF') && roles.has('FW'), `${r.id}: ${[...roles]}`);
  }
  assert.ok(ROSTER.filter((p) => p.role === 'GK').length >= 4);
});
test('roster: ults and passives follow rarity rules', () => {
  for (const p of ROSTER) {
    if (p.rarity === 'bronze') assert.equal(p.ult, null, p.id);
    if (p.rarity === 'silver') {
      assert.equal(p.ult, null, p.id);
      assert.ok(typeof p.passive === 'string' && p.passive.length > 0);
    }
    if (['gold', 'elite', 'icon'].includes(p.rarity)) {
      const expectedUlt = (p.role === 'GK' || p.role === 'DF')
        ? 'wall' : { tech: 'finesse', power: 'cannon', speed: 'phantom' }[p.style];
      assert.equal(p.ult, expectedUlt, `${p.id} ult`);
      assert.ok(['finesse', 'cannon', 'phantom', 'wall'].includes(p.ult));
    }
    assert.equal(p.aura, p.rarity === 'icon', p.id);
  }
  for (const p of getRosterByRarity('elite')) {
    assert.ok(typeof p.passive === 'string' && /Усиленная ульта/.test(p.passive), p.id);
  }
  assert.equal(getPlayerById('nope'), null);
  assert.equal(getPlayerById('b1').name, 'Кирпич');
});
// ---------------- Chemistry ----------------
test('chemistry: 2 same style give +3, no perk', () => {
  const res = computeSquad([{ playerId: 'g3' }, { playerId: 's4' }]); // both tech FW
  assert.equal(res.perks.length, 0);
  const fw = res.adjusted.find((a) => a.playerId === 'g3');
  assert.equal(fw.chemBonus, 3);
  assert.equal(fw.stats.sho, getPlayerById('g3').stats.sho + 3);
  assert.equal(fw.stats.drb, getPlayerById('g3').stats.drb + 3);
  assert.equal(fw.stats.pac, getPlayerById('g3').stats.pac);
  assert.equal(res.links.byStyle.tech, 2);
});
test('chemistry: 3 same style give +7 and team perk', () => {
  const ids = ROSTER.filter((p) => p.style === 'tech').slice(0, 3).map((p) => p.id);
  const res = computeSquad(ids.map((playerId) => ({ playerId })));
  assert.ok(res.links.byStyle.tech >= 3);
  assert.equal(res.perks.length, 1);
  assert.equal(res.perks[0].name, TEAM_PERKS.tech.name);
  for (const a of res.adjusted) assert.equal(a.chemBonus, 7);
  assert.ok(res.chemistry >= 50 && res.chemistry <= 100);
});
test('chemistry: team perks have Russian names and descriptions', () => {
  assert.equal(TEAM_PERKS.tech.name, 'Тики-така');
  assert.equal(TEAM_PERKS.speed.name, 'Уличный прессинг');
  assert.equal(TEAM_PERKS.power.name, 'Железная клетка');
  for (const k of ['tech', 'speed', 'power']) assert.ok(TEAM_PERKS[k].id && TEAM_PERKS[k].desc);
});
test('chemistry: icon counts x2 to links; chemistry monotone', () => {
  const res = computeSquad([{ playerId: 'i1' }, { playerId: 'g3' }]); // tech: 2+1=3
  assert.equal(res.links.byStyle.tech, 3);
  assert.equal(res.perks.length, 1);
  assert.equal(res.adjusted.find((a) => a.playerId === 'g3').chemBonus, 7);
  const low = computeSquad([{ playerId: 'b1' }, { playerId: 'b2' }, { playerId: 'b3' }]);
  const high = computeSquad([
    { playerId: 'i1' }, { playerId: 'i2' }, { playerId: 'i3' }, { playerId: 'e1' }, { playerId: 'e2' },
  ]);
  assert.ok(high.chemistry >= low.chemistry);
  assert.ok(high.chemistry >= 0 && high.chemistry <= 100);
  assert.ok(Number.isFinite(high.teamOvr) && Number.isFinite(high.baseOvr));
});
test('chemistry: empty/invalid entries are safe (no NaN)', () => {
  const empty = computeSquad([]);
  assert.equal(empty.teamOvr, 0);
  assert.equal(empty.baseOvr, 0);
  assert.equal(empty.chemistry, 0);
  assert.equal(empty.adjusted.length, 0);
  assert.equal(empty.perks.length, 0);
  for (const v of Object.values(empty.links.byStyle)) assert.equal(v, 0);
  for (const v of Object.values(empty.links.byDistrict)) assert.equal(v, 0);
  const bad = computeSquad([null, { playerId: 'ghost' }, {}, { playerId: 'b1' }]);
  assert.equal(bad.adjusted.length, 1);
  assert.equal(bad.adjusted[0].playerId, 'b1');
});
// ---------------- Progression ----------------
test('progression: XP curve starts at 20 and grows', () => {
  assert.equal(XP_PER_LEVEL(1), 20);
  for (let l = 1; l < LEVEL_MAX; l++) assert.ok(XP_PER_LEVEL(l + 1) > XP_PER_LEVEL(l), `lvl ${l}`);
  assert.equal(LEVEL_MAX, 20);
});
test('progression: addXp levels up and keeps remainder', () => {
  const start = { level: 1, xp: 0, shards: 0, coins: 100, crystals: 5 };
  let p = addXp(start, 20);
  assert.equal(p.level, 2);
  assert.equal(p.xp, 0);
  assert.equal(p.coins, 100);
  p = addXp(p, 5);
  assert.equal(p.level, 2);
  assert.equal(p.xp, 5);
  p = addXp(p, XP_PER_LEVEL(2) + 3);
  assert.equal(p.level, 3);
  assert.equal(p.xp, 8); // 5 leftover + 3
  assert.equal(start.xp, 0, 'input not mutated');
});
test('progression: duplicates convert to rarity shards', () => {
  assert.equal(duplicateToShards('bronze'), 1);
  assert.equal(duplicateToShards('silver'), 2);
  assert.equal(duplicateToShards('gold'), 4);
  assert.equal(duplicateToShards('elite'), 8);
  assert.equal(duplicateToShards('icon'), 15);
  assert.equal(duplicateToShards('unknown'), 1);
});
test('progression: level cap 20, raised to 25 with >=10 rank shards', () => {
  assert.equal(maxLevelFor(0), 20);
  assert.equal(maxLevelFor(9), 20);
  assert.equal(maxLevelFor(10), 25);
  let p = addXp({ level: 1, xp: 0, shards: 0, coins: 0, crystals: 0 }, 100000);
  assert.equal(p.level, 20);
  assert.equal(p.xp, 0);
  p = addXp({ level: 20, xp: 0, shards: 10, coins: 0, crystals: 0 }, 100000);
  assert.equal(p.level, 25);
  p = addXp({ level: 24, xp: 0, shards: 15, coins: 0, crystals: 0 }, XP_PER_LEVEL(24));
  assert.equal(p.level, 25);
});
test('quests: 6 quests with rewards, updateQuests progresses and caps', () => {
  assert.equal(QUESTS.length, 6);
  for (const q of QUESTS) {
    assert.ok(q.id && q.name && q.desc);
    assert.ok(q.target > 0);
    assert.ok(q.reward.coins >= 0 && q.reward.crystals >= 0);
  }
  let quests = createQuests();
  const before = quests.find((q) => q.id === 'wins').progress;
  quests = updateQuests(quests, { type: 'wins', amount: 1 });
  quests = updateQuests(quests, { type: 'wins', amount: 1 });
  assert.equal(quests.find((q) => q.id === 'wins').progress, 2);
  assert.equal(quests.find((q) => q.id === 'wins').done, false);
  quests = updateQuests(quests, { type: 'wins', amount: 99 });
  const q = quests.find((x) => x.id === 'wins');
  assert.equal(q.progress, q.target);
  assert.equal(q.done, true);
  assert.deepEqual(updateQuests(quests, { type: 'nope', amount: 5 }), quests);
  assert.equal(before, 0);
});
test('divisions: 5 divisions with valid arenas and boss cards', () => {
  assert.equal(DIVISIONS.length, 5);
  const arenaIds = ARENAS.map((a) => a.id);
  assert.deepEqual(DIVISIONS.map((d) => d.arenaId), ['asphalt', 'rooftop', 'port', 'neon', 'champions']);
  for (const d of DIVISIONS) {
    assert.ok(arenaIds.includes(d.arenaId), d.id);
    assert.equal(d.matches, 3);
    assert.ok(d.bossName && d.bossOvr > 0);
    assert.ok(d.rewardCoins > 0 && d.rewardCrystals >= 0);
    assert.ok(getPlayerById(d.playerCardId), `card ${d.playerCardId}`);
  }
  assert.equal(getDivision(0).id, 'd1');
  assert.equal(getDivision('d5').arenaId, 'champions');
  assert.equal(getDivision(999).id, 'd5');
});
test('rewards: matchReward returns finite numbers and win > loss', () => {
  for (const mode of ['league', 'blitz', 'challenge', 'ghost', 'weird']) {
    const win = matchReward({ win: true, goals: 3, mode });
    const loss = matchReward({ win: false, goals: 1, mode });
    for (const r of [win, loss]) {
      for (const k of ['coins', 'xp', 'crystals', 'boxCredits']) {
        assert.ok(Number.isFinite(r[k]) && r[k] >= 0, `${mode} ${k}`);
      }
    }
    assert.ok(win.coins > loss.coins);
    assert.ok(win.xp > loss.xp);
  }
  const empty = matchReward({});
  assert.ok(Number.isFinite(empty.coins) && empty.boxCredits === 0);
  const more = matchReward({ win: true, goals: 5, mode: 'league' });
  const less = matchReward({ win: true, goals: 1, mode: 'league' });
  assert.ok(more.coins > less.coins);
});
// ---------------- Gacha ----------------
test('gacha: 4 boxes with valid price, pool sums and pity', () => {
  assert.equal(BOXES.length, 4);
  assert.deepEqual(BOXES.map((b) => b.id), ['street', 'district', 'neon', 'position']);
  for (const b of BOXES) {
    assert.ok(b.name && b.desc);
    const sum = Object.values(b.pool).reduce((a, v) => a + v, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9, `${b.id} pool sum ${sum}`);
    for (const v of Object.values(b.pool)) assert.ok(v >= 0 && v <= 1);
    assert.equal(getBox(b.id), b);
  }
  assert.deepEqual(BOXES[0].price, {});
  assert.equal(BOXES[0].cooldownMs, 4 * 60 * 60 * 1000);
  assert.equal(BOXES[1].price.coins, 1200);
  assert.equal(BOXES[2].price.crystals, 150);
  assert.equal(BOXES[3].price.coins, 1800);
  assert.equal(BOXES[0].pity.silver, 5);
  assert.equal(BOXES[1].pity.gold, 10);
  assert.equal(BOXES[2].pity.elite, 10);
  assert.equal(BOXES[2].pity.icon, 40);
  assert.equal(getBox('nope'), null);
});
function simulate(boxId, n, seed, opts = {}) {
  const rng = makeRng(seed);
  let state = defaultGachaState();
  const results = [];
  for (let i = 0; i < n; i++) {
    const res = openBox(boxId, state, rng, opts);
    state = res.boxState;
    results.push(res);
  }
  return results;
}
test('gacha street: 1000 opens, silver guaranteed by 5th, no NaN', () => {
  const results = simulate('street', 1000, 12345);
  let bronzeStreak = 0;
  for (const r of results) {
    assert.ok(['bronze', 'silver', 'gold'].includes(r.rarity), r.rarity);
    assert.ok(r.playerId && getPlayerById(r.playerId));
    assert.equal(getPlayerById(r.playerId).rarity, r.rarity);
    assert.ok(Number.isFinite(r.shards) && r.shards >= 0);
    assert.ok(Number.isFinite(r.boxState.opened));
    if (r.rarity === 'bronze') bronzeStreak++;
    else bronzeStreak = 0;
    assert.ok(bronzeStreak <= 4, `bronze streak ${bronzeStreak}`);
    assert.ok(r.boxState.counters.street < 5);
  }
  assert.ok(results.filter((r) => r.rarity === 'silver').length > 50);
});
test('gacha district: 1000 opens, gold guaranteed by 10th', () => {
  const results = simulate('district', 1000, 777, { owned: new Set() });
  let lowStreak = 0;
  for (const r of results) {
    assert.ok(['silver', 'gold', 'elite'].includes(r.rarity), r.rarity);
    assert.ok(r.boxState.counters.district < 10);
    if (r.rarity === 'silver') lowStreak++;
    else lowStreak = 0;
    assert.ok(lowStreak <= 9, `silver streak ${lowStreak}`);
    assert.equal(r.duplicate, false);
    assert.equal(r.shards, 0);
  }
});
test('gacha neon: 1000 opens, elite <=10, icons ~1/40, pool sane', () => {
  const results = simulate('neon', 1000, 2024);
  let noEliteStreak = 0;
  let noIconStreak = 0;
  let icons = 0;
  for (const r of results) {
    assert.ok(['gold', 'elite', 'icon'].includes(r.rarity), r.rarity);
    assert.ok(r.boxState.counters.neon < 40);
    if (r.rarity === 'gold') noEliteStreak++;
    else noEliteStreak = 0;
    assert.ok(noEliteStreak <= 9, `no elite streak ${noEliteStreak}`);
    if (r.rarity === 'icon') { icons++; noIconStreak = 0; } else noIconStreak++;
    assert.ok(noIconStreak <= 40, `no icon streak ${noIconStreak}`);
  }
  assert.ok(icons >= 20, `too few icons: ${icons}`);
  assert.ok(icons <= 30, `too many icons: ${icons}`);
});
test('gacha: duplicates convert to shards; owned array and determinism', () => {
  const allIds = ROSTER.map((p) => p.id);
  for (const r of simulate('neon', 300, 99, { owned: allIds })) {
    assert.equal(r.duplicate, true);
    assert.equal(r.shards, duplicateToShards(r.rarity));
    assert.ok(r.shards > 0);
  }
  const a = simulate('street', 50, 555);
  const b = simulate('street', 50, 555);
  assert.deepEqual(a.map((r) => r.playerId), b.map((r) => r.playerId));
  assert.deepEqual(a.map((r) => r.rarity), b.map((r) => r.rarity));
});
test('gacha position: respects role; undefined state works', () => {
  for (const role of ['GK', 'DF', 'FW']) {
    for (const r of simulate('position', 200, 42, { position: role })) {
      assert.equal(getPlayerById(r.playerId).role, role, `${role} got ${r.playerId}`);
    }
  }
  const noState = openBox('street', undefined, makeRng(1));
  assert.ok(noState.playerId);
  assert.equal(noState.boxId, 'street');
  assert.equal(noState.boxState.opened, 1);
  assert.ok(Number.isFinite(noState.boxState.counters.street));
});
// ---------------- Ghost PvP ----------------
test('ghost: encode/decode roundtrip 1:1 and short string', () => {
  const src = {
    name: 'Команда двора',
    tactic: 'press',
    squad: [
      { playerId: 'i1', level: 20, shards: 5 },
      { playerId: 'e2', level: 12, shards: 10 },
      { playerId: 'g4', level: 7, shards: 0 },
      { playerId: 's1', level: 3, shards: 1 },
      { playerId: 'b2', level: 1, shards: 0 },
    ],
  };
  const code = encodeGhost(src);
  assert.ok(code.startsWith('SFC-'));
  assert.ok(code.length < 300, `code length ${code.length}`);
  const dec = decodeGhost(code);
  assert.equal(dec.ok, true);
  assert.equal(dec.error, null);
  assert.equal(dec.data.name, src.name);
  assert.equal(dec.data.tactic, src.tactic);
  assert.deepEqual(dec.data.squad, src.squad);
  assert.equal(dec.data.version, 1);
});
test('ghost: broken/empty/tampered strings fail without throwing', () => {
  const code = encodeGhost({
    name: 'Тест', tactic: 'counter', squad: [{ playerId: 'g3', level: 5, shards: 2 }],
  });
  assert.equal(decodeGhost(code).ok, true);
  const cases = [
    '', 'garbage', 'SFC-', 'SFC-abc', 'SFC-abc.', 'SFC-.abc',
    code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'),
    code.replace('SFC-', 'SFC-!'), null, undefined, 42, {},
  ];
  for (const c of cases) {
    const r = decodeGhost(c);
    assert.equal(r.ok, false, `should fail: ${String(c)}`);
    assert.equal(r.data, null);
    assert.equal(typeof r.error, 'string');
  }
  const idx = 5;
  const tampered = code.slice(0, idx) + (code[idx] === 'A' ? 'B' : 'A') + code.slice(idx + 1);
  assert.equal(decodeGhost(tampered).ok, false);
});
// ---------------- Save manager (Node / memory) ----------------
test('save: createSaveProfile has full default shape', () => {
  const p = createSaveProfile();
  for (const key of ['coins', 'crystals', 'owned', 'squad', 'gachaState', 'quests', 'division', 'settings', 'glbWorkshop']) {
    assert.ok(key in p, `missing ${key}`);
  }
  assert.ok(Array.isArray(p.owned) && p.owned.length >= 3);
  for (const o of p.owned) {
    for (const k of ['playerId', 'level', 'xp', 'shards', 'count']) assert.ok(k in o, k);
  }
  for (const k of ['gk', 'df', 'fw', 'bench']) assert.ok(k in p.squad, k);
  assert.ok(Array.isArray(p.squad.bench));
  assert.equal(p.quests.length, 6);
  assert.equal(p.settings.graphics, 'ultra');
  assert.equal(p.settings.bloom, true);
  assert.equal(p.settings.vibration, true);
  assert.equal(p.settings.leftHanded, false);
  assert.equal(p.settings.stickSize, 1);
  assert.deepEqual(p.settings.hudLayout, {});
  assert.ok(p.gachaState.counters && typeof p.gachaState.opened === 'number');
  assert.equal(p.division.index, 0);
});
test('save: exportSave/importSave roundtrip and broken strings', () => {
  const p = createSaveProfile();
  p.coins = 777;
  p.gachaState.opened = 12;
  p.settings.graphics = 'eco';
  const str = exportSave(p);
  assert.equal(typeof str, 'string');
  assert.ok(str.startsWith('SFC-SAVE1.'));
  const res = importSave(str);
  assert.equal(res.ok, true);
  assert.equal(res.error, null);
  assert.deepEqual(res.profile, p);
  for (const bad of ['', 'nope', 'SFC-SAVE1.', 'SFC-SAVE1.xxx', str.slice(0, -2), null, 123]) {
    const r = importSave(bad);
    assert.equal(r.ok, false, `should fail: ${String(bad)}`);
    assert.equal(r.profile, null);
    assert.equal(typeof r.error, 'string');
  }
  const tampered = str.slice(0, 15) + (str[15] === 'A' ? 'B' : 'A') + str.slice(16);
  assert.equal(importSave(tampered).ok, false);
});
test('save: save/load/reset work in node (memory fallback)', async () => {
  const fresh = createSaveProfile();
  assert.equal(await saveProfile(fresh), true);
  const loaded = await loadSave();
  assert.ok(loaded);
  assert.equal(loaded.coins, fresh.coins);
  assert.equal(loaded.owned.length, fresh.owned.length);
  loaded.coins = 9999;
  await saveProfile(loaded);
  assert.equal((await loadSave()).coins, 9999);
  const reset = await resetProgress();
  assert.equal(reset.coins, fresh.coins);
  const afterReset = await loadSave();
  assert.equal(afterReset.coins, fresh.coins);
  assert.equal(afterReset.gachaState.opened, 0);
});
// ---------------- Runner ----------------
let passed = 0;
let failed = 0;
for (const t of tests) {
  try {
    await t.fn();
    passed++;
    console.log('  ok  ' + t.name);
  } catch (e) {
    failed++;
    console.log('FAIL  ' + t.name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n      ') : e));
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
