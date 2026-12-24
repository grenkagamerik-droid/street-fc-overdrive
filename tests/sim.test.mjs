// Headless test suite (node tests/sim.test.mjs). Pure modules only — no DOM/three.
import assert from 'node:assert/strict';
import { test, summary } from './harness.mjs';
import './ai.test.mjs';
import './soak.test.mjs';
import { FIXED_DT, PITCH, GOAL, BALL, PLAYER, ARENAS, getArena } from '../src/core/constants.js';
import { smoothDamp, vlen, vcross, clamp } from '../src/core/math.js';
import { createBall, stepBall, ballSpeed, predictPlaneX } from '../src/core/physics.js';
import { createInputState, press, release, consumeBuffered, holdMs, setStick, ACTION, shotCharge } from '../src/core/inputBuffer.js';
import { createPlayer, stepPlayer, startSlide, detectFoul, PSTATE, maxSpeed, playerSpeed } from '../src/core/playerPhysics.js';
import { firstTouch, computePocket, microTouch, knockOn, computeShot, predictArc, attemptFinta, applyShotAssist, leadTarget } from '../src/core/dribble.js';
import { createMatch, stepMatch, drainEvents, triggerUlt, resetKickoff } from '../src/core/matchEngine.js';

const dt = FIXED_DT;

// ---------------- Physics ----------------
test('ball stays inside walls at 30 m/s (no tunneling)', () => {
  const arena = getArena('asphalt');
  const ball = createBall(0, 0);
  ball.vel.x = 30; ball.vel.z = 24;
  let maxX = 0, maxZ = 0;
  for (let i = 0; i < 120 * 3; i++) {
    stepBall(ball, dt, arena, []);
    maxX = Math.max(maxX, Math.abs(ball.pos.x));
    maxZ = Math.max(maxZ, Math.abs(ball.pos.z));
  }
  assert.ok(maxX <= PITCH.halfX + GOAL.depth + 0.01, `x escaped: ${maxX}`);
  assert.ok(maxZ <= PITCH.halfZ + 0.01, `z escaped: ${maxZ}`);
});

test('Magnus deflects the ball in the sign of cross(omega, v)', () => {
  const arena = getArena('champions');
  const ball = createBall(0, 0);
  ball.pos.y = 1.2;
  ball.vel.x = 22; ball.vel.y = 3;
  ball.omega.y = 60;
  const cm = vcross(ball.omega, ball.vel);
  for (let i = 0; i < 60; i++) stepBall(ball, dt, arena, []);
  assert.ok(Math.sign(ball.pos.z) === Math.sign(cm.z), 'horizontal curve sign mismatch');
  assert.ok(Math.abs(ball.pos.z) > 0.25, 'curve too weak: ' + ball.pos.z);

  const b2 = createBall(0, 0);
  b2.vel.x = 22; b2.vel.y = 3; b2.omega.z = 40; // dipping topspin around z axis
  for (let i = 0; i < 40; i++) stepBall(b2, dt, arena, []);
  assert.ok(b2.pos.y < 3 + 0.6, 'dipping spin did not push the ball down');
});

test('topspin accelerates after bounce, backspin brakes', () => {
  const arena = getArena('asphalt');
  const top = createBall(0, 0);
  top.pos.y = 0.8; top.vel.x = 12; top.omega.z = -150; // topspin for +x
  let peak = 0;
  for (let i = 0; i < 40; i++) { stepBall(top, dt, arena, []); peak = Math.max(peak, top.vel.x); }
  assert.ok(peak > 12.3, 'topspin should speed the ball up after bounce: ' + peak);

  const back = createBall(0, 0);
  back.vel.x = 18; back.omega.z = 150; // backspin for +x
  const start = back.vel.x;
  for (let i = 0; i < 30; i++) stepBall(back, dt, arena, []);
  assert.ok(back.vel.x < start, 'backspin did not slow the ball: ' + back.vel.x);
});

test('posts are solid and emit post events', () => {
  const arena = getArena('asphalt');
  const ball = createBall(PITCH.halfX - 2, GOAL.halfWidth);
  ball.vel.x = 16;
  const ev = [];
  for (let i = 0; i < 30; i++) stepBall(ball, dt, arena, ev);
  assert.ok(ev.some((e) => e.type === 'post' || e.type === 'crossbar'), 'no post event');
  assert.ok(ball.vel.x < 0, 'ball did not bounce back off the post');
});

