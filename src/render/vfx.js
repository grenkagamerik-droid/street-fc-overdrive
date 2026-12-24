// vfx.js — pooled 3D particle / effect system (Street FC: Overdrive, Three.js r170, zero assets).
//   const vfx = createVFX(scene, { quality: 'ultra' | 'standard' | 'eco', maxParticles });
//   vfx.spawn(type, pos, params)      type: 'dust' | 'sparks' | 'confetti' | 'smoke' | 'neon' | 'debris' | 'trail'
//       pos: {x,y,z} | Vector3; params: { color, count, speed, size, life, gravity, spread, dir:{x,y,z}, up }
//   vfx.setBallTrail(on, color)       toggle the per-frame ball trail emitter
//   vfx.updateBall(pos, speed, dt)    feed ball state each frame; trail spawns while speed > 8 m/s
//   vfx.shockwave(type, pos, params)  expanding additive ring: 'keep' | 'ult' | 'goal' | 'panna' | default
//   vfx.update(dt)                    advance + recycle (O(active), no allocations); call once per frame
//   vfx.setQuality(q)                 'eco' halves emitted counts, drops additive glow and shrinks the pool
//   vfx.clear()                       kill everything instantly (screen change)
//   vfx.dispose()                     detach from scene and free geometries / materials
//
// Storage: two Points pools (alpha 'soft' for dust/smoke, additive 'glow' for sparks/neon/trail), one InstancedMesh
// each for confetti and debris, and a pool of additive rings. All preallocated; spawn() only writes free slots and
// update() swap-removes dead entries. Point colors are raw sRGB (frame buffer write); instance/ring colors use THREE.Color.

import * as THREE from 'three';

const TAU = Math.PI * 2, FLOOR = 0.02, EMPTY = {};
const rnd = Math.random, rand = (a, b) => a + (b - a) * rnd();
const finite = (v, d) => (typeof v === 'number' && v === v && v < 1e9 && v > -1e9 ? v : d);

function putColor(arr, o, hex, mul) {
  arr[o] = (hex >> 16 & 255) / 255 * mul;
  arr[o + 1] = (hex >> 8 & 255) / 255 * mul;
  arr[o + 2] = (hex & 255) / 255 * mul;
}
function swap3(a, x, y) { const i = x * 3, j = y * 3; for (let k = 0; k < 3; k++) { const t = a[i + k]; a[i + k] = a[j + k]; a[j + k] = t; } }
function swap1(a, x, y) { const t = a[x]; a[x] = a[y]; a[y] = t; }
function swapEntry(p, a, b) {
  const f3 = p.f3, f1 = p.f1;
  for (let k = 0; k < f3.length; k++) swap3(f3[k], a, b);
  for (let k = 0; k < f1.length; k++) swap1(f1[k], a, b);
}

const POINT_VS = `
attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
uniform float uScale;
varying vec3 vColor; varying float vAlpha;
void main() {
  vColor = aColor; vAlpha = aAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * uScale * projectionMatrix[1][1] / max(0.1, -mv.z), 0.0, 512.0);
  gl_Position = projectionMatrix * mv;
}`;
const POINT_FS = `
varying vec3 vColor; varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  float d = dot(c, c) * 4.0;
  if (d > 1.0) discard;
  float a = 1.0 - d;
  gl_FragColor = vec4(vColor, a * a * vAlpha);
}`;

const QUALITY = {
  ultra: { pool: 1, count: 1, additive: true, scale: 460, rings: 8 },
  standard: { pool: 0.72, count: 1, additive: true, scale: 420, rings: 6 },
  eco: { pool: 0.36, count: 0.5, additive: false, scale: 380, rings: 4 },
};

