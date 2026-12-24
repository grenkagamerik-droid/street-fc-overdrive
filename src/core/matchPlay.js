// Per-tick ball contacts, player intents (pass/shoot/tackle/finta) and pass AI helpers.
// Pure module (no three.js, no DOM).

import { PLAYER, PITCH, OVERDRIVE, WALL_PASS, GOAL } from './constants.js';
import { clamp, vdistXZ } from './math.js';
import { canTouch, firstTouch, microTouch, cutCorrection, knockOn, kickToward, leadTarget, passSpeed, computeShot, applyShotAssist, attemptFinta, qualifiesWallPass, touchRadius } from './dribble.js';
import { startStandingTackle, startSlide, stunPlayer, PSTATE } from './playerPhysics.js';
import { addOverdrive } from './overdrive.js';

/** Nearest player able to touch the ball this tick. */
export function nearestTouch(state) {
  const ball = state.ball;
  let best = null, bestD = Infinity;
  for (const p of state.players) {
    // a sliding tackle still stretches a leg at the ball; only recovery/stun take the player out
    if (p.state === PSTATE.RECOVER || p.state === PSTATE.STUN) continue;
    const d = vdistXZ(p.pos, ball.pos);
    const shield = p.ult.active === 'wall' && p.ult.timeLeft > 0 ? 0.45 : 0;
    const slideReach = p.state === PSTATE.SLIDE ? 0.3 : 0;
    const radius = touchRadius(p) + shield + slideReach;
    const ballY = p.isGK ? 2.2 : 1.75;
    if (d <= radius && ball.pos.y <= ballY && d < bestD) { best = p; bestD = d; }
  }
  return best;
}

export function handleBallContacts(state, dt) {
  const ball = state.ball;
  if (ball.inNet) return;
  if (ball.noTouchUntil && state.time < ball.noTouchUntil) return;
  const p = nearestTouch(state);
  if (!p) return;

  if (qualifiesWallPass(ball, p, state.time)) {
    addOverdrive(state, p.team, OVERDRIVE.perWallPass);
    ball.lastWallHit = null;
    state.events.push({ type: 'wallpass', team: p.team, playerId: p.id });
  }

  const dirInput = state.inputDir && state.inputDir[p.team] ? state.inputDir[p.team] : null;
  const speed = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
  const wonFromOpp = ball.lastTouch && ball.lastTouch.team !== p.team;

  if (speed > 6.5) {
    const res = firstTouch(p, ball, {
      sprint: p.sprinting,
      dir: dirInput && (dirInput.x || dirInput.z) ? dirInput : p.facing,
      time: state.time,
    });
    res.speed = speed;
    state.events.push(res);
    state.possession = p.team;
    if (wonFromOpp && (p.state === PSTATE.TACKLE || p.state === PSTATE.SLIDE)) addOverdrive(state, p.team, OVERDRIVE.perTackle);
    if (state.pendingKick) resolvePendingKick(state, p);
    return;
  }

  // A stopped ball must still be playable: a player standing over it never takes a step,
  // so stepEvent never fires and the match froze with the ball dead at somebody's feet
  // (kickoff stall). Any player within reach claims a resting ball, throttled per 0.35 s.
  const deadBall = ball.restTime > 0.1 && state.time - (ball.lastTouch ? ball.lastTouch.at : -9) > 0.35;
  if (p.stepEvent || deadBall) {
    state.events.push(microTouch(p, ball, { sprint: p.sprinting, time: state.time }));
    state.possession = p.team;
    if (wonFromOpp && (p.state === PSTATE.TACKLE || p.state === PSTATE.SLIDE)) addOverdrive(state, p.team, OVERDRIVE.perTackle);
    if (state.pendingKick) resolvePendingKick(state, p);
  }
  if (ball.lastTouch) state.possession = ball.lastTouch.team;
  void dt;
}

