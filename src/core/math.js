// Pure math helpers (vectors as {x,y,z}, no three.js).

export const TAU = Math.PI * 2;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
export const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);

export const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const vcopy = (a) => ({ x: a.x, y: a.y, z: a.z });
export const vset = (o, x, y, z) => { o.x = x; o.y = y; o.z = z; return o; };
export const vadd = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vscale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vaddScaled = (a, b, s) => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const vcross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const vlen = (a) => Math.hypot(a.x, a.y, a.z);
export const vlen2 = (a) => a.x * a.x + a.y * a.y + a.z * a.z;
export const vlenXZ = (a) => Math.hypot(a.x, a.z);
export const vdist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vdistXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function vnorm(a) {
  const l = vlen(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l, z: a.z / l } : { x: 0, y: 0, z: 0 };
}
export function vnormXZ(a) {
  const l = Math.hypot(a.x, a.z);
  return l > 1e-9 ? { x: a.x / l, y: 0, z: a.z / l } : { x: 0, y: 0, z: 0 };
}

export const angleOfXZ = (v) => Math.atan2(v.z, v.x);
export const dirFromAngle = (a) => ({ x: Math.cos(a), y: 0, z: Math.sin(a) });

/** Signed smallest difference between two angles, in (-PI, PI]. */
export function angleDelta(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

/** Move angle `from` toward `to` by at most maxStep. */
export function angleApproach(from, to, maxStep) {
  const d = angleDelta(from, to);
  if (Math.abs(d) <= maxStep) return to;
  return from + Math.sign(d) * maxStep;
}

/** Distance from point to segment (all in XZ plane if useXZ). */
export function pointSegDist(px, pz, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az;
  const l2 = abx * abx + abz * abz;
  let t = l2 > 1e-9 ? ((px - ax) * abx + (pz - az) * abz) / l2 : 0;
  t = clamp01(t);
  const cx = ax + abx * t, cz = az + abz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t, cx, cz };
}

/**
 * Critically damped spring (Game Programming Gems / Unity SmoothDamp).
 * state is mutated: { value, vel }. Returns new value.
 */
export function smoothDamp(state, target, smoothTime, dt) {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = state.value - target;
  const temp = (state.vel + omega * change) * dt;
  state.vel = (state.vel - omega * temp) * exp;
  state.value = target + (change + temp) * exp;
  return state.value;
}

/** Vector form: state = {value:{x,y,z}, vel:{x,y,z}} */
export function smoothDampVec(state, target, smoothTime, dt) {
  const omega = 2 / Math.max(1e-4, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const out = state.value;
  for (const k of ['x', 'y', 'z']) {
    const change = out[k] - target[k];
    const temp = (state.vel[k] + omega * change) * dt;
    state.vel[k] = (state.vel[k] - omega * temp) * exp;
    out[k] = target[k] + (change + temp) * exp;
  }
  return out;
}

/**
 * Sphere (point p, radius r) vs vertical cylinder segment (cx,cz, y0..y1, radius R).
 * Returns null or { n:{x,y,z}, depth, cx, cy, cz } where n points from cylinder to sphere.
 */
export function sphereVsCylinder(p, r, cx, cz, y0, y1, R) {
  const cy = clamp(p.y, y0, y1);
  const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
  const d = Math.hypot(dx, dy, dz);
  const minD = r + R;
  if (d >= minD || d < 1e-9) return null;
  return {
    n: { x: dx / d, y: dy / d, z: dz / d },
    depth: minD - d,
    cx, cy, cz,
  };
}

/**
 * Sphere vs horizontal cylinder along Z axis: center (cx, cy), radius R, z in [z0,z1].
 */
export function sphereVsCylinderZ(p, r, cx, cy, z0, z1, R) {
  const cz = clamp(p.z, z0, z1);
  const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
  const d = Math.hypot(dx, dy, dz);
  const minD = r + R;
  if (d >= minD || d < 1e-9) return null;
  return {
    n: { x: dx / d, y: dy / d, z: dz / d },
    depth: minD - d,
  };
}

/** Reflect velocity against normal with restitution, returns removed normal speed. */
export function reflect(v, n, restitution) {
  const vn = vdot(v, n);
  if (vn > 0) return 0;
  const j = -(1 + restitution) * vn;
  v.x += n.x * j;
  v.y += n.y * j;
  v.z += n.z * j;
  return -vn;
}

export function randRange(rng, a, b) {
  return a + (b - a) * rng();
}

/** Deterministic PRNG (mulberry32) used for reproducible tests / gacha. */
export function makeRng(seed = 1) {
  let s = seed >>> 0;
  const fn = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  fn.seed = () => s;
  return fn;
}