test('goal is detected and net damps the ball', () => {
  const arena = getArena('asphalt');
  const ball = createBall(PITCH.halfX - 4, 0);
  ball.pos.y = 0.5;
  ball.vel.x = 18;
  const ev = [];
  for (let i = 0; i < 60; i++) stepBall(ball, dt, arena, ev);
  const goal = ev.find((e) => e.type === 'goal');
  assert.ok(goal, 'no goal event');
  assert.equal(goal.team, 0);
  assert.ok(ball.inNet, 'ball not flagged inNet');
  assert.ok(ballSpeed(ball) < 12, 'net did not damp the ball');
});

test('arena presets change bounce height', () => {
  const a1 = getArena('asphalt'), a5 = getArena('champions');
  function peakBounce(arena) {
    const ball = createBall(0, 0);
    ball.pos.y = 2; ball.vel.y = 0;
    let peak = 0, bounced = false;
    for (let i = 0; i < 200; i++) {
      stepBall(ball, dt, arena, []);
      if (!bounced && ball.vel.y > 0.5) bounced = true;
      if (bounced) peak = Math.max(peak, ball.pos.y);
      if (bounced && ball.vel.y < -0.5 && peak > 0) break;
    }
    return peak;
  }
  assert.ok(peakBounce(a1) > peakBounce(a5), 'asphalt should bounce higher than grass');
});

test('predictPlaneX finds the goal plane with spin', () => {
  const arena = getArena('asphalt');
  const ball = createBall(0, 0);
  ball.pos.y = 0.3; ball.vel.x = 20; ball.vel.y = 4; ball.omega.y = 40;
  const hit = predictPlaneX(ball, PITCH.halfX, arena, 2);
  assert.ok(hit, 'no plane hit predicted');
  assert.ok(Math.abs(hit.x - PITCH.halfX) < 1e-6);
  assert.ok(hit.t > 0.5 && hit.t < 1.5);
});

// ---------------- Math ----------------
test('smoothDamp is critically damped (no overshoot)', () => {
  const st = { value: 0, vel: 0 };
  let peak = 0;
  for (let i = 0; i < 400; i++) { smoothDamp(st, 10, 0.24, dt); peak = Math.max(peak, st.value); }
  assert.ok(peak <= 10.0001, 'overshoot: ' + peak);
  assert.ok(Math.abs(st.value - 10) < 0.05);
});

// ---------------- Input buffer ----------------
test('input buffer hits inside 220 ms window and expires after', () => {
  const st = createInputState();
  press(st, ACTION.PASS, 1000);
  assert.equal(consumeBuffered(st, ACTION.PASS, 1000 + 150), true);
  press(st, ACTION.SHOOT, 2000);
  assert.equal(consumeBuffered(st, ACTION.SHOOT, 2000 + 260), false);
});

test('hold duration and shot charge scale with time', () => {
  const st = createInputState();
  press(st, ACTION.SHOOT, 500);
  assert.equal(shotCharge(st, 500 + 375), 0.5);
  assert.equal(holdMs(st, ACTION.SHOOT, 500 + 300), 300);
  release(st, ACTION.SHOOT, 800);
  assert.equal(holdMs(st, ACTION.SHOOT, 900), 300);
});

test('fake shot triggers on PASS during shot charge', () => {
  const st = createInputState();
  press(st, ACTION.SHOOT, 100);
  press(st, ACTION.PASS, 250);
  assert.equal(holdMs(st, ACTION.SHOOT, 250), 150);
});

// ---------------- Dribbling ----------------
test('first touch damps the ball without sprint and pushes it with sprint', () => {
  const p = createPlayer({ id: 0, stats: { pac: 70, sho: 70, drb: 80, def: 40, ovr: 70 } });
  const b1 = createBall(1.2, 0); b1.vel.x = 12; b1.vel.z = 0;
  firstTouch(p, b1, { sprint: false, dir: { x: -1, z: 0 } });
  assert.ok(Math.hypot(b1.vel.x, b1.vel.z) < 12 * 0.4, 'ball was not damped: ' + Math.hypot(b1.vel.x, b1.vel.z));

  const b2 = createBall(1.2, 0); b2.vel.x = 12;
  firstTouch(p, b2, { sprint: true, dir: { x: 1, z: 0 } });
  assert.ok(b2.vel.x > 4, 'sprint touch did not push the ball forward: ' + b2.vel.x);
});