/** Consume a one-shot control intent for the given player. */
export function handleActions(state, p, ctrl, evs) {
  if (!ctrl || !ctrl.intent) return;
  const ball = state.ball;
  const near = canTouch(p, ball, 0.15);
  const dir = ctrl.dir && (ctrl.dir.x || ctrl.dir.z) ? ctrl.dir : p.facing;

  if (evs) for (const e of evs) if (e.type === 'cut') cutCorrection(p, ball, dir);

  switch (ctrl.intent) {
    case 'pass':
      if (near) doPass(state, p, ctrl, false);
      else queueKick(state, p, ctrl);
      break;
    case 'passThrough':
      if (near) doPass(state, p, ctrl, true);
      else queueKick(state, p, ctrl);
      break;
    case 'shoot':
      if (near) doShot(state, p, ctrl);
      else queueKick(state, p, ctrl);
      break;
    case 'tackle':
      if (startStandingTackle(p, dir)) state.events.push({ type: 'tackleStart', playerId: p.id, team: p.team, mode: 'standing' });
      break;
    case 'slide':
      if (startSlide(p, dir)) state.events.push({ type: 'slide', playerId: p.id, team: p.team });
      break;
    case 'finta':
      doFinta(state, p);
      break;
    case 'knockon':
      if (near) state.events.push(knockOn(p, ball, dir));
      else queueKick(state, p, ctrl);
      break;
    default:
      break;
  }
  ctrl.intent = null;
}

/** Remember a pre-press so it fires on the first touch inside the 220 ms window. */
export function queueKick(state, p, ctrl) {
  if (typeof ctrl.bufferAt !== 'number') return;
  state.pendingKick = {
    team: p.team, playerId: p.id, intent: ctrl.intent,
    charge: ctrl.charge, finesse: ctrl.finesse, loft: ctrl.loft, dir: ctrl.dir,
    at: state.time,
  };
}

export function resolvePendingKick(state, p) {
  const pk = state.pendingKick;
  if (!pk || pk.team !== p.team || state.time - pk.at > PLAYER.inputBufferMs / 1000) {
    state.pendingKick = null;
    return;
  }
  state.pendingKick = null;
  const c = { ...pk, firstTime: true };
  if (c.intent === 'shoot') doShot(state, p, c);
  else if (c.intent === 'pass' || c.intent === 'passThrough') doPass(state, p, c, c.intent === 'passThrough');
  else if (c.intent === 'knockon') state.events.push(knockOn(p, state.ball, c.dir || p.facing));
}

