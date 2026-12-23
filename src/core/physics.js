// 120 Hz ball core: gravity, quadratic drag, full 3D Magnus, grip on bounce,
// rigid-body rolling impulse, walls, posts/crossbar (3D cylinders), goal net.
// Pure module: no three.js, no DOM.

import { BALL, PHYS, PITCH, GOAL, ARENAS } from './constants.js';
import { vcross, vdot, vlen, clamp, sphereVsCylinder, sphereVsCylinderZ } from './math.js';

export function createBall(x = 0, z = 0) {
  return {
    pos: { x, y: BALL.R, z },
    vel: { x: 0, y: 0, z: 0 },
    omega: { x: 0, y: 0, z: 0 },
    R: BALL.R,
    mass: BALL.mass,
    inNet: false,
    onGround: true,
    restTime: 0,
    lastTouch: null, // { team, playerId, at }
    wallBounceAt: -99,
    lastKickBy: null,
    scorers: null,
    goalAt: -1,
  };
}

export function resetBall(ball, x = 0, z = 0) {
  ball.pos.x = x; ball.pos.y = BALL.R; ball.pos.z = z;
  ball.vel.x = ball.vel.y = ball.vel.z = 0;
  ball.omega.x = ball.omega.y = ball.omega.z = 0;
  ball.inNet = false;
  ball.onGround = true;
  ball.restTime = 0;
  ball.lastTouch = null;
  ball.wallBounceAt = -99;
  ball.goalAt = -1;
}

export function ballSpeed(ball) {
  return Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
}

export function ballKinetic(ball) {
  // km/h and rpm approximations for HUD / replay telemetry
  const kmh = ballSpeed(ball) * 3.6;
  const rpm = (vlen(ball.omega) * 60) / (2 * Math.PI);
  return { kmh, rpm };
}

/**
 * Advance the ball by dt (call at FIXED_DT). Pushes event objects into `events`.
 * Events: {type:'bounce'|'wall'|'post'|'crossbar'|'net'|'goal', ...}
 */
export function stepBall(ball, dt, arena, events) {
  const ev = events || [];
  const v = ball.vel;
  const p = ball.pos;
  const w = ball.omega;

  // --- aerodynamic / body forces ---
  v.y += PHYS.gravity * dt;

  const speed = vlen(v);
  if (speed > 1e-4) {
    const dragK = BALL.kDrag;
    const aDrag = -dragK * speed;
    v.x += v.x * aDrag * dt;
    v.y += v.y * aDrag * dt;
    v.z += v.z * aDrag * dt;
  }

  // Magnus: a = k * (omega x v)
  const magnusK = BALL.kMagnus * (arena.magnus || 1);
  const cm = vcross(w, v);
  v.x += cm.x * magnusK * dt;
  v.y += cm.y * magnusK * dt;
  v.z += cm.z * magnusK * dt;

  // wind (arena-specific, above a height threshold)
  const wind = arena.wind;
  if (wind && p.y > wind.minY) {
    v.x += wind.x * dt;
    v.z += wind.z * dt;
  }

  // spin decay in flight
  const sd = Math.exp(-BALL.spinDecay * dt);
  w.x *= sd; w.y *= sd; w.z *= sd;

  // speed cap
  const sp2 = vlen(v);
  if (sp2 > BALL.maxSpeed) {
    const k = BALL.maxSpeed / sp2;
    v.x *= k; v.y *= k; v.z *= k;
  }

  // integrate
  p.x += v.x * dt;
  p.y += v.y * dt;
  p.z += v.z * dt;

  // --- ground contact ---
  const R = ball.R;
  if (p.y <= R) {
    p.y = R;
    const vyBefore = v.y;
    const impact = vyBefore < -PHYS.sleepVySpeed;
    if (impact) {
      v.y = -vyBefore * (arena.bounce || 0.7);
      ev.push({ type: 'bounce', x: p.x, z: p.z, speed: -vyBefore });
    } else if (vyBefore < 0) {
      v.y = 0;
      ball.onGround = true;
    }

    // rigid-body tangential impulse at contact point r = (0, -R, 0)
    // contact slip (xz) = v_horiz + (w.z*R, -w.x*R)
    const slipX = v.x + w.z * R;
    const slipZ = v.z - w.x * R;
    const slipLen = Math.hypot(slipX, slipZ);
    if (slipLen > 1e-4) {
      const jn = ball.mass * (impact ? 1 + (arena.bounce || 0.7) : 1) * Math.abs(vyBefore || 0) + ball.mass * 0.5;
      const jKill = (2 / 7) * ball.mass * slipLen;
      const jMax = (arena.frictionImpact || PHYS.groundMu) * jn;
      const j = Math.min(jKill, jMax);
      const ux = -slipX / slipLen, uz = -slipZ / slipLen;
      const Jx = ux * j, Jz = uz * j;
      v.x += Jx / ball.mass;
      v.z += Jz / ball.mass;
      const invI = 1 / (0.4 * ball.mass * R * R);
      // (r x J) / I  with r = (0,-R,0)
      w.x += (-R * Jz) * invI;
      w.z += (R * Jx) * invI;
    }

    // rolling resistance: higher arena.friction value (0.97 wet concrete) = more slip
    const spH = Math.hypot(v.x, v.z);
    if (spH > 1e-6) {
      const dec = (1 - (arena.friction ?? 0.92)) * 40 * dt;
      const k = Math.max(0, spH - dec) / spH;
      v.x *= k; v.z *= k;
    }
    const spinFr = Math.exp(-0.6 * dt);
    w.x *= spinFr; w.y *= spinFr; w.z *= spinFr;

    if (Math.abs(v.y) < 0.02) v.y = 0;
    if (Math.hypot(v.x, v.z) < 0.08) {
      ball.restTime += dt;
      if (ball.restTime > 0.25) { v.x = 0; v.z = 0; }
    } else {
      ball.restTime = 0;
    }
    ball.onGround = Math.abs(v.y) < 0.05;
  } else {
    ball.onGround = false;
  }

  collideWallsAndGoal(ball, dt, arena, ev);
  return ev;
}