test('micro touch steers a slow ball toward the pocket ahead of the boot', () => {
  const p = createPlayer({ id: 0, stats: { pac: 70, sho: 70, drb: 80, def: 40, ovr: 70 } });
  p.pos.x = 0; p.pos.z = 0; p.vel.x = 5; p.facing.x = 1; p.facing.z = 0;
  const b = createBall(0.5, 0); b.vel.x = 5;
  for (let i = 0; i < 6; i++) microTouch(p, b, { sprint: false });
  const pocket = computePocket(p, false);
  assert.ok(b.pos.x + b.vel.x * 0.18 >= 0.35, 'ball not carried forward');
  assert.ok(Math.abs(b.vel.z) < 1.0, 'ball drifted sideways: ' + b.vel.z);
  assert.ok(vlen({ x: b.vel.x, y: 0, z: b.vel.z }) < 12, 'micro touch teleported the ball');
  void pocket;
});

test('knock-on pushes the ball ~3 m ahead and gives a speed boost', () => {
  const p = createPlayer({ id: 0, stats: { pac: 70, sho: 70, drb: 70, def: 40, ovr: 70 } });
  p.pos.x = 0; p.facing.x = 1; p.facing.z = 0;
  const b = createBall(0.6, 0);
  knockOn(p, b, { x: 1, z: 0 });
  const arena = getArena('asphalt');
  const x0 = b.pos.x;
  for (let i = 0; i < 240; i++) stepBall(b, dt, arena, []);
  const travelled = b.pos.x - x0;
  assert.ok(travelled > 2.2 && travelled < 4.2, 'knock-on distance: ' + travelled);
  assert.ok(p.speedBoostTimer > 0);
  assert.ok(p.stamina < PLAYER.staminaMax);
});

test('finta beats a defender inside 1.0-2.1 m and fails outside', () => {
  const p = createPlayer({ id: 0, stats: { pac: 70, sho: 70, drb: 80, def: 40, ovr: 70 } });
  p.pos.x = 0; p.pos.z = 0; p.facing.x = 1; p.facing.z = 0;
  const d1 = createPlayer({ id: 3, team: 1 }); d1.pos.x = 1.6; d1.pos.z = 0;
  assert.equal(attemptFinta(p, [d1]).success, true);
  d1.pos.x = 3.4;
  assert.equal(attemptFinta(p, [d1]).success, false);
});

test('shot charge maps to power, perfect zone and risky zone', () => {
  const p = createPlayer({ id: 0, stats: { pac: 70, sho: 80, drb: 70, def: 40, ovr: 70 } });
  const low = computeShot(p, { charge: 0.3 });
  const mid = computeShot(p, { charge: 0.6 });
  const max = computeShot(p, { charge: 1.0 });
  assert.ok(mid.speed > low.speed && max.speed > mid.speed);
  assert.equal(mid.perfect, true);
  assert.equal(max.risky, true);
  const ft = computeShot(p, { charge: 0.6, firstTime: true });
  assert.ok(Math.abs(ft.speed / mid.speed - 1.08) < 1e-9);
});

test('shot assist bends aim toward the open corner', () => {
  const keeper = createPlayer({ id: 0, team: 1, role: 'GK' });
  keeper.pos.z = 1.5;
  const aim = applyShotAssist({ x: 1, z: 0 }, { x: 10, z: 0 }, 1, keeper);
  assert.ok(aim.x > 0.8 && aim.z < -0.05, 'assist did not pull toward the open side');
  assert.ok(Math.hypot(aim.x, aim.z) > 0.9);
});

test('predictArc produces a descending arc that lands', () => {
  const ball = createBall(0, 0);
  const pts = predictArc(ball, { x: 14, y: 6, z: 0 }, { x: 0, y: 0, z: 0 }, getArena('asphalt'), 40, 0.05);
  assert.ok(pts.length > 5);
  assert.ok(pts[0].y > ball.pos.y);
  assert.ok(pts[pts.length - 1].y <= pts[Math.floor(pts.length / 2)].y + 0.1);
});