/** Weighted-cone pass target selection. */
export function findPassTarget(state, p, dir) {
  const mates = state.players.filter((m) => m.team === p.team && m.id !== p.id);
  let best = null, bestScore = -Infinity;
  const pitchLen = PITCH.halfX * 2;
  for (const m of mates) {
    const dx = m.pos.x - p.pos.x, dz = m.pos.z - p.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    if (dist < 0.5) continue;
    const ux = dx / dist, uz = dz / dist;
    const dl = Math.hypot(dir.x, dir.z) || 1;
    const dot = Math.max(0, (dir.x / dl) * ux + (dir.z / dl) * uz);
    const openness = laneOpenness(state, p, m);
    const score = 0.55 * dot + 0.25 * (1 - dist / pitchLen) + 0.2 * openness;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

export function laneOpenness(state, from, to) {
  let worst = 1;
  for (const o of state.players) {
    if (o.team === from.team) continue;
    const dx = to.pos.x - from.pos.x, dz = to.pos.z - from.pos.z;
    const l2 = dx * dx + dz * dz || 1;
    let t = ((o.pos.x - from.pos.x) * dx + (o.pos.z - from.pos.z) * dz) / l2;
    if (t < 0.05 || t > 0.95) continue;
    t = clamp(t, 0, 1);
    const cx = from.pos.x + dx * t, cz = from.pos.z + dz * t;
    const d = Math.hypot(o.pos.x - cx, o.pos.z - cz);
    const o2 = clamp(d / 2.2, 0, 1);
    if (o2 < worst) worst = o2;
  }
  return worst;
}

export function doPass(state, p, ctrl, through = false) {
  const ball = state.ball;
  const dir = ctrl.dir && (ctrl.dir.x || ctrl.dir.z) ? ctrl.dir : p.facing;
  const target = findPassTarget(state, p, dir);
  if (!target) return;
  let speed = passSpeed(p, through);
  if (ctrl.firstTime) speed *= 1.08;
  const lead = through ? 0.85 : 0.35;
  const lt = leadTarget(p.pos, target.pos, target.vel, speed, lead);
  const blocked = laneOpenness(state, p, target) < 0.45;
  const loft = through && blocked ? 0.55 : 0;
  kickToward(ball, lt.dir, speed, { loft, dist: lt.dist });
  ball.lastTouch = { team: p.team, playerId: p.id, at: state.time };
  ball.noTouchUntil = state.time + 0.22;
  state.possession = p.team;
  state.events.push({ type: 'pass', team: p.team, playerId: p.id, targetId: target.id, through, firstTime: !!ctrl.firstTime, x: p.pos.x, z: p.pos.z, lead: lt });
  if (through) addOverdrive(state, p.team, OVERDRIVE.perThroughPass);
  state.lastPassTarget = target.id;
  state.lastPassAt = state.time;
}

export function doShot(state, p, ctrl) {
  const ball = state.ball;
  const goalSide = p.team === 0 ? 1 : -1;
  let dir = ctrl.dir && (ctrl.dir.x || ctrl.dir.z) ? ctrl.dir : p.facing;
  const gk = state.players.find((q) => q.team !== p.team && q.isGK);
  // aim from the BALL, not the player: the ball sits up to 1.2 m ahead in the pocket,
  // and solving the line from the feet bends every shot a few tenths off the corner
  dir = applyShotAssist(dir, ball.pos, goalSide, gk, (p.stats.sho || 60) / 100);
  const charge = clamp(ctrl.charge ?? 0.5, 0, 1);
  const loft = clamp((ctrl.loft || 0) + 0.16 + charge * 0.34, 0, 1);
  const shot = computeShot(p, {
    charge,
    finesse: ctrl.finesse || 0,
    firstTime: ctrl.firstTime,
    loft,
  });
  let speed = shot.speed;
  let magnusMult = 1;
  if (ctrl.ult && state.ult.team === p.team && state.ult.type === 'finesse') magnusMult = OVERDRIVE.ultMagnusMult;
  if (ctrl.ult && state.ult.team === p.team && state.ult.type === 'cannon') speed = OVERDRIVE.ultCannonSpeed;
  const goalX = p.team === 0 ? PITCH.halfX : -PITCH.halfX;
  const distGoal = Math.max(4, Math.hypot(goalX - p.pos.x, p.pos.z));
  kickToward(ball, dir, speed, {
    loft,
    dist: distGoal,
    sidespin: shot.spinY * magnusMult,
    topspin: shot.spinX,
  });
  ball.lastTouch = { team: p.team, playerId: p.id, at: state.time };
  ball.noTouchUntil = state.time + 0.2;
  state.shots[p.team]++;
  state.pendingShot = { team: p.team, at: state.time };
  if (shot.perfect) addOverdrive(state, p.team, OVERDRIVE.perFinesse);
  state.events.push({
    type: 'shot', team: p.team, playerId: p.id, x: p.pos.x, z: p.pos.z,
    kmh: speed * 3.6, charge: ctrl.charge ?? 0.5, ult: ctrl.ult || null, finesse: ctrl.finesse || 0,
  });
  if (state.lastWallHitPass && state.time - state.lastWallHitPass.at < WALL_PASS.windowSeconds
      && state.lastWallHitPass.team === p.team) {
    state.wallPassGoalPending = p.team;
    state.lastWallHitPass = null;
  }
  // on-target check for overdrive (will be re-checked by keeper prediction)
  state.pendingShot = { team: p.team, at: state.time, from: { x: p.pos.x, z: p.pos.z }, dir };
  void GOAL;
}

export function doFinta(state, p) {
  const opp = state.players.filter((q) => q.team !== p.team && !q.isGK);
  const res = attemptFinta(p, opp, state.time);
  state.events.push({ type: 'finta', team: p.team, playerId: p.id, success: res.success });
  if (!res.success) return;
  stunPlayer(res.defender, res.stun);
  state.slowmoTimer = res.slowmo;
  state.timeScale = 0.35;
  addOverdrive(state, p.team, OVERDRIVE.perPanna);
  state.events.push({ type: 'panna', team: p.team, playerId: p.id, victimId: res.defender.id });
}
