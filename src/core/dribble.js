// Impulse dribbling, first-touch absorption, sharp-cut correction, knock-on,
// kicks (pass / shot), finesse spin, finta & panna. Pure module (no three.js).

import { PLAYER, BALL, GOAL, WALL_PASS, PANNA, statToShotSpeed } from './constants.js';
import { clamp, vdistXZ, vlen } from './math.js';

export function touchRadius(p) {
  return PLAYER.kickRadius * (0.82 + (p.stats.drb / 100) * 0.32);
}

export function leadDist(p, sprinting) {
  return sprinting ? PLAYER.leadDistSprint : PLAYER.leadDistWalk;
}

/** Target pocket ahead of the boot. */
export function computePocket(p, sprinting) {
  const ld = leadDist(p, sprinting);
  return { x: p.pos.x + p.facing.x * ld, z: p.pos.z + p.facing.z * ld };
}

export function canTouch(p, ball, extra = 0) {
  const r = touchRadius(p) + extra;
  return vdistXZ(p.pos, ball.pos) <= r && ball.pos.y <= 1.75;
}

export function ballApproaching(p, ball) {
  // ball moving toward the player faster than the player moves
  const bx = p.pos.x - ball.pos.x, bz = p.pos.z - ball.pos.z;
  const l = Math.hypot(bx, bz) || 1;
  const rel = (ball.vel.x * bx + ball.vel.z * bz) / l;
  return rel > 2.5;
}

/**
 * First-touch absorption of an incoming ball.
 * Returns a payload describing what happened (for VFX / audio).
 */
export function firstTouch(p, ball, opts = {}) {
  const sprint = !!opts.sprint;
  const drb = p.stats.drb;
  const dir = opts.dir || p.facing;
  const dl = Math.hypot(dir.x, dir.z) || 1;
  const dx = dir.x / dl, dz = dir.z / dl;

  let damp;
  if (sprint) damp = clamp(0.62, 0.3, 0.9);
  else damp = clamp(0.22 - (drb - 60) * 0.003, 0.06, 0.34);

  ball.vel.x *= damp;
  ball.vel.z *= damp;
  ball.vel.y *= sprint ? 0.45 : 0.25;

  if (sprint) {
    // knock the ball into the run: breakout touch along the stick direction
    const push = 6.2 + (drb - 60) * 0.03;
    ball.vel.x = dx * push;
    ball.vel.z = dz * push;
  } else {
    // soft settle slightly ahead of the boot
    const soft = 1.2 + (drb - 60) * 0.01;
    ball.vel.x += dx * soft;
    ball.vel.z += dz * soft;
  }
  ball.lastTouch = { team: p.team, playerId: p.id, at: opts.time ?? 0 };
  return { type: 'firsttouch', damp, sprint, playerId: p.id, team: p.team };
}

/**
 * Rhythmic micro-touch: corrective impulse toward the predicted pocket in 0.18 s.
 * Called on stride-phase crossings when the ball is inside touchRadius.
 */
export function microTouch(p, ball, opts = {}) {
  const T = PLAYER.touchPredictTime;
  const sprint = !!opts.sprint;
  const pocket = computePocket(p, sprint);
  const px = pocket.x + p.vel.x * T;
  const pz = pocket.z + p.vel.z * T;
  let dvx = (px - ball.pos.x) / T;
  let dvz = (pz - ball.pos.z) / T;
  const cur = Math.hypot(ball.vel.x, ball.vel.z);
  const want = vlen({ x: dvx, y: 0, z: dvz });
  // never teleport: cap the touch speed instead of dropping it (dropping froze
  // the ball to half speed whenever the pocket outran the leg, i.e. every sprint)
  const maxTouch = 0.55 + (p.stats.drb - 60) * 0.012;
  const cap = maxTouch * 18;
  if (want > cap) { const k = cap / want; dvx *= k; dvz *= k; }
  const blend = sprint ? 0.62 : 0.5 - (p.stats.drb - 60) * 0.004;
  ball.vel.x += (dvx - ball.vel.x) * clamp(blend, 0.2, 0.8);
  ball.vel.z += (dvz - ball.vel.z) * clamp(blend, 0.2, 0.8);
  // gentle vertical settling so the ball stays playable
  if (ball.pos.y > BALL.R * 1.3) ball.vel.y = Math.min(ball.vel.y, 0.5);
  ball.omega.y *= 0.7;
  ball.lastTouch = { team: p.team, playerId: p.id, at: opts.time ?? 0 };
  return { type: 'microtouch', playerId: p.id, team: p.team, speed: cur };
}