// pool 0 = soft (alpha), pool 1 = glow (additive). gravity < 0 falls, > 0 rises.
const SPRITE_DEFS = {
  dust: { pool: 0, count: 10, speed: 1, up: 0.75, gravity: -0.5, spread: 1.1, size: [0.45, 0.85], life: [0.45, 0.8], alpha: 0.5, color: 0xc9bda8, drag: 2.4, grow: 0.9, shrink: 0, bias: 0.5, jitter: 0.18 },
  smoke: { pool: 0, count: 12, speed: 0.5, up: 0.5, gravity: 0.3, spread: 0.8, size: [1.4, 2.5], life: [1.5, 2.6], alpha: 0.45, color: 0x24242c, drag: 1.3, grow: 0.85, shrink: 0, bias: 0.3, jitter: 0.6 },
  sparks: { pool: 1, count: 16, speed: 9, up: 2.4, gravity: -16, spread: 4.5, size: [0.1, 0.2], life: [0.22, 0.42], alpha: 1, color: 0xffd45c, drag: 0.8, grow: 0, shrink: 0.8, bias: 0.75, jitter: 0.05 },
  neon: { pool: 1, count: 26, speed: 5.5, up: 0.35, gravity: 0, spread: 4.2, size: [0.28, 0.5], life: [0.3, 0.55], alpha: 0.95, color: 0x39f2ff, drag: 3.4, grow: 0, shrink: 1, bias: 0.2, jitter: 0.08 },
  trail: { pool: 1, count: 1, speed: 0, up: 0, gravity: 0, spread: 0, size: [0.55, 0.55], life: [0.26, 0.26], alpha: 0.8, color: 0x39f2ff, drag: 0, grow: 0, shrink: 1, bias: 0, jitter: 0 },
};

const PALETTE = [0xff2e88, 0x00e5ff, 0xffe600, 0x7cff00, 0xb026ff];
const DEBRIS_TINT = [0x24242a, 0x2f2c28, 0x1b1b20, 0x3a352f];
const RING_PRESET = {
  ult: { r0: 0.5, r1: 4.6, life: 0.52, color: 0x39f2ff },
  keep: { r0: 0.35, r1: 2.6, life: 0.34, color: 0xffe066 },
  goal: { r0: 0.6, r1: 5.5, life: 0.55, color: 0xffffff },
  panna: { r0: 0.3, r1: 2.2, life: 0.38, color: 0xff5ad6 },
};
const RING_DEFAULT = { r0: 0.4, r1: 3.2, life: 0.42, color: 0xffffff };

const _dummy = new THREE.Object3D(), _color = new THREE.Color();

function writeMatrix(mesh, i, x, y, z, rx, ry, rz, s) {
  _dummy.position.set(x, y, z); _dummy.rotation.set(rx, ry, rz); _dummy.scale.setScalar(s); _dummy.updateMatrix();
  mesh.setMatrixAt(i, _dummy.matrix);
}
function hideMatrix(mesh, i) {
  _dummy.scale.setScalar(0); _dummy.updateMatrix(); mesh.setMatrixAt(i, _dummy.matrix);
}

function makePointPool(cap, additive, floor) {
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(cap * 3), col = new Float32Array(cap * 3);
  const size = new Float32Array(cap), alpha = new Float32Array(cap);
  const aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aCol = new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage);
  const aSize = new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage);
  const aAlpha = new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', aPos); geom.setAttribute('aColor', aCol);
  geom.setAttribute('aSize', aSize); geom.setAttribute('aAlpha', aAlpha);
  geom.setDrawRange(0, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 420 } }, vertexShader: POINT_VS, fragmentShader: POINT_FS,
    transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  const pool = {
    points, geom, mat, cap, effCap: cap, count: 0, floor, additive,
    pos, col, size, alpha, aPos, aCol, aSize, aAlpha,
    vel: new Float32Array(cap * 3), life: new Float32Array(cap), maxLife: new Float32Array(cap),
    grav: new Float32Array(cap), drag: new Float32Array(cap), baseSize: new Float32Array(cap),
    sizeK: new Float32Array(cap), alphaBase: new Float32Array(cap),
  };
  pool.f3 = [pool.pos, pool.col, pool.vel];
  pool.f1 = [pool.size, pool.alpha, pool.life, pool.maxLife, pool.grav, pool.drag, pool.baseSize, pool.sizeK, pool.alphaBase];
  return pool;
}

