// Player movement: inertia, sprint & stamina, sharp cut, jockey, standing tackle,
// slide tackle, body duels and foul detection. Pure module (no three.js).

import { PLAYER, statToSpeed } from './constants.js';
import { clamp, angleDelta, vdistXZ } from './math.js';

export const PSTATE = Object.freeze({
  IDLE: 'idle',
  RUN: 'run',
  JOCKEY: 'jockey',
  TACKLE: 'tackle', // standing lunge
  SLIDE: 'slide',
  RECOVER: 'recover',
  STUN: 'stun',
  CHARGE: 'charge', // charging a shot
  DOWN: 'down',
});

export function createPlayer(opts = {}) {
  const stats = opts.stats || { pac: 62, sho: 62, drb: 62, def: 62, ovr: 62 };
  return {
    id: opts.id ?? 0,
    team: opts.team ?? 0,
    role: opts.role || 'FW',
    isGK: opts.role === 'GK',
    name: opts.name || 'Player',
    style: opts.style || 'tech',
    district: opts.district || 'center',
    look: opts.look || null,
    rarityIdx: opts.rarityIdx ?? 0,
    stats,
    pos: { x: opts.x ?? 0, y: 0, z: opts.z ?? 0 },
    vel: { x: 0, z: 0 },
    facing: { x: opts.team === 1 ? -1 : 1, z: 0 },
    facingAngle: opts.team === 1 ? Math.PI : 0,
    stamina: PLAYER.staminaMax,
    sprinting: false,
    stridePhase: 0,
    stepEvent: false,
    state: PSTATE.IDLE,
    stateTimer: 0,
    cooldown: 0,
    brakeTimer: 0,
    speedBoostTimer: 0,
    speedBoost: 0,
    stunTimer: 0,
    tackleHit: false,
    jockey: false,
    ult: { active: null, timeLeft: 0, shieldTime: 0 },
    aiState: 'idle',
    aiTimer: 0,
    markTarget: -1,
    tackleCooldown: 0,
  };
}

export function maxSpeed(p) {
  let s = statToSpeed(p.stats);
  if (p.isGK) s *= 0.94 * (p.gkSpeedMult ?? 1);
  if (p.sprinting && !p.isGK) s *= PLAYER.sprintMult;
  if (p.jockey) s *= PLAYER.jockeySpeedMult * 0.8;
  if (p.speedBoostTimer > 0) s *= 1 + p.speedBoost;
  if (p.ult && p.ult.active === 'phantom') s *= 1.08;
  return s;
}

export function playerSpeed(p) {
  return Math.hypot(p.vel.x, p.vel.z);
}

/**
 * Step movement for one player.
 * ctrl = { dir:{x,z}, sprint:boolean, jockey:boolean }
 * Returns a list of micro-events (e.g. 'cut', 'step').
 */
