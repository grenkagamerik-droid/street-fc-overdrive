// Predicted shot trajectory arc (dashed neon line) shown while charging a shot.
// createShotArc(scene) -> { show(points), hide(), dispose() }

import * as THREE from 'three';

const N = 28;

export function createShotArc(scene) {
  const pos = new Float32Array(N * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setDrawRange(0, 0);
  const mat = new THREE.LineDashedMaterial({ color: 0x8ff0ff, dashSize: 0.45, gapSize: 0.3, transparent: true, opacity: 0.9, depthWrite: false });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.visible = false;
  scene.add(line);

  function show(points) {
    const n = Math.min(N, points ? points.length : 0);
    if (n < 2) { line.visible = false; return; }
    for (let i = 0; i < n; i++) {
      const p = points[i];
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    }
    geo.setDrawRange(0, n);
    geo.attributes.position.needsUpdate = true;
    line.computeLineDistances();
    line.visible = true;
  }
  function hide() { line.visible = false; }
  function dispose() { scene.remove(line); geo.dispose(); mat.dispose(); }

  return { show, hide, dispose };
}

/** Integrate a cheap ballistic preview (gravity + drag) for a charged shot. */
export function previewArc(pos, dir, speed, loft, spinY, points = []) {
  points.length = 0;
  let x = pos.x, y = pos.y, z = pos.z;
  let vx = dir.x * speed, vz = dir.z * speed;
  let vy = (loft || 0) * speed * 0.55 + 1.6;
  const dt = 0.045;
  for (let i = 0; i < N; i++) {
    points.push({ x, y, z });
    const sp = Math.hypot(vx, vy, vz) || 1e-3;
    const drag = 0.0032 * sp;
    vx -= vx * drag * dt;
    vz -= vz * drag * dt;
    vy += (-19.6 - vy * drag) * dt;
    // sidespin bows the preview sideways (Magnus direction)
    const bow = (spinY || 0) * 2.2 * dt;
    vx += -vz * bow;
    vz += vx * bow;
    x += vx * dt; y += vy * dt; z += vz * dt;
    if (y < 0.1) { points.push({ x, y: 0.1, z }); break; }
  }
  return points;
}