function makeInstanced(geom, mat, cap, name) {
  const mesh = new THREE.InstancedMesh(geom, mat, cap);
  mesh.name = name; mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  _color.setHex(0xffffff);
  for (let i = 0; i < cap; i++) mesh.setColorAt(i, _color);
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < cap; i++) hideMatrix(mesh, i);
  mesh.count = 0;
  const inst = {
    mesh, cap, effCap: cap, count: 0,
    pos: new Float32Array(cap * 3), vel: new Float32Array(cap * 3), rot: new Float32Array(cap * 3),
    rvel: new Float32Array(cap * 3), life: new Float32Array(cap), maxLife: new Float32Array(cap),
    scale: new Float32Array(cap), phase: new Float32Array(cap), grav: new Float32Array(cap),
  };
  inst.f3 = [inst.pos, inst.vel, inst.rot, inst.rvel];
  inst.f1 = [inst.life, inst.maxLife, inst.scale, inst.phase, inst.grav];
  return inst;
}

function makeRings(cap) {
  const geom = new THREE.RingGeometry(0.82, 1, 40), list = [];
  for (let i = 0; i < cap; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.name = 'vfx-ring'; mesh.rotation.x = -Math.PI / 2; mesh.visible = mesh.frustumCulled = false;
    list.push({ mesh, mat, active: false, life: 1, maxLife: 1, r0: 0.4, r1: 3 });
  }
  return { geom, list };
}

function spawnSprite(pool, def, pos, params, qScale) {
  let count = Math.max(1, Math.round(finite(params.count != null ? params.count : def.count, def.count) * qScale));
  const room = pool.effCap - pool.count;
  if (room <= 0) return false;
  if (count > room) count = room;

  const px = finite(pos && pos.x, 0), py = finite(pos && pos.y, 0), pz = finite(pos && pos.z, 0);
  const speed = finite(params.speed, def.speed), up = finite(params.up, def.up), gravity = finite(params.gravity, def.gravity);
  const spread = Math.max(0, finite(params.spread, def.spread));
  const lifeParam = params.life != null ? Math.max(0.02, finite(params.life, 0.3)) : 0;
  const sizeParam = params.size != null ? Math.max(0.01, finite(params.size, 0.3)) : 0;
  const color = params.color != null ? (params.color | 0) : def.color;
  const dir = params.dir || null, bias = def.bias * speed, jit = def.jitter;
  const dx = dir ? finite(dir.x, 0) * bias : 0, dy = dir ? finite(dir.y, 0) * bias : 0, dz = dir ? finite(dir.z, 0) * bias : 0;
  const sizeK = def.grow - def.shrink;

  for (let i = 0; i < count; i++) {
    const idx = pool.count++, o = idx * 3;
    pool.pos[o] = px + rand(-jit, jit);
    pool.pos[o + 1] = Math.max(FLOOR, py + rand(-jit, jit) * 0.6);
    pool.pos[o + 2] = pz + rand(-jit, jit);
    const ang = rnd() * TAU, hr = (0.35 + rnd() * 0.65) * spread;
    pool.vel[o] = Math.cos(ang) * hr + dx + rand(-0.25, 0.25) * spread;
    pool.vel[o + 1] = up + rand(-0.45, 0.45) * spread + dy;
    pool.vel[o + 2] = Math.sin(ang) * hr + dz + rand(-0.25, 0.25) * spread;
    putColor(pool.col, o, color, rand(0.82, 1));
    const base = (sizeParam || rand(def.size[0], def.size[1])) * rand(0.82, 1.18);
    pool.baseSize[idx] = pool.size[idx] = base;
    pool.sizeK[idx] = sizeK;
    pool.alphaBase[idx] = pool.alpha[idx] = def.alpha;
    const l = lifeParam || rand(def.life[0], def.life[1]);
    pool.maxLife[idx] = pool.life[idx] = l;
    pool.grav[idx] = gravity * rand(0.85, 1.15);
    pool.drag[idx] = def.drag * rand(0.85, 1.15);
  }
  pool.aPos.needsUpdate = pool.aCol.needsUpdate = pool.aSize.needsUpdate = pool.aAlpha.needsUpdate = true;
  pool.geom.setDrawRange(0, pool.count);
  return true;
}