export function stepPlayer(p, dt, ctrl, events) {
  const ev = events || [];
  if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
  if (p.tackleCooldown > 0) p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
  if (p.brakeTimer > 0) p.brakeTimer = Math.max(0, p.brakeTimer - dt);
  if (p.speedBoostTimer > 0) p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
  if (p.ult.timeLeft > 0) p.ult.timeLeft -= dt;
  if (p.ult.shieldTime > 0) p.ult.shieldTime -= dt;

  // timed states
  if (p.state === PSTATE.SLIDE || p.state === PSTATE.TACKLE || p.state === PSTATE.RECOVER || p.state === PSTATE.STUN) {
    p.stateTimer -= dt;
    if (p.stateTimer <= 0) {
      if (p.state === PSTATE.STUN) p.state = PSTATE.IDLE;
      else if (p.state === PSTATE.SLIDE) { p.state = PSTATE.RECOVER; p.stateTimer = PLAYER.slideRecovery; }
      else if (p.state === PSTATE.RECOVER) p.state = PSTATE.IDLE;
      else if (p.state === PSTATE.TACKLE) { p.state = PSTATE.IDLE; p.cooldown = PLAYER.standingTackleCooldown; }
    }
  }

  const locked = p.state === PSTATE.SLIDE || p.state === PSTATE.RECOVER || p.state === PSTATE.STUN;
  const dir = ctrl.dir || { x: 0, z: 0 };
  const dLen = Math.hypot(dir.x, dir.z);
  const wantMove = !locked && dLen > 0.12;
  p.jockey = !locked && !!ctrl.jockey && !p.isGK;

  // stamina & sprint
  const canSprint = ctrl.sprint && wantMove && p.stamina > 1 && !p.jockey;
  p.sprinting = canSprint;
  if (p.ult.active === 'phantom' && p.ult.timeLeft > 0) {
    p.stamina = PLAYER.staminaMax;
  } else if (canSprint) {
    p.stamina = Math.max(0, p.stamina - PLAYER.staminaSprintDrain * dt);
  } else {
    p.stamina = Math.min(PLAYER.staminaMax, p.stamina + PLAYER.staminaRegen * dt);
  }

  const vmax = maxSpeed(p);

  if (p.state === PSTATE.SLIDE) {
    // slide keeps its momentum, friction applies; light steering only
    const dec = Math.exp(-2.2 * dt);
    p.vel.x *= dec; p.vel.z *= dec;
    p.vel.x += dir.x * 7 * dt;
    p.vel.z += dir.z * 7 * dt;
  } else if (p.state === PSTATE.RECOVER || p.state === PSTATE.STUN) {
    const dec = Math.exp(-9 * dt);
    p.vel.x *= dec; p.vel.z *= dec;
  } else if (p.state === PSTATE.TACKLE) {
    // standing lunge: the burst decays, but the lunge can be steered a bit
    const dec = Math.exp(-6 * dt);
    p.vel.x *= dec; p.vel.z *= dec;
    p.vel.x += dir.x * 5 * dt;
    p.vel.z += dir.z * 5 * dt;
  } else if (wantMove) {
    const nx = dir.x / dLen, nz = dir.z / dLen;
    const ss = clamp(typeof ctrl.speedScale === 'number' ? ctrl.speedScale : 1, 0.15, 1.25);
    const targetVx = nx * vmax * ss, targetVz = nz * vmax * ss;
    const accel = (playerSpeed(p) < vmax * 0.5 ? PLAYER.accel * 1.35 : PLAYER.accel);
    let svx = p.vel.x, svz = p.vel.z;
    const dvx = targetVx - svx, dvz = targetVz - svz;
    const dvl = Math.hypot(dvx, dvz);
    const maxStep = accel * dt;
    if (dvl > maxStep && dvl > 1e-6) {
      svx += (dvx / dvl) * maxStep;
      svz += (dvz / dvl) * maxStep;
    } else {
      svx = targetVx; svz = targetVz;
    }
    p.vel.x = svx; p.vel.z = svz;

    // sharp cut detection: direction change > 105 deg at speed > 65% of max
    const curSpeed = playerSpeed(p);
    if (curSpeed > vmax * PLAYER.cutSpeedFrac || p.ult.active === 'phantom') {
      const curAng = Math.atan2(p.vel.z, p.vel.x);
      const newAng = Math.atan2(nz, nx);
      if (Math.abs(angleDelta(curAng, newAng)) > PLAYER.cutAngle) {
        p.brakeTimer = PLAYER.cutBrakeTime;
        // brake: kill most of the old momentum in 0.16s
        p.vel.x *= 0.35; p.vel.z *= 0.35;
        p.vel.x += nx * vmax * 0.72; p.vel.z += nz * vmax * 0.72;
        ev.push({ type: 'cut', playerId: p.id, team: p.team, x: p.pos.x, z: p.pos.z, angle: newAng });
      }
    }
  }

  // braking when no input
  if (!wantMove && p.state !== PSTATE.SLIDE) {
    const dec = Math.exp(-PLAYER.decel / vmax * 2.2 * dt);
    p.vel.x *= dec; p.vel.z *= dec;
    if (playerSpeed(p) < 0.15) { p.vel.x = 0; p.vel.z = 0; }
  }

  // clamp to max speed (slide / lunge bursts are allowed above it)
  const cap = (p.state === PSTATE.SLIDE || p.state === PSTATE.TACKLE) ? vmax * 1.55 : vmax;
  const sp = playerSpeed(p);
  if (sp > cap) {
    p.vel.x *= cap / sp;
    p.vel.z *= cap / sp;
  }

  p.pos.x += p.vel.x * dt;
  p.pos.z += p.vel.z * dt;

  // facing turns toward velocity direction (or input direction)
  if (sp > 0.4) {
    const targetAng = Math.atan2(p.vel.z, p.vel.x);
    const turnRate = (p.isGK ? 6 : 11) * dt;
    const d = angleDelta(p.facingAngle, targetAng);
    p.facingAngle += clamp(d, -turnRate, turnRate);
    p.facing.x = Math.cos(p.facingAngle);
    p.facing.z = Math.sin(p.facingAngle);
  } else if (wantMove) {
    const targetAng = Math.atan2(dir.z, dir.x);
    const d = angleDelta(p.facingAngle, targetAng);
    p.facingAngle += clamp(d, -10 * dt, 10 * dt);
    p.facing.x = Math.cos(p.facingAngle);
    p.facing.z = Math.sin(p.facingAngle);
  }

  // stride phase: a step every strideLength meters
  const prevPhase = p.stridePhase;
  if (sp > 0.5) {
    p.stridePhase += (sp * dt / PLAYER.strideLength) * Math.PI;
    if (p.stridePhase > Math.PI * 2) p.stridePhase -= Math.PI * 2;
    const crossed = Math.floor(p.stridePhase / Math.PI) !== Math.floor(prevPhase / Math.PI)
      || (p.stridePhase < prevPhase); // wrap
    p.stepEvent = crossed;
    if (crossed) ev.push({ type: 'step', playerId: p.id, team: p.team, phase: p.stridePhase });
  } else {
    // settle phase
    p.stridePhase = 0;
    p.stepEvent = false;
  }

  if (p.state === PSTATE.IDLE && sp > 0.6) p.state = PSTATE.RUN;
  if (p.state === PSTATE.RUN && sp <= 0.6) p.state = PSTATE.IDLE;

  return ev;
}

