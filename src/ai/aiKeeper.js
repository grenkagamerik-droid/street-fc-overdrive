// Goalkeeper AI: interception arc, shot prediction with spin, honest reaction delay,
// catch vs parry, 1v1 rush. Pure module (no three.js, no DOM).

import { PITCH, GOAL, PLAYER, BALL } from '../core/constants.js';
import { clamp, vdistXZ, vlen, pointSegDist } from '../core/math.js';
import { predictPlaneX } from '../core/physics.js';

export function createKeeperAI(cfg = {}) {
  return {
    reactionMin: cfg.reactionMin ?? 0.1,
    reactionMax: cfg.reactionMax ?? 0.19,
    reach: cfg.reach ?? 1.05,
    catchSpeed: cfg.catchSpeed ?? 21,
    speedMult: cfg.speedMult ?? 1.0,
    state: {
      reacting: false,
      reactionTimer: 0,
      targetX: 0,
      targetZ: 0,
      holdTimer: 0,
      holdingBall: false,
      parryCooldown: 0,
      lastShotId: -1,
    },
  };
}

export function resetKeeperAI(k) {
  k.state.reacting = false;
  k.state.reactionTimer = 0;
  k.state.holdTimer = 0;
  k.state.holdingBall = false;
  k.state.parryCooldown = 0;
  k.state.lastShotId = -1;
}

/** Stand on the bisector arc between the ball and both posts, 1.3-3.0 m off the line. */
export function keeperArcSpot(state, gk) {
  const dir = gk.team === 0 ? -1 : 1; // own goal is at dir * halfX
  const gx = dir * PITCH.halfX;
  const ball = state.ball;
  const dx = ball.pos.x - gx;
  const dz = ball.pos.z;
  const len = Math.hypot(dx, dz) || 1;
  const out = clamp(1.3 + (len / 30) * 1.4, 1.3, 3.0);
  const x = gx + (dx / len) * out;
  const z = clamp((dz / len) * out, -GOAL.halfWidth + 0.35, GOAL.halfWidth - 0.35);
  return { x, z };
}