// kind 0 = confetti (neon palette, flutters down), kind 1 = debris (dark chips, tumbles + bounces)
function spawnInstanced(inst, pos, params, qScale, kind) {
  const debris = kind === 1, defCount = debris ? 14 : 80;
  let count = Math.max(1, Math.round(finite(params.count != null ? params.count : defCount, defCount) * qScale));
  const room = inst.effCap - inst.count;
  if (room <= 0) return false;
  if (count > room) count = room;

  const px = finite(pos && pos.x, 0), py = Math.max(debris ? FLOOR : 0, finite(pos && pos.y, 0)), pz = finite(pos && pos.z, 0);
  const spr = Math.max(0.2, finite(params.spread, debris ? 2.4 : 2.2));
  const up = Math.max(debris ? 0.3 : 0.5, finite(params.up, debris ? 2.4 : 2.6));
  const speed = finite(params.speed, debris ? 4.2 : 3.2);
  const lifeParam = params.life != null ? Math.max(0.1, finite(params.life, 1)) : 0;
  const grav = finite(params.gravity, debris ? -18 : -2.4);
  const hasColor = params.color != null, fixed = hasColor ? (params.color | 0) : 0;
  const dir = params.dir || null, bias = speed * 0.75;
  const dx = dir ? finite(dir.x, 0) * bias : 0, dy = dir ? finite(dir.y, 0) * bias : 0, dz = dir ? finite(dir.z, 0) * bias : 0;
  const palette = debris ? DEBRIS_TINT : PALETTE, spreadPos = debris ? 0.3 : 1;

  for (let i = 0; i < count; i++) {
    const idx = inst.count++, o = idx * 3;
    const ang = rnd() * TAU;
    const x = px + rand(-spr, spr) * spreadPos;
    const y = py + (debris ? rand(0.03, 0.25) : rand(0.8, 0.8 + up));
    const z = pz + rand(-spr, spr) * spreadPos;
    inst.pos[o] = x; inst.pos[o + 1] = y; inst.pos[o + 2] = z;
    if (debris) {
      const hr = rand(0.25, 1) * speed;
      inst.vel[o] = Math.cos(ang) * hr + dx; inst.vel[o + 1] = up * rand(0.6, 1.2) + dy; inst.vel[o + 2] = Math.sin(ang) * hr + dz;
      inst.rvel[o] = rand(-11, 11); inst.rvel[o + 1] = rand(-11, 11); inst.rvel[o + 2] = rand(-11, 11);
      inst.scale[idx] = rand(0.7, 1.4);
      inst.life[idx] = inst.maxLife[idx] = lifeParam || rand(0.7, 1.3);
    } else {
      inst.vel[o] = rand(-1.6, 1.6) + dx; inst.vel[o + 1] = rand(0.4, 3.2) + dy; inst.vel[o + 2] = rand(-1.6, 1.6) + dz;
      inst.rvel[o] = rand(-7, 7); inst.rvel[o + 1] = rand(-5, 5); inst.rvel[o + 2] = rand(-8, 8);
      inst.scale[idx] = rand(0.75, 1.35);
      inst.life[idx] = inst.maxLife[idx] = lifeParam || rand(2.6, 4.2);
      inst.phase[idx] = rnd() * TAU;
    }
    inst.rot[o] = rnd() * TAU; inst.rot[o + 1] = rnd() * TAU; inst.rot[o + 2] = rnd() * TAU;
    inst.grav[idx] = grav;
    _color.setHex(hasColor ? fixed : palette[(rnd() * palette.length) | 0]);
    inst.mesh.setColorAt(idx, _color);
    writeMatrix(inst.mesh, idx, x, y, z, inst.rot[o], inst.rot[o + 1], inst.rot[o + 2], inst.scale[idx]);
  }
  inst.mesh.count = inst.count;
  inst.mesh.instanceMatrix.needsUpdate = true;
  if (inst.mesh.instanceColor) inst.mesh.instanceColor.needsUpdate = true;
  return true;
}