/** Sharp-cut correction: pull the ball strictly into the new direction. */
export function cutCorrection(p, ball, dir) {
  const l = Math.hypot(dir.x, dir.z) || 1;
  const dx = dir.x / l, dz = dir.z / l;
  const sp = Math.max(3.2, Math.hypot(ball.vel.x, ball.vel.z) * 0.85);
  const d = vdistXZ(p.pos, ball.pos);
  if (d > touchRadius(p) * 1.6) return false;
  ball.vel.x = dx * sp;
  ball.vel.z = dz * sp;
  ball.vel.y = Math.min(ball.vel.y, 0.4);
  return true;
}

/** Knock-on: push the ball 3.0 m ahead and grant the sprint boost. */
export function knockOn(p, ball, dir) {
  const l = Math.hypot(dir.x, dir.z) || 1;
  const dx = dir.x / l, dz = dir.z / l;
  // ground roll with friction: choose v0 so the ball travels ~3.0 m
  const v0 = 5.8;
  ball.vel.x = dx * v0;
  ball.vel.z = dz * v0;
  ball.vel.y = 0.35;
  p.speedBoost = PLAYER.knockOnBoost;
  p.speedBoostTimer = PLAYER.knockOnTime;
  p.stamina = Math.max(0, p.stamina - PLAYER.knockOnStamina);
  ball.lastTouch = { team: p.team, playerId: p.id, at: 0 };
  return { type: 'knockon', playerId: p.id, team: p.team };
}

/** Generic kick from the current ball position toward a point, with gravity compensation. */
export function kickToward(ball, dir, speed, opts = {}) {
  const l = Math.hypot(dir.x, dir.z) || 1;
  const dx = dir.x / l, dz = dir.z / l;
  const g = 19.6;
  const loft = opts.loft || 0; // 0..1
  // for a flat ground pass, vy just clears the grass; loft adds an arc
  let vy = opts.vy;
  if (vy === undefined) {
    if (loft <= 0.01) vy = 0.6;
    else {
      const dist = opts.dist || 10;
      const t = dist / Math.max(speed, 1);
      // loft === 1 lands at the target, 0.5 peaks halfway up
      vy = 0.5 * g * t * Math.min(loft, 1.15);
    }
  }
  ball.vel.x = dx * speed;
  ball.vel.z = dz * speed;
  ball.vel.y = vy;
  // horizontal spin axis perpendicular to the travel direction (Magnus = omega x v)
  if (opts.backspin) { ball.omega.x = -dz * opts.backspin; ball.omega.z = dx * opts.backspin; }
  if (opts.topspin) { ball.omega.x = dz * opts.topspin; ball.omega.z = -dx * opts.topspin; }
  // hooks the other axis away when a spin was applied on it before
  if (opts.backspin || opts.topspin) ball.omega.y = 0;
  if (opts.sidespin) ball.omega.y = opts.sidespin;
  ball.pos.y = Math.max(ball.pos.y, BALL.R);
  return ball.vel;
}

/** Aim at a moving target with a lead factor. Returns {dir, dist, flightTime}. */
export function leadTarget(from, targetPos, targetVel = { x: 0, z: 0 }, speed = 14, leadFactor = 0.35) {
  const dx0 = targetPos.x - from.x, dz0 = targetPos.z - from.z;
  const dist0 = Math.hypot(dx0, dz0) || 1;
  const flight = dist0 / Math.max(speed, 1);
  const px = targetPos.x + (targetVel.x || 0) * flight * leadFactor;
  const pz = targetPos.z + (targetVel.z || 0) * flight * leadFactor;
  const dx = px - from.x, dz = pz - from.z;
  const dist = Math.hypot(dx, dz) || 1;
  return { dir: { x: dx / dist, z: dz / dist }, dist, flightTime: dist / Math.max(speed, 1), point: { x: px, z: pz } };
}

/** Pass speed from shooting stat and tap/through type. */
export function passSpeed(p, through = false) {
  const base = 10.5 + (p.stats.sho - 60) * 0.055 + (p.stats.drb - 60) * 0.02;
  return through ? base * 1.18 : base;
}

/**
 * Shot assist: keep the shot going where the player aimed, but never wide.
 * The aim ray is intersected with the goal plane and clamped inside the frame;
 * when the aim is clearly off target (aside/behind) it snaps to the open corner,
 * and a shot straight at the keeper is nudged to the side away from him.
 * Returns the adjusted unit aim vector.
 */