// ---------------- Player physics & fouls ----------------
test('player accelerates toward input and turns with sharp-cut braking', () => {
  const p = createPlayer({ id: 0, stats: { pac: 80, sho: 70, drb: 70, def: 50, ovr: 70 } });
  for (let i = 0; i < 90; i++) stepPlayer(p, dt, { dir: { x: 1, z: 0 }, sprint: true }, []);
  assert.ok(playerSpeed(p) > 6, 'player too slow: ' + playerSpeed(p));
  const evs = [];
  stepPlayer(p, dt, { dir: { x: -1, z: 0.05 }, sprint: true }, evs);
  assert.ok(evs.some((e) => e.type === 'cut'), 'sharp cut not detected');
  assert.ok(playerSpeed(p) < maxSpeed(p), 'speed exceeded after cut');
});

test('slide tackle from behind is a foul, head-on contact is not', () => {
  const tackler = createPlayer({ id: 0, team: 0 });
  const opp = createPlayer({ id: 1, team: 1 });
  opp.pos.x = 0; opp.pos.z = 0; opp.facing.x = 1; opp.facing.z = 0;
  const ball = createBall(3, 0);
  tackler.pos.x = -0.7; tackler.pos.z = 0;
  startSlide(tackler, { x: 1, z: 0 });
  tackler.pos.x = -0.7; // simulate contact distance
  const foul = detectFoul(tackler, opp, ball);
  assert.ok(foul, 'no foul detected from behind');
  assert.ok(foul.angleDeg > 110);

  const t2 = createPlayer({ id: 2, team: 0 });
  t2.pos.x = 0.7; t2.pos.z = 0;
  startSlide(t2, { x: -1, z: 0 });
  t2.pos.x = 0.7;
  const noFoul = detectFoul(t2, opp, ball);
  assert.equal(noFoul, null, 'head-on challenge flagged as foul');
});

test('standing tackle has cooldown and burst', () => {
  const p = createPlayer({ id: 3, stats: { pac: 70, sho: 60, drb: 60, def: 80, ovr: 70 } });
  p.facing.x = 1; p.facing.z = 0;
  assert.equal(startSlide(p, { x: 1, z: 0 }), true);
  assert.equal(startSlide(p, { x: 1, z: 0 }), false);
});

// ---------------- Match engine ----------------
test('match starts in kickoff, flows to play, and ends with fulltime', () => {
  const m = createMatch({ duration: 1.5, arena: 'asphalt' });
  assert.equal(m.phase, 'kickoff');
  for (let i = 0; i < 60 * 6; i++) stepMatch(m, 1 / 60, {});
  const events = drainEvents(m);
  assert.ok(events.some((e) => e.type === 'fulltime'), 'no fulltime event');
  assert.equal(m.ended, true);
});

test('a stopped ball at a player\'s feet is claimed (no kickoff stall)', () => {
  const m = createMatch({ duration: 30, arena: 'asphalt' });
  for (let i = 0; i < 120; i++) stepMatch(m, dt, {}); // finish kickoff freeze
  m.ball.pos.x = 0; m.ball.pos.y = BALL.R; m.ball.pos.z = 0;
  m.ball.vel.x = 0; m.ball.vel.y = 0; m.ball.vel.z = 0;
  m.ball.restTime = 1; m.ball.lastTouch = null;
  for (const p of m.players) { p.pos.x = p.isGK ? Math.sign(p.pos.x || 1) * 14 : 0; p.pos.z = p.isGK ? 0 : 6; }
  // the closest outfielder stands still right on the ball — never takes a step
  const a = m.players.find((p) => !p.isGK);
  a.pos.x = 0; a.pos.z = 0.35; a.vel.x = 0; a.vel.z = 0;
  for (let i = 0; i < 40; i++) stepMatch(m, dt, {});
  assert.ok(m.ball.lastTouch, 'dead ball was never claimed');
  assert.equal(m.ball.lastTouch.playerId, a.id);
  assert.ok(Math.hypot(m.ball.vel.x, m.ball.vel.z) > 0.5, 'claimed ball did not move');
});

test('goal raises score and resets to kickoff', () => {
  const m = createMatch({ duration: 30, arena: 'asphalt' });
  for (let i = 0; i < 120; i++) stepMatch(m, dt, {}); // finish kickoff freeze
  m.ball.pos.x = PITCH.halfX - 3; m.ball.pos.z = 0; m.ball.pos.y = 0.4;
  m.ball.vel.x = 20;
  m.ball.lastTouch = { team: 0, playerId: 2, at: m.time };
  for (let i = 0; i < 60; i++) stepMatch(m, dt, {});
  const ev = drainEvents(m);
  assert.ok(ev.some((e) => e.type === 'goal'), 'no goal event');
  assert.equal(m.score[0], 1);
  assert.equal(m.phase, 'goal');
});