export function startStandingTackle(p, aim) {
  if (p.cooldown > 0 || p.tackleCooldown > 0) return false;
  if (p.state === PSTATE.SLIDE || p.state === PSTATE.RECOVER || p.state === PSTATE.STUN) return false;
  p.state = PSTATE.TACKLE;
  p.stateTimer = 0.22;
  const dx = aim ? aim.x : p.facing.x;
  const dz = aim ? aim.z : p.facing.z;
  const l = Math.hypot(dx, dz) || 1;
  const burst = 7.4;
  p.vel.x = (dx / l) * burst;
  p.vel.z = (dz / l) * burst;
  p.tackleCooldown = PLAYER.standingTackleCooldown + 0.22;
  p.tackleHit = false;
  return true;
}

export function startSlide(p, aim) {
  if (p.cooldown > 0 || p.tackleCooldown > 0) return false;
  if (p.state === PSTATE.SLIDE || p.state === PSTATE.RECOVER || p.state === PSTATE.STUN) return false;
  p.state = PSTATE.SLIDE;
  p.stateTimer = 0.5;
  p.tackleCooldown = 1.2;
  const dx = aim ? aim.x : p.facing.x;
  const dz = aim ? aim.z : p.facing.z;
  const l = Math.hypot(dx, dz) || 1;
  const burst = 10.5;
  p.vel.x = (dx / l) * burst;
  p.vel.z = (dz / l) * burst;
  p.facing.x = dx / l;
  p.facing.z = dz / l;
  p.facingAngle = Math.atan2(p.facing.z, p.facing.x);
  p.tackleHit = false;
  return true;
}

export function stunPlayer(p, seconds) {
  p.state = PSTATE.STUN;
  p.stateTimer = seconds;
  p.vel.x *= 0.2;
  p.vel.z *= 0.2;
}

/** Foul check for a slide tackle. Returns null or {angleDeg, reason}. */
export function detectFoul(tackler, opponent, ball, touchRadius = PLAYER.kickRadius) {
  if (tackler.state !== PSTATE.SLIDE) return null;
  if (opponent.ult && opponent.ult.shieldTime > 0) return null;
  const d = vdistXZ(tackler.pos, opponent.pos);
  if (d > PLAYER.radius * 2 + 0.18) return null;
  // contact with the body must happen BEFORE touching the ball
  const dBall = vdistXZ(tackler.pos, ball.pos);
  if (dBall < touchRadius * 0.95) return null; // ball was played first
  // angle: opponent facing vs direction to the tackler (from behind = > 110 deg)
  const dx = tackler.pos.x - opponent.pos.x;
  const dz = tackler.pos.z - opponent.pos.z;
  const l = Math.hypot(dx, dz) || 1;
  const dot = (dx / l) * opponent.facing.x + (dz / l) * opponent.facing.z;
  const angle = (Math.acos(clamp(dot, -1, 1)) * 180) / Math.PI;
  if (angle > (PLAYER.foulAngle * 180) / Math.PI) {
    return { angleDeg: angle, reason: 'slide_from_behind' };
  }
  return null;
}

/** Resolve soft body pushing between two players (no overlapping). */
export function resolveBodies(players) {
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      const minD = PLAYER.radius * 2;
      if (d > 1e-5 && d < minD) {
        const nx = dx / d, nz = dz / d;
        // stronger player pushes the weaker one more
        const sa = (a.stats.def + a.stats.pac) / 2 || 60;
        const sb = (b.stats.def + b.stats.pac) / 2 || 60;
        const wa = sa / (sa + sb);
        const sep = (minD - d) * 0.55; // soft push: most of the overlap per tick
        a.pos.x -= nx * sep * (1 - wa);
        a.pos.z -= nz * sep * (1 - wa);
        b.pos.x += nx * sep * wa;
        b.pos.z += nz * sep * wa;
      }
    }
  }
}

/** Keep players inside the pitch bounds. */
export function clampToPitch(p, halfX, halfZ, margin = 0.5) {
  p.pos.x = clamp(p.pos.x, -halfX + margin, halfX - margin);
  p.pos.z = clamp(p.pos.z, -halfZ + margin, halfZ - margin);
}