function collideWallsAndGoal(ball, dt, arena, ev) {
  const p = ball.pos;
  const v = ball.vel;
  const w = ball.omega;
  const R = ball.R;
  const hx = PITCH.halfX, hz = PITCH.halfZ;
  const wallRest = arena.wallRest != null ? arena.wallRest : GOAL.wallRestitution;

  const inMouthZ = Math.abs(p.z) < GOAL.halfWidth - 0.02;
  const underBar = p.y < GOAL.height - 0.02;

  // side walls (z)
  if (p.z > hz - R) {
    p.z = hz - R;
    if (v.z > 0) {
      const hit = -v.z;
      v.z = -v.z * wallRest;
      // wall friction on tangential
      v.x *= 0.96;
      ev.push({ type: 'wall', side: 'z+', x: p.x, y: p.y, z: p.z, speed: hit });
    }
  } else if (p.z < -hz + R) {
    p.z = -hz + R;
    if (v.z < 0) {
      const hit = -v.z;
      v.z = -v.z * wallRest;
      v.x *= 0.96;
      ev.push({ type: 'wall', side: 'z-', x: p.x, y: p.y, z: p.z, speed: hit });
    }
  }

  // end walls (x) with goal mouth openings
  for (const s of [1, -1]) {
    if (s > 0) {
      if (p.x > hx - R) {
        const insideMouth = inMouthZ && underBar;
        if (insideMouth) {
          // ball is entering the goal: handle net further below
        } else if (!ball.inNet) {
          p.x = hx - R;
          if (v.x > 0) {
            const hit = v.x;
            v.x = -v.x * wallRest;
            ev.push({ type: 'wall', side: 'x+', x: p.x, y: p.y, z: p.z, speed: hit });
          }
        }
      }
    } else if (p.x < -hx + R) {
      const insideMouth = inMouthZ && underBar;
      if (insideMouth) {
        // entering goal at -x
      } else if (!ball.inNet) {
        p.x = -hx + R;
        if (v.x < 0) {
          const hit = -v.x;
          v.x = -v.x * wallRest;
          ev.push({ type: 'wall', side: 'x-', x: p.x, y: p.y, z: p.z, speed: hit });
        }
      }
    }
  }

  // --- goal posts (vertical cylinders) ---
  const restPost = 0.72;
  for (const sx of [1, -1]) {
    for (const sz of [1, -1]) {
      const c = sphereVsCylinder(p, R, sx * hx, sz * GOAL.halfWidth, 0, GOAL.height, GOAL.postRadius);
      if (c) {
        p.x += c.n.x * c.depth;
        p.y += c.n.y * c.depth;
        p.z += c.n.z * c.depth;
        const vn = vdot(v, c.n);
        if (vn < 0) {
          const j = -(1 + restPost) * vn;
          v.x += c.n.x * j; v.y += c.n.y * j; v.z += c.n.z * j;
          ev.push({ type: 'post', side: sx > 0 ? 'x+' : 'x-', speed: -vn, x: p.x, y: p.y, z: p.z });
        }
      }
    }
    // crossbar (horizontal cylinder along Z)
    const cb = sphereVsCylinderZ(p, R, sx * hx, GOAL.height, -GOAL.halfWidth, GOAL.halfWidth, GOAL.postRadius);
    if (cb) {
      p.x += cb.n.x * cb.depth;
      p.y += cb.n.y * cb.depth;
      p.z += cb.n.z * cb.depth;
      const vn = vdot(v, cb.n);
      if (vn < 0) {
        const j = -(1 + restPost) * vn;
        v.x += cb.n.x * j; v.y += cb.n.y * j; v.z += cb.n.z * j;
        ev.push({ type: 'crossbar', side: sx > 0 ? 'x+' : 'x-', speed: -vn, x: p.x, y: p.y, z: p.z });
      }
    }
  }

  // --- inside the net: soft walls, damping 0.25 retention, impulse to net vertices ---
  const inGoalVolume = Math.abs(p.x) > hx && Math.abs(p.z) < GOAL.halfWidth && p.y < GOAL.height;
  if (inGoalVolume) {
    ball.inNet = true;
    const s = Math.sign(p.x);
    const backX = s * (hx + GOAL.depth - R);
    if (s > 0 ? p.x > backX : p.x < backX) {
      p.x = backX;
      if (s * v.x > 0) {
        const hit = Math.abs(v.x);
        v.x *= -0.25;
        v.z *= 0.55;
        v.y *= 0.55;
        ev.push({ type: 'net', side: s > 0 ? 'x+' : 'x-', x: p.x, y: p.y, z: p.z, speed: hit });
      }
    }
    // net sides / roof
    const zLim = GOAL.halfWidth - R;
    if (p.z > zLim) { p.z = zLim; if (v.z > 0) { v.z *= -0.2; ev.push({ type: 'net', side: 'z+', x: p.x, y: p.y, z: p.z, speed: Math.abs(v.z) }); } }
    if (p.z < -zLim) { p.z = -zLim; if (v.z < 0) { v.z *= -0.2; ev.push({ type: 'net', side: 'z-', x: p.x, y: p.y, z: p.z, speed: Math.abs(v.z) }); } }
    const yLim = GOAL.height - R;
    if (p.y > yLim) { p.y = yLim; if (v.y > 0) { v.y *= -0.2; ev.push({ type: 'net', side: 'roof', x: p.x, y: p.y, z: p.z, speed: Math.abs(v.y) }); } }
    // heavy net drag
    const nd = Math.exp(-3.5 * dt);
    v.x *= nd; v.y *= nd; v.z *= nd;
    w.x *= nd; w.y *= nd; w.z *= nd;

    if (ball.goalAt < 0 && s * p.x > hx + R * 0.25) {
      ball.goalAt = 1;
      // team 0 attacks +X => goal at x = +hx is scored by team 0
      ev.push({ type: 'goal', team: s > 0 ? 0 : 1, x: p.x, y: p.y, z: p.z, speed: vlen(v) });
    }
  } else if (ball.inNet && Math.abs(p.x) < hx - R) {
    ball.inNet = false;
  }
}

/** Predict where the ball crosses the plane x = planeX (returns null if it never will). */
export function predictPlaneX(ball, planeX, arena, maxT = 3) {
  const b = {
    pos: { ...ball.pos }, vel: { ...ball.vel }, omega: { ...ball.omega },
    R: ball.R, mass: ball.mass, inNet: false, onGround: ball.onGround, restTime: 0,
  };
  const dt = 1 / 60;
  const direction = Math.sign(planeX - b.pos.x);
  if (direction === 0) return null;
  for (let t = 0; t < maxT; t += dt) {
    const prevX = b.pos.x;
    stepBall(b, dt, arena, []);
    if ((direction > 0 && b.pos.x >= planeX) || (direction < 0 && b.pos.x <= planeX)) {
      return { t, x: planeX, y: b.pos.y, z: b.pos.z, speed: vlen(b.vel), vx: b.vel.x };
    }
    if (b.vel.x * direction < -0.5) return null; // reversed before reaching plane
    void prevX;
  }
  return null;
}