/** Move the keeper, save shots, release the ball after a catch. */
export function updateKeeper(state, gk, k, dt) {
  const ball = state.ball;
  const dir = gk.team === 0 ? -1 : 1; // own goal side
  const gx = dir * PITCH.halfX;
  const st = k.state;

  if (st.parryCooldown > 0) st.parryCooldown -= dt;

  // holding the ball after a catch: 0.8 s later pass to a free mate
  if (st.holdingBall) {
    st.holdTimer -= dt;
    ball.vel.x = ball.vel.y = ball.vel.z = 0;
    ball.pos.x = gk.pos.x + gk.facing.x * 0.6;
    ball.pos.z = gk.pos.z + gk.facing.z * 0.6;
    ball.pos.y = BALL.R;
    if (st.holdTimer <= 0) {
      st.holdingBall = false;
      releaseBall(state, gk);
    }
    return;
  }

  // shot detection: ball travelling toward our goal with pace.
  // Once committed, keep tracking with hysteresis so a slowing ball is not given up on.
  const speedToGoal = dir * ball.vel.x;
  const towardGoal = st.reacting ? speedToGoal > 3.5 : speedToGoal > 9.5;
  const inRange = Math.abs(ball.pos.x - gx) < 26;
  if (towardGoal && inRange && !(ball.lastTouch && ball.lastTouch.team === gk.team)) {
    if (!st.reacting) {
      // honest reaction delay: worse DEF and closer shots => less time
      const skill = clamp((gk.stats.def - 40) / 60, 0, 1);
      const distFactor = clamp(1 - Math.abs(ball.pos.x - gx) / 30, 0.3, 1);
      const r = k.reactionMax - (k.reactionMax - k.reactionMin) * skill * distFactor;
      st.reacting = true;
      st.reactionTimer = r;
    }
    st.reactionTimer -= dt;
    if (st.reactionTimer <= 0) {
      // re-predict every tick and keep trying to reach the ball until it is past us
      const hit = shotTarget(ball, gx, state.arena, gk);
      if (hit) {
        const stepOut = clamp(0.45 + (1 - clamp(hit.t, 0, 1)) * 1.6, 0.4, 2.4);
        st.targetX = gx - dir * stepOut;
        st.targetZ = clamp(hit.z, -GOAL.halfWidth - 0.25, GOAL.halfWidth + 0.25);
        if (!trySave(state, gk, k, hit)) {
          if (Math.abs(ball.pos.x - gx) < 1.6) {
            st.reacting = false;
            st.reactionTimer = 0;
          }
        }
      } else {
        st.reacting = false;
        st.reactionTimer = 0;
        const spot = keeperArcSpot(state, gk);
        st.targetX = spot.x;
        st.targetZ = spot.z;
      }
      return;
    }
  } else {
    st.reacting = false;
    st.reactionTimer = 0;
    const spot = keeperArcSpot(state, gk);
    st.targetX = spot.x;
    st.targetZ = spot.z;
  }

  // 1v1: attacker with the ball inside our area and no defender nearby → rush out
  if (st.reacting) return;
  // claim a slow loose ball rolling right next to the keeper
  {
    const sp2 = Math.hypot(ball.vel.x, ball.vel.z);
    const ownTouch = ball.lastTouch && ball.lastTouch.team === gk.team;
    const fromBehind = dir * (ball.pos.x - gx) > 0; // already behind the goal line area
    if (!st.holdingBall && sp2 < 4.5 && !ownTouch && !fromBehind && vdistXZ(gk.pos, ball.pos) < 1.25) {
      st.holdingBall = true;
      st.holdTimer = 0.8;
      ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
      ball.omega.x = 0; ball.omega.y = 0; ball.omega.z = 0;
      ball.lastTouch = { team: gk.team, playerId: gk.id, at: state.time };
      state.events.push({ type: 'keeper', mode: 'catch', team: gk.team, playerId: gk.id });
      return;
    }
  }
  const nearestOpp = nearestOpponentToBall(state, gk);
  if (nearestOpp && dir * nearestOpp.pos.x > PITCH.halfX - 7.5) {
    const d = vdistXZ(nearestOpp.pos, gk.pos);
    const oppHasBall = ball.lastTouch && ball.lastTouch.team !== gk.team && vdistXZ(nearestOpp.pos, ball.pos) < 1.4;
    const noDef = state.players.every((p) => p.team !== gk.team || p.isGK || vdistXZ(p.pos, nearestOpp.pos) > 4.5);
    if (oppHasBall && noDef) {
      st.targetX = nearestOpp.pos.x + dir * -0.9;
      st.targetZ = nearestOpp.pos.z * 0.55;
    }
  }
}

function shotTarget(ball, gx, arena, gk) {
  const hit = predictPlaneX(ball, gx, arena, 2.4);
  if (!hit) return null;
  if (Math.abs(hit.z) > GOAL.halfWidth + 0.6) return null;
  if (hit.y > GOAL.height + 0.4) return null;
  return { t: hit.t, y: hit.y, z: hit.z, speed: hit.speed, gk };
}

