// M2 AI tests: field AI, keeper, boss profiles. Executed via `node tests/sim.test.mjs`.
import assert from 'node:assert/strict';
import { test } from './harness.mjs';
import { PITCH, BALL } from '../src/core/constants.js';
import { createMatch, stepMatch, drainEvents } from '../src/core/matchEngine.js';
import { createFieldAI } from '../src/ai/aiField.js';
import { keeperArcSpot, createKeeperAI } from '../src/ai/aiKeeper.js';
import { BOSS_PROFILES, getBossProfile, applyBossProfile, HUMAN_TEAM_PROFILE, TACTICS, difficultyProfile } from '../src/ai/bossProfiles.js';
const dt = 1 / 120;

function makeAIMatch(seed = 1, division = 0, opts = {}) {
  const ai = createFieldAI({ profiles: [HUMAN_TEAM_PROFILE, getBossProfile(division)], seed });
  const m = createMatch({ duration: 30, arena: 'asphalt', ai, ...opts });
  return { ai, m };
}

test('AI 3v3 30s headless: no NaN, everyone stays on the pitch, the game is alive', () => {
  const { m } = makeAIMatch(3, 2);
  const seen = { pass: 0, shot: 0, tackle: 0, keeper: 0, goal: 0, finta: 0 };
  for (let i = 0; i < 60 * 60; i++) {
    stepMatch(m, 1 / 60, {});
    for (const e of drainEvents(m)) {
      if (e.type === 'tackleStart') seen.tackle++;
      else if (e.type in seen) seen[e.type]++;
    }
    for (const p of m.players) {
      assert.ok(Number.isFinite(p.pos.x) && Number.isFinite(p.pos.z) && Number.isFinite(p.pos.y), `NaN on player ${p.id}`);
      assert.ok(Math.abs(p.pos.x) <= PITCH.halfX + 0.5, `player ${p.id} left the pitch x=${p.pos.x}`);
      assert.ok(Math.abs(p.pos.z) <= PITCH.halfZ + 0.5, `player ${p.id} left the pitch z=${p.pos.z}`);
    }
    assert.ok(Number.isFinite(m.ball.pos.x) && Number.isFinite(m.ball.vel.y), 'ball NaN');
  }
  assert.ok(seen.pass > 3, 'AI never passed: ' + JSON.stringify(seen));
  assert.ok(seen.tackle > 0, 'AI never tackled');
  assert.ok(seen.shot > 0, 'AI never shot');
});

test('AI does not get stuck in corners: nobody camps a corner for 10 s', () => {
  const { m } = makeAIMatch(7, 1);
  const camp = new Map();
  for (let i = 0; i < 60 * 30; i++) {
    stepMatch(m, 1 / 60, {});
    drainEvents(m);
    for (const p of m.players) {
      const corner = Math.abs(p.pos.x) > PITCH.halfX - 1.2 && Math.abs(p.pos.z) > PITCH.halfZ - 1.2;
      if (!corner || p.isGK) { camp.set(p.id, 0); continue; }
      const t = (camp.get(p.id) || 0) + 1 / 60;
      camp.set(p.id, t);
      assert.ok(t < 10, `player ${p.id} stuck in a corner for ${t.toFixed(1)} s`);
    }
  }
});

test('AI keeper steps out on the arc between ball and posts (1.3-3.0 m)', () => {
  const { m } = makeAIMatch(1, 0);
  m.phase = 'play';
  const gk = m.players[0];
  m.ball.pos.x = -6; m.ball.pos.z = 5; m.ball.pos.y = 0.22;
  m.ball.vel.x = 0; m.ball.vel.z = 0;
  const spot = keeperArcSpot(m, gk);
  const off = Math.abs(spot.x - (-PITCH.halfX));
  assert.ok(off >= 1.29 && off <= 3.01, 'arc distance off the line: ' + off);
  assert.ok(spot.z > 0 && spot.z < 2.5, 'keeper should cover the ball side: ' + spot.z);
});