export function applyShotAssist(aim, from, goalSide, keeper, skill = 0.5) {
  const gx = goalSide * 18;
  const dgx = gx - from.x;
  const al = Math.hypot(aim.x, aim.z) || 1;
  const ux = aim.x / al, uz = aim.z / al;
  // aim a little inside the post: the ball radius plus the post radius eats
  // the last ~0.2 m, so a corner target at halfWidth-0.3 keeps clanging off the woodwork
  const lim = GOAL.halfWidth - 0.55;
  // where the raw aim ray crosses the goal plane (null if it does not head there)
  const rayZ = dgx * ux > 0.5 ? (uz * dgx) / ux : null;
  const onTarget = rayZ !== null && Math.abs(rayZ) <= GOAL.halfWidth - 0.05;
  const kz = keeper ? clamp(keeper.pos.z, -GOAL.halfWidth, GOAL.halfWidth) : null;
  const openSide = kz !== null ? (kz >= 0 ? -1 : 1) : (rayZ ? Math.sign(rayZ) : 1);
  const open = openSide * lim;
  let z = onTarget ? clamp(rayZ, -lim, lim) : open;
  if (kz !== null) {
    // a keeper covers roughly this much of the frame once he dives, so any shot
    // within that window is redirected to the corner he is leaving open
    const cover = 1.7 + (1 - clamp(skill, 0, 1)) * 0.3;
    if (Math.abs(z - kz) < cover) z = open;
  }
  const tx = gx - from.x, tz = z - from.z;
  const tl = Math.hypot(tx, tz) || 1;
  const w = onTarget ? 0.8 : 1;
  const rx = ux * (1 - w) + (tx / tl) * w;
  const rz = uz * (1 - w) + (tz / tl) * w;
  const rl = Math.hypot(rx, rz) || 1;
  return { x: rx / rl, z: rz / rl };
}

/**
 * Shot: charge 0..1 (0..750ms), finesse -1..+1, firstTime bonus +8%, ult modifiers.
 * Returns {speed, spinY, kmh}.
 */
export function computeShot(p, opts = {}) {
  const charge = clamp(opts.charge ?? 0.5, 0, 1);
  const finesse = clamp(opts.finesse ?? 0, -1, 1);
  let speed = statToShotSpeed(p.stats) * (0.58 + 0.62 * charge);
  if (opts.firstTime) speed *= 1.08;
  const perfect = charge >= 0.4 && charge <= 0.75;
  if (perfect) speed *= 1.05;
  const risky = charge > 0.9;
  return {
    speed,
    spinY: finesse * 52,
    spinX: charge * 26 * (opts.loft || 0),
    kmh: speed * 3.6,
    perfect,
    risky,
    loft: opts.loft ?? 0,
  };
}

/** Ballistic 3D arc preview for the HUD dotted trajectory. Pure. */
export function predictArc(ball, vel, omega, arena, steps = 26, dt = 0.04) {
  const pts = [];
  const p = { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z };
  const v = { x: vel.x, y: vel.y, z: vel.z };
  const w = { x: omega.x, y: omega.y, z: omega.z };
  const kM = BALL.kMagnus * (arena.magnus || 1);
  for (let i = 0; i < steps; i++) {
    const sp = vlen(v);
    v.y += (arena.gravity || -19.6) * dt;
    v.x += (-BALL.kDrag * sp * v.x + (w.y * v.z - w.z * v.y) * kM) * dt;
    v.y += (-BALL.kDrag * sp * v.y + (w.z * v.x - w.x * v.z) * kM) * dt;
    v.z += (-BALL.kDrag * sp * v.z + (w.x * v.y - w.y * v.x) * kM) * dt;
    p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
    if (p.y < BALL.R) { p.y = BALL.R; break; }
    pts.push({ x: p.x, y: p.y, z: p.z });
  }
  return pts;
}

/** Finta / panna: try to beat the nearest defender in 1.0..2.1 m. */
export function attemptFinta(p, defenders, time = 0) {
  let best = null;
  for (const d of defenders) {
    const dist = vdistXZ(p.pos, d.pos);
    if (dist < PANNA.minDist || dist > PANNA.maxDist) continue;
    // defender must be roughly in front of the attacker to get beaten
    const dx = d.pos.x - p.pos.x, dz = d.pos.z - p.pos.z;
    const dot = (dx / dist) * p.facing.x + (dz / dist) * p.facing.z;
    if (dot < 0.25) continue;
    if (!best || dist < best.dist) best = { defender: d, dist };
  }
  if (!best) return { success: false };
  return { success: true, defender: best.defender, dist: best.dist, slowmo: PANNA.slowmoTime, stun: PANNA.stun };
}

/** Wall-pass qualification helper. */
export function qualifiesWallPass(ball, p, time) {
  if (!ball.lastWallHit) return false;
  if (time - ball.lastWallHit.at > WALL_PASS.windowSeconds) return false;
  return ball.lastWallHit.team === p.team;
}

export function markWallHit(ball, time, team) {
  ball.lastWallHit = { at: time, team };
}