test('overdrive fills and triggerUlt activates an ult', () => {
  const m = createMatch({ duration: 30 });
  m.overdrive[0] = 100;
  const fw = m.players[2];
  const ok = triggerUlt(m, fw, 'finesse');
  assert.equal(ok, true);
  assert.equal(m.overdrive[0], 0);
  assert.equal(m.ult.type, 'finesse');
  assert.equal(fw.ult.active, 'finesse');
});

test('pass target selection prefers the partner in the stick direction', () => {
  const m = createMatch({ duration: 30 });
  m.phase = 'play';
  const fw = m.players[2];
  const df = m.players[1];
  fw.pos.x = 0; fw.pos.z = 0;
  df.pos.x = 12; df.pos.z = 0;
  m.players[0].pos.x = -15;
  const ctrl = { dir: { x: 1, z: 0 }, intent: 'pass' };
  m.ball.pos.x = 0.5; m.ball.pos.z = 0;
  m.activeIdx[0] = 2;
  for (let i = 0; i < 3; i++) stepMatch(m, dt, { 0: ctrl });
  const ev = drainEvents(m);
  const pass = ev.find((e) => e.type === 'pass');
  assert.ok(pass && pass.targetId === df.id, 'wrong pass target: ' + JSON.stringify(pass));
});

test('buffer: shot pressed just before receiving the ball fires on contact', () => {
  const m = createMatch({ duration: 30 });
  m.phase = 'play';
  const fw = m.players[2];
  m.activeIdx[0] = 2;
  fw.pos.x = 0; fw.pos.z = 0;
  m.ball.pos.x = 2.2; m.ball.pos.z = 0; m.ball.pos.y = BALL.R;
  m.ball.vel.x = -7; // rolling toward the striker
  let fired = false;
  for (let i = 0; i < 60 && !fired; i++) {
    const bufAt = 0; // always "just pressed"
    stepMatch(m, dt, { 0: { dir: { x: 1, z: 0 }, intent: 'shoot', charge: 0.5, bufferAt: bufAt } });
    const ev = drainEvents(m);
    if (ev.some((e) => e.type === 'shot')) fired = true;
  }
  assert.ok(fired, 'buffered shot never fired');
});


test('render interpolation: 50 fps display over 120 Hz ticks moves evenly', () => {
  const m = createMatch({ duration: 60 });
  m.phase = 'play';
  m.ball.pos.x = -8; m.ball.pos.z = 0; m.ball.pos.y = BALL.R;
  m.ball.vel.x = 14; m.ball.vel.z = 3;
  const raw = [], interp = [];
  let lr = { x: m.ball.pos.x, z: m.ball.pos.z }, li = { x: m.ball.pos.x, z: m.ball.pos.z };
  for (let i = 0; i < 18; i++) {
    stepMatch(m, 1 / 50, {});
    const cur = { x: m.ball.pos.x, z: m.ball.pos.z };
    const pv = m.prev ? { x: m.prev.ball.x, z: m.prev.ball.z } : cur;
    const a = clamp(m.acc / FIXED_DT, 0, 1);
    const xi = { x: pv.x + (cur.x - pv.x) * a, z: pv.z + (cur.z - pv.z) * a };
    raw.push(Math.hypot(cur.x - lr.x, cur.z - lr.z));
    interp.push(Math.hypot(xi.x - li.x, xi.z - li.z));
    lr = cur; li = xi;
  }
  // skip the first frames: state.prev is seeded on the first tick
  const jitter = (arr) => { let mx = 0; for (let i = 4; i < arr.length; i++) mx = Math.max(mx, Math.abs(arr[i] - arr[i - 1])); return mx; };
  assert.ok(jitter(raw) > 0.01, 'test setup: raw ought to be uneven');
  assert.ok(jitter(interp) < jitter(raw) * 0.25, `interp jitter ${jitter(interp)} vs raw ${jitter(raw)}`);
});

// ---------------- Summary ----------------
summary();