test('AI keeper reacts honestly and saves a slow shot on goal', () => {
  const { ai, m } = makeAIMatch(1, 0);
  m.phase = 'play';
  const gk = m.players[0];
  gk.pos.x = -PITCH.halfX + 0.8; gk.pos.z = 0;
  m.ball.pos.x = -9; m.ball.pos.z = 1.4; m.ball.pos.y = 0.25;
  m.ball.vel.x = -15; m.ball.vel.z = 0; m.ball.vel.y = 0;
  m.ball.omega.x = m.ball.omega.y = m.ball.omega.z = 0;
  m.ball.lastTouch = { team: 1, playerId: 4, at: m.time };
  let saved = null;
  for (let i = 0; i < 120 && !saved; i++) {
    stepMatch(m, 1 / 120, {});
    for (const e of drainEvents(m)) if (e.type === 'keeper') saved = e;
  }
  assert.ok(saved, 'keeper never touched the ball; gk z=' + gk.pos.z.toFixed(2));
  assert.ok(Math.abs(gk.pos.z) > 0.25, 'keeper did not move at all: ' + gk.pos.z);
  void ai;
});

test('AI keeper rushes out of the goal in a 1v1', () => {
  const { m } = makeAIMatch(2, 0);
  m.phase = 'play';
  const gk = m.players[0];
  const opp = m.players[5];
  gk.pos.x = -PITCH.halfX + 1.0; gk.pos.z = 0;
  opp.pos.x = -PITCH.halfX + 4.2; opp.pos.z = 1.0;
  for (const p of m.players) if (p.team === 0 && !p.isGK) { p.pos.x = 6; p.pos.z = 0; }
  m.ball.pos.x = opp.pos.x - 0.5; m.ball.pos.z = opp.pos.z; m.ball.pos.y = 0.22;
  m.ball.vel.x = 0; m.ball.vel.z = 0;
  m.ball.lastTouch = { team: 1, playerId: opp.id, at: m.time };
  const startX = gk.pos.x;
  let advanced = false, keeperEvent = null;
  for (let i = 0; i < 60; i++) {
    stepMatch(m, 1 / 60, {});
    for (const e of drainEvents(m)) if (e.type === 'keeper') keeperEvent = e;
    if (gk.pos.x > startX + 0.4) advanced = true;
  }
  assert.ok(advanced || keeperEvent, 'keeper stayed glued to the line: ' + gk.pos.x.toFixed(2));
});

test('boss profiles: 5 bosses, 3 tactics, boosts apply without mutation', () => {
  assert.equal(BOSS_PROFILES.length, 5);
  assert.deepEqual(Object.keys(TACTICS).sort(), ['balanced', 'counter', 'press']);
  const roster = [{ id: 'x', role: 'FW', stats: { pac: 70, sho: 70, drb: 70, def: 70, ovr: 70 } }];
  const boss = difficultyProfile(1);
  const out = applyBossProfile(roster, boss);
  assert.ok(out[0].stats.pac > 70, 'boost not applied');
  assert.equal(roster[0].stats.pac, 70, 'roster was mutated');
  assert.ok(getBossProfile(4).skill > getBossProfile(0).skill, 'bosses should get harder');
  assert.ok(difficultyProfile(1).reactionMin < difficultyProfile(0).reactionMin, 'reaction must shrink with difficulty');
  const gk = [{ id: 'gk', role: 'GK', stats: { pac: 50, sho: 40, drb: 45, def: 60, ovr: 49 } }];
  assert.ok(applyBossProfile(gk, getBossProfile(4))[0].stats.def >= 88, 'boss keeper def not applied');
});

test('AI chaser selection: nearest to the ball chases, the partner supports wide', () => {
  const { ai, m } = makeAIMatch(1, 0);
  const k = createKeeperAI();
  assert.ok(k.state && typeof k.reactionMin === 'number');
  m.phase = 'play';
  const [f1, f2] = m.players.filter((p) => p.team === 1 && !p.isGK);
  f1.pos.x = 2; f1.pos.z = 0;
  f2.pos.x = 14; f2.pos.z = 4;
  m.ball.pos.x = 3; m.ball.pos.z = 0.2; m.ball.pos.y = 0.22;
  m.ball.vel.x = 0; m.ball.vel.z = 0;
  m.ball.lastTouch = { team: 0, playerId: 1, at: m.time };
  ai.update(m, 1 / 60);
  const c = ai.control(m, f1);
  assert.ok(c && Number.isFinite(c.dir.x), 'no control for chaser');
  assert.ok(Math.hypot(c.dir.x, c.dir.z) > 0.5, 'chaser has no direction');
  const ctx = ai.ctx[1];
  assert.equal(ctx.chaserId, f1.id, 'wrong chaser');
  assert.equal(ctx.supportId, f2.id, 'wrong support');
  const s = ai.control(m, f2);
  assert.ok(s && Number.isFinite(s.dir.z));
});