function trySave(state, gk, k, hit) {
  const ball = state.ball;
  const speed = vlen(ball.vel);
  const reachZ = k.reach * (1 + (gk.stats.def - 60) * 0.005);
  const dz = Math.abs(ball.pos.z - gk.pos.z);
  const dx = Math.abs(ball.pos.x - gk.pos.x);
  const vertical = ball.pos.y < GOAL.height - 0.05;
  if (!vertical) return false;
  if (dz > reachZ + 0.15 || dx > 1.7) return false;
  const ownSign = gk.team === 0 ? -1 : 1;
  if (Math.sign(ball.vel.x) !== ownSign) return false; // must be moving at our goal
  if (k.state.parryCooldown > 0) return true;

  // a shot hit straight at the keeper's body is held even when it is hit hard;
  // only real dives (far from the body) end in a rebound
  const comfortable = dz < reachZ * 0.6 && ball.pos.y < 1.6;
  if (speed < k.catchSpeed || (comfortable && speed < k.catchSpeed * 1.75)) {
    k.state.holdingBall = true;
    k.state.holdTimer = 0.8;
    k.state.reacting = false;
    ball.vel.x = 0; ball.vel.y = 0; ball.vel.z = 0;
    ball.omega.x = 0; ball.omega.y = 0; ball.omega.z = 0;
    ball.lastTouch = { team: gk.team, playerId: gk.id, at: state.time };
    state.events.push({ type: 'keeper', mode: 'catch', team: gk.team, playerId: gk.id });
    return true;
  }
  // parry: away to the flank / over the bar, never to a striker's feet
  const side = hit.z >= 0 ? 1 : -1;
  const v = Math.max(9, speed * 0.42);
  ball.vel.x = -Math.sign(ball.vel.x) * v * 0.42;
  ball.vel.y = 4.8 + (ball.pos.y < 0.6 ? 1.2 : 0);
  ball.vel.z = side * (9 + speed * 0.22);
  ball.lastTouch = { team: gk.team, playerId: gk.id, at: state.time };
  k.state.parryCooldown = 0.35;
  k.state.reacting = false;
  state.events.push({ type: 'keeper', mode: 'parry', team: gk.team, playerId: gk.id, x: ball.pos.x, z: ball.pos.z });
  return true;
}

function releaseBall(state, gk) {
  const ball = state.ball;
  const mates = state.players.filter((p) => p.team === gk.team && p.id !== gk.id);
  const dir = gk.team === 0 ? 1 : -1;
  // pick the most open mate ahead
  let best = mates[0], bestScore = -Infinity;
  for (const m of mates) {
    const d = vdistXZ(gk.pos, m.pos) || 1;
    const openness = state.players.filter((o) => o.team !== gk.team).reduce((acc, o) => {
      const s = pointSegDist(o.pos.x, o.pos.z, gk.pos.x, gk.pos.z, m.pos.x, m.pos.z);
      return Math.min(acc, clamp(s.dist / 2.5, 0, 1));
    }, 1);
    const score = openness * 0.7 + (d / 25) * 0.3 + (dir * (m.pos.x - gk.pos.x)) / 60;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  const dx = best.pos.x - gk.pos.x + best.vel.x * 0.4;
  const dz = best.pos.z - gk.pos.z + best.vel.z * 0.4;
  const dist = Math.hypot(dx, dz) || 1;
  const speed = clamp(dist * 0.9 + 8, 11, 19);
  const l = dist;
  ball.vel.x = (dx / l) * speed;
  ball.vel.z = (dz / l) * speed;
  ball.vel.y = 1.4;
  ball.lastTouch = { team: gk.team, playerId: gk.id, at: state.time };
  ball.noTouchUntil = state.time + 0.35;
  gk.aiTimer = 0;
  state.events.push({ type: 'keeper', mode: 'release', team: gk.team, playerId: gk.id, targetId: best.id });
}

function nearestOpponentToBall(state, gk) {
  let best = null, bestD = Infinity;
  for (const p of state.players) {
    if (p.team === gk.team || p.isGK) continue;
    const d = vdistXZ(p.pos, state.ball.pos);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Control object for the keeper: move toward the AI target spot. */
export function keeperControl(state, gk, k) {
  const st = k.state;
  const dx = st.targetX - gk.pos.x;
  const dz = st.targetZ - gk.pos.z;
  const d = Math.hypot(dx, dz);
  if (st.holdingBall || d < 0.08) return { dir: { x: 0, z: 0 }, sprint: false, jockey: false };
  const sp = Math.min(1, d / 0.6);
  return { dir: { x: dx / d, z: dz / d }, sprint: d > 2.4 && gk.stamina > 5, jockey: false, speedScale: (0.35 + 0.65 * sp) * k.speedMult };
}

export { PLAYER };