function updatePool(pool, dt) {
  const { pos, size, alpha, vel, life, maxLife, grav, drag, baseSize, sizeK, alphaBase, floor } = pool;
  let n = pool.count;
  for (let i = 0; i < n;) {
    const l = life[i] - dt;
    if (l <= 0) { n--; if (i < n) swapEntry(pool, i, n); continue; }
    life[i] = l;
    const o = i * 3, dg = 1 / (1 + drag[i] * dt), vx = vel[o] * dg, vz = vel[o + 2] * dg;
    let vy = vel[o + 1] * dg + grav[i] * dt, y = pos[o + 1] + vy * dt;
    if (floor && y < FLOOR) { y = FLOOR; vy = 0; }
    vel[o] = vx; vel[o + 1] = vy; vel[o + 2] = vz;
    pos[o] += vx * dt; pos[o + 1] = y; pos[o + 2] += vz * dt;
    const r = l / maxLife[i], k = 1 - r, sz = baseSize[i] * (1 + sizeK[i] * k);
    size[i] = sz > 0 ? sz : 0;
    alpha[i] = alphaBase[i] * (k < 0.12 ? k / 0.12 : 1) * (r < 0.5 ? r * 2 : 1);
    i++;
  }
  pool.count = n;
  pool.aPos.needsUpdate = pool.aSize.needsUpdate = pool.aAlpha.needsUpdate = true;
  pool.geom.setDrawRange(0, n);
}

function updateInstanced(inst, dt, debris) {
  const { mesh, pos, vel, rot, rvel, life, maxLife, scale, phase, grav } = inst;
  let n = inst.count;
  for (let i = 0; i < n;) {
    const l = life[i] - dt;
    if (l <= 0) { n--; if (i < n) swapEntry(inst, i, n); continue; }
    life[i] = l;
    const o = i * 3, r = l / maxLife[i], k = 1 - r, dg = 1 / (1 + (debris ? 0.4 : 1.5) * dt);
    let vx = vel[o] * dg, vz = vel[o + 2] * dg, vy = vel[o + 1] + grav[i] * dt;
    let sx = vx, sz = vz;
    if (debris) { if (vy < -22) vy = -22; } else {
      if (vy < -1.15) vy = -1.15;
      sx += Math.sin(phase[i] + k * 9) * 0.75;
      sz += Math.cos(phase[i] * 1.7 + k * 7) * 0.6;
    }
    let x = pos[o] + sx * dt, y = pos[o + 1] + vy * dt, z = pos[o + 2] + sz * dt;
    if (y < FLOOR) {
      y = FLOOR;
      if (debris && vy < -0.5) { vy = -vy * 0.32; vx *= 0.55; vz *= 0.55; rvel[o] *= 0.5; rvel[o + 1] *= 0.5; rvel[o + 2] *= 0.5; }
      else { vy = 0; if (!debris) { vx *= 0.5; vz *= 0.5; } }
    }
    vel[o] = vx; vel[o + 1] = vy; vel[o + 2] = vz;
    pos[o] = x; pos[o + 1] = y; pos[o + 2] = z;
    rot[o] += rvel[o] * dt; rot[o + 1] += rvel[o + 1] * dt; rot[o + 2] += rvel[o + 2] * dt;
    const fade = r * (debris ? 6 : 5);
    writeMatrix(mesh, i, x, y, z, rot[o], rot[o + 1], rot[o + 2], scale[i] * (fade < 1 ? fade : 1));
    i++;
  }
  if (n !== inst.count) hideMatrix(mesh, n);
  inst.count = n;
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
}

function updateRings(rings, dt) {
  const list = rings.list;
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r.active) continue;
    r.life -= dt;
    if (r.life <= 0) { r.active = false; r.mesh.visible = false; continue; }
    const k = 1 - r.life / r.maxLife, e = 1 - (1 - k) * (1 - k), s = r.r0 + (r.r1 - r.r0) * e;
    r.mesh.scale.set(s, s, 1);
    r.mat.opacity = 0.95 * (1 - k) * (1 - k * 0.5);
  }
}

export function createVFX(scene, opts = {}) {
  const options = opts || {};
  let quality = QUALITY[options.quality] ? options.quality : 'standard';
  let countScale = 1, ringCap = 6, disposed = false;
  let trailOn = false, trailColor = 0x39f2ff, trailSize = 0.55, ballSpeed = 0;
  const ballPos = [0, 0, 0], trailPos = { x: 0, y: 0, z: 0 }, trailParams = { color: trailColor, size: trailSize, life: 0.26, count: 1 };

  const maxP = Math.max(32, Math.floor(finite(options.maxParticles, 900)));
  const soft = makePointPool(Math.round(maxP * 0.55), false, true);
  const glow = makePointPool(Math.round(maxP * 0.45), true, false);
  soft.points.name = 'vfx-soft'; glow.points.name = 'vfx-glow';
  const confetti = makeInstanced(new THREE.PlaneGeometry(0.09, 0.14),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), 150, 'vfx-confetti');
  const debris = makeInstanced(new THREE.BoxGeometry(0.07, 0.045, 0.1),
    new THREE.MeshBasicMaterial({ toneMapped: false }), 60, 'vfx-debris');
  const rings = makeRings(8);

  const objects = [soft.points, glow.points, confetti.mesh, debris.mesh];
  for (let i = 0; i < rings.list.length; i++) objects.push(rings.list[i].mesh);
  if (scene && typeof scene.add === 'function') for (let i = 0; i < objects.length; i++) scene.add(objects[i]);

  function applyQuality() {
    const q = QUALITY[quality];
    countScale = q.count; ringCap = q.rings;
    soft.effCap = Math.max(24, Math.round(soft.cap * q.pool));
    glow.effCap = Math.max(24, Math.round(glow.cap * q.pool));
    confetti.effCap = Math.max(8, Math.round(confetti.cap * q.pool));
    debris.effCap = Math.max(6, Math.round(debris.cap * q.pool));
    soft.mat.uniforms.uScale.value = glow.mat.uniforms.uScale.value = q.scale;
    if (glow.additive === q.additive) return;
    glow.additive = q.additive;
    const blend = q.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    glow.mat.blending = blend; glow.mat.needsUpdate = true;
    for (let i = 0; i < rings.list.length; i++) { const m = rings.list[i].mat; m.blending = blend; m.needsUpdate = true; }
  }
  applyQuality();

  function spawn(type, pos, params) {
    if (disposed) return false;
    const p = params || EMPTY;
    if (type === 'confetti') return spawnInstanced(confetti, pos, p, countScale, 0);
    if (type === 'debris') return spawnInstanced(debris, pos, p, countScale, 1);
    const def = SPRITE_DEFS[type];
    if (!def) return false;
    return spawnSprite(def.pool === 1 ? glow : soft, def, pos, p, countScale);
  }

  function setBallTrail(on, color) {
    trailOn = !!on;
    if (color != null) trailColor = color | 0;
    if (!trailOn) ballSpeed = 0;
  }

  function updateBall(pos, speed, dt) {
    if (disposed) return;
    if (pos) { ballPos[0] = finite(pos.x, 0); ballPos[1] = finite(pos.y, 0); ballPos[2] = finite(pos.z, 0); }
    ballSpeed = finite(speed, 0);
  }

  function shockwave(type, pos, params) {
    if (disposed) return false;
    const p = params || EMPTY, pre = RING_PRESET[type] || RING_DEFAULT, list = rings.list;
    let pick = -1, worst = 2;
    for (let i = 0; i < ringCap; i++) {
      const r = list[i];
      if (!r.active) { pick = i; break; }
      const f = r.life / r.maxLife;
      if (f < worst) { worst = f; pick = i; }
    }
    if (pick < 0) return false;
    const r = list[pick];
    r.r0 = Math.max(0.05, finite(p.r0, pre.r0));
    r.r1 = Math.max(r.r0 + 0.1, finite(p.r1 != null ? p.r1 : p.radius, pre.r1));
    r.maxLife = r.life = Math.max(0.05, finite(p.life, pre.life));
    r.mat.color.setHex(p.color != null ? (p.color | 0) : pre.color);
    r.mesh.position.set(finite(pos && pos.x, 0), Math.max(FLOOR + 0.01, finite(pos && pos.y, 0) + 0.03), finite(pos && pos.z, 0));
    r.mesh.scale.set(r.r0, r.r0, 1);
    r.mat.opacity = 0.95; r.mesh.visible = r.active = true;
    // "over" draws the ring on top of bodies: a ground ring is useless inside a crowd.
    const over = !!p.over; r.mat.depthTest = !over; r.mesh.renderOrder = over ? 9 : 0;
    return true;
  }

  function update(dt) {
    if (disposed) return;
    dt = finite(dt, 0);
    if (dt <= 0) return;
    if (dt > 0.1) dt = 0.1;
    if (trailOn && ballSpeed > 8) {
      trailPos.x = ballPos[0]; trailPos.y = ballPos[1]; trailPos.z = ballPos[2];
      trailParams.color = trailColor;
      trailParams.size = trailSize * (0.7 + 0.6 * Math.min(1, (ballSpeed - 8) / 14));
      spawnSprite(glow, SPRITE_DEFS.trail, trailPos, trailParams, 1);
    }
    ballSpeed = 0;
    updatePool(soft, dt);
    updatePool(glow, dt);
    updateRings(rings, dt);
    updateInstanced(confetti, dt, false);
    updateInstanced(debris, dt, true);
  }

  function setQuality(q) {
    if (!QUALITY[q]) return;
    quality = q;
    if (!disposed) applyQuality();
  }

  function clear() {
    soft.count = glow.count = 0;
    soft.geom.setDrawRange(0, 0);
    glow.geom.setDrawRange(0, 0);
    soft.aPos.needsUpdate = soft.aSize.needsUpdate = soft.aAlpha.needsUpdate = true;
    glow.aPos.needsUpdate = glow.aSize.needsUpdate = glow.aAlpha.needsUpdate = true;
    confetti.mesh.count = debris.mesh.count = confetti.count = debris.count = 0;
    for (let i = 0; i < rings.list.length; i++) {
      const r = rings.list[i];
      r.active = false; r.mesh.visible = false; r.mat.opacity = 0;
    }
    ballSpeed = 0;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    clear();
    if (scene && typeof scene.remove === 'function') for (let i = 0; i < objects.length; i++) scene.remove(objects[i]);
    soft.geom.dispose(); soft.mat.dispose();
    glow.geom.dispose(); glow.mat.dispose();
    confetti.mesh.geometry.dispose(); confetti.mesh.material.dispose();
    debris.mesh.geometry.dispose(); debris.mesh.material.dispose();
    rings.geom.dispose();
    for (let i = 0; i < rings.list.length; i++) rings.list[i].mat.dispose();
  }

  return { spawn, setBallTrail, updateBall, shockwave, update, setQuality, clear, dispose, get quality() { return quality; } };
}
