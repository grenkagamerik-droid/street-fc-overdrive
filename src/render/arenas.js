// Arenas — 5 procedural 3D street pitches: ground, LED boards, goals with nets,
// floodlights, skyline silhouettes and per-arena mood lighting.
// buildArena(scene, arenaPreset) -> { group, update(dt, t), kickNet(side, speed), kickWall(side, speed), dispose() }

import * as THREE from 'three';
import { PITCH, GOAL, ARENAS } from '../core/constants.js';
import { makeRng } from '../core/math.js';

const HALF_X = PITCH.halfX;
const HALF_Z = PITCH.halfZ;

function canvas2d(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}

function groundTexture(preset) {
  const W = 1024, H = 640;
  const { c, g } = canvas2d(W, H);
  const rng = makeRng(1337 + preset.id.length);
  const base = '#' + preset.palette.ground.toString(16).padStart(6, '0');
  g.fillStyle = base; g.fillRect(0, 0, W, H);

  if (preset.id === 'champions') {
    // mown grass stripes + chalk lines
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? '#237a3a' : '#1c6a31';
      g.fillRect((i * W) / 16, 0, W / 16 + 1, H);
    }
  } else {
    // asphalt / concrete grain
    for (let i = 0; i < 14000; i++) {
      const x = rng() * W, y = rng() * H, a = 0.02 + rng() * 0.07;
      g.fillStyle = rng() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      g.fillRect(x, y, 1 + rng() * 3, 1 + rng() * 3);
    }
    if (preset.id === 'port') {
      // wet sheen patches
      for (let i = 0; i < 26; i++) {
        const x = rng() * W, y = rng() * H, r = 40 + rng() * 120;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(120,200,255,0.10)');
        gr.addColorStop(1, 'rgba(120,200,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
    }
    if (preset.id === 'neon') {
      g.strokeStyle = 'rgba(192,75,255,0.22)'; g.lineWidth = 2;
      for (let i = 0; i <= 16; i++) { g.beginPath(); g.moveTo((i * W) / 16, 0); g.lineTo((i * W) / 16, H); g.stroke(); }
    }
  }

  // chalk / paint markings
  const accent = '#' + preset.palette.accent.toString(16).padStart(6, '0');
  g.strokeStyle = preset.id === 'neon' ? accent : 'rgba(255,255,255,0.78)';
  g.lineWidth = 5;
  g.strokeRect(14, 14, W - 28, H - 28);
  g.beginPath(); g.moveTo(W / 2, 14); g.lineTo(W / 2, H - 14); g.stroke();
  g.beginPath(); g.arc(W / 2, H / 2, 84, 0, Math.PI * 2); g.stroke();
  // centre spot
  g.fillStyle = g.strokeStyle;
  g.beginPath(); g.arc(W / 2, H / 2, 8, 0, Math.PI * 2); g.fill();
  // penalty boxes (scaled from metres)
  const sx = W / (HALF_X * 2 + 3), sy = H / (HALF_Z * 2 + 3);
  const boxW = 6.5 * sx, boxH = 7 * sy;
  g.strokeRect(14, H / 2 - boxH / 2, boxW, boxH);
  g.strokeRect(W - 14 - boxW, H / 2 - boxH / 2, boxW, boxH);
  // goal mouths
  g.lineWidth = 8; g.strokeStyle = accent;
  const gh = (GOAL.halfWidth * 2) * sy;
  g.beginPath(); g.moveTo(14, H / 2 - gh / 2); g.lineTo(14, H / 2 + gh / 2); g.stroke();
  g.beginPath(); g.moveTo(W - 14, H / 2 - gh / 2); g.lineTo(W - 14, H / 2 + gh / 2); g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function boardTexture(preset) {
  const { c, g } = canvas2d(1024, 64);
  g.fillStyle = '#0a0c11'; g.fillRect(0, 0, 1024, 64);
  const accent = '#' + preset.palette.accent.toString(16).padStart(6, '0');
  g.fillStyle = accent;
  const words = ['STREET FC', 'OVERDRIVE', '3V3', 'STREET FC', 'NO RULES', 'OVERDRIVE'];
  g.font = 'bold 34px sans-serif'; g.textBaseline = 'middle';
  let x = 16;
  for (const w of words) { g.fillText(w, x, 34); x += g.measureText(w).width + 38; if (x > 860) break; }
  g.fillStyle = accent; g.fillRect(0, 0, 1024, 5); g.fillRect(0, 59, 1024, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function netTexture() {
  const { c, g } = canvas2d(128, 128);
  g.clearRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(235,240,255,0.85)'; g.lineWidth = 1.5;
  for (let i = 0; i <= 8; i++) {
    const p = (i * 128) / 8;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 128); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(128, p); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  return tex;
}

function buildGoal(side, netTex, accentColor) {
  // side: -1 (goal at x=-HALF_X, defended by team 0) or +1
  const g = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf2f5ff, metalness: 0.65, roughness: 0.35, emissive: accentColor, emissiveIntensity: 0.15 });
  const postGeo = new THREE.CylinderGeometry(GOAL.postRadius, GOAL.postRadius, GOAL.height, 12);
  const barGeo = new THREE.CylinderGeometry(GOAL.postRadius, GOAL.postRadius, GOAL.halfWidth * 2 + GOAL.postRadius * 2, 12);
  for (const zs of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(0, GOAL.height / 2, zs * GOAL.halfWidth);
    post.castShadow = true;
    g.add(post);
  }
  const bar = new THREE.Mesh(barGeo, postMat);
  bar.rotation.x = Math.PI / 2;
  bar.position.set(0, GOAL.height, 0);
  bar.castShadow = true;
  g.add(bar);

  const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, color: 0xdfe8ff });
  const d = GOAL.depth;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL.halfWidth * 2, GOAL.height, 8, 4), netMat);
  back.position.set(side * d, GOAL.height / 2, 0);
  back.rotation.y = Math.PI / 2;
  g.add(back);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(d, GOAL.halfWidth * 2, 4, 8), netMat);
  top.position.set((side * d) / 2, GOAL.height, 0);
  top.rotation.x = -Math.PI / 2;
  top.rotation.z = Math.PI / 2;
  g.add(top);
  for (const zs of [-1, 1]) {
    const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(d, GOAL.height, 4, 4), netMat);
    sideNet.position.set((side * d) / 2, GOAL.height / 2, zs * GOAL.halfWidth);
    g.add(sideNet);
  }
  g.position.set(side * HALF_X, 0, 0);
  return { group: g, back, top, side };
}

function buildMoodLights(group, preset, base) {
  const accent = new THREE.Color(preset.palette.accent);
  // Four floodlight towers.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.8, metalness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(1.4) });
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.2, 11, 8);
  const lampGeo = new THREE.BoxGeometry(2.4, 0.75, 0.3);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(sx * (HALF_X + 3.4), 5.5, sz * (HALF_Z + 3.6));
      group.add(pole);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(sx * (HALF_X + 3.0), 11.1, sz * (HALF_Z + 3.2));
      lamp.lookAt(0, 0, 0);
      group.add(lamp);
    }
  }
  const l1 = new THREE.PointLight(preset.palette.accent, 26, 44, 1.8);
  l1.position.set(-HALF_X * 0.6, 8, 0);
  group.add(l1);
  const l2 = new THREE.PointLight(preset.palette.accent, 26, 44, 1.8);
  l2.position.set(HALF_X * 0.6, 8, 0);
  group.add(l2);
  base.lights.hemi.intensity = preset.id === 'neon' ? 0.45 : 0.75;
  base.lights.key.intensity = preset.id === 'champions' ? 2.4 : 2.0;
  base.lights.key.color.setHex(preset.id === 'port' ? 0xbfd8ff : 0xffffff);
  base.lights.rim.color.setHex(preset.palette.accent);
  base.lights.rim.intensity = 0.85;
  return { pointLights: [l1, l2], accent };
}

function buildSkyline(group, preset) {
  const rng = makeRng(9001 + preset.id.charCodeAt(0));
  const mat = new THREE.MeshStandardMaterial({ color: preset.palette.wall, roughness: 0.92, metalness: 0.1, emissive: preset.palette.accent, emissiveIntensity: 0.04 });
  const winMat = new THREE.MeshBasicMaterial({ color: preset.palette.accent, transparent: true, opacity: 0.55 });
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2;
    const dist = 34 + rng() * 26;
    const w = 5 + rng() * 9, h = 6 + rng() * 24, dpt = 5 + rng() * 8;
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, dpt), mat);
    b.position.set(Math.cos(ang) * dist, h / 2 - 0.5, Math.sin(ang) * dist * 0.9);
    b.rotation.y = rng() * 0.6;
    group.add(b);
    if (rng() > 0.35) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, h * 0.5), winMat);
      win.position.copy(b.position);
      win.position.y += h * 0.1;
      win.lookAt(0, 4, 0);
      group.add(win);
    }
  }
}

export function buildArena(scene, preset, baseLights) {
  const p = preset || ARENAS[0];
  const group = new THREE.Group();
  group.name = 'arena:' + p.id;
  const disposables = [];

  // ---- Ground
  const gTex = groundTexture(p);
  const wet = p.id === 'port';
  const groundMat = new THREE.MeshStandardMaterial({
    map: gTex, roughness: wet ? 0.35 : p.id === 'champions' ? 0.9 : 0.78,
    metalness: wet ? 0.45 : 0.08,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2 + 3, HALF_Z * 2 + 3), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);
  disposables.push(gTex, groundMat, ground.geometry);

  // Outer tarmac apron so the world does not end at the boards.
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x0c0e13, roughness: 0.95, metalness: 0.05 });
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), apronMat);
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.02;
  group.add(apron);
  disposables.push(apronMat, apron.geometry);

  // ---- LED boards (4 walls) with emissive glow
  const bTex = boardTexture(p);
  bTex.repeat.set(4, 1);
  const boardMat = new THREE.MeshStandardMaterial({
    map: bTex, emissiveMap: bTex, emissive: 0xffffff, emissiveIntensity: p.id === 'neon' ? 1.35 : 0.85,
    roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide,
  });
  const BH = 1.15, BT = 0.28;
  const makeBoard = (len, x, z, rotY) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(len, BH, BT), boardMat);
    m.position.set(x, BH / 2, z);
    m.rotation.y = rotY;
    m.castShadow = false;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const boards = [
    makeBoard(HALF_X * 2 + BT * 2, 0, -HALF_Z, 0),
    makeBoard(HALF_X * 2 + BT * 2, 0, HALF_Z, 0),
  ];
  // End walls are split so the goal mouths stay open.
  for (const side of [-1, 1]) {
    const w = HALF_Z - GOAL.halfWidth;
    if (w <= 0.1) continue;
    for (const zs of [-1, 1]) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(BT, BH, w), boardMat);
      seg.position.set(side * HALF_X, BH / 2, zs * (GOAL.halfWidth + w / 2));
      group.add(seg);
    }
  }
  disposables.push(bTex, boardMat, boards[0].geometry);

  // ---- Corner "street" props: crates / containers / benches
  const propMat = new THREE.MeshStandardMaterial({ color: p.palette.wall, roughness: 0.8, metalness: 0.2 });
  const accentMat = new THREE.MeshStandardMaterial({ color: p.palette.accent, roughness: 0.45, metalness: 0.35, emissive: p.palette.accent, emissiveIntensity: 0.5 });
  const rng = makeRng(4242 + p.id.length);
  for (let i = 0; i < 8; i++) {
    const sx = i < 4 ? -1 : 1;
    const bx = sx * (HALF_X + 2.2 + rng() * 3);
    const bz = (rng() - 0.5) * 2 * (HALF_Z + 2.5);
    if (Math.abs(bz) < GOAL.halfWidth + 1.2) continue;
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2 + rng(), 0.9 + rng() * 1.4, 1.2 + rng()), rng() > 0.6 ? accentMat : propMat);
    box.position.set(bx, 0.6, bz);
    box.rotation.y = rng() * 1.2;
    box.castShadow = true;
    group.add(box);
  }
  disposables.push(propMat, accentMat);

  // ---- Goals
  const nTex = netTexture();
  disposables.push(nTex);
  const goals = {
    [-1]: buildGoal(-1, nTex, p.palette.accent),
    [1]: buildGoal(1, nTex, p.palette.accent),
  };
  group.add(goals[-1].group, goals[1].group);
  const netSways = { [-1]: 0, [1]: 0 };

  buildSkyline(group, p);
  const mood = buildMoodLights(group, p, { lights: baseLights });

  scene.add(group);
  if (scene.fog) { scene.fog.color.setHex(p.palette.fog); scene.fog.density = p.id === 'neon' ? 0.028 : 0.019; }

  let time = 0;
  function update(dt) {
    time += dt;
    const pulse = 0.8 + Math.sin(time * 2.4) * 0.12;
    boardMat.emissiveIntensity = (p.id === 'neon' ? 1.35 : 0.85) * pulse;
    mood.pointLights[0].intensity = 24 * pulse;
    mood.pointLights[1].intensity = 24 * (1.6 - pulse * 0.6);
    for (const side of [-1, 1]) {
      const g = goals[side];
      let s = netSways[side];
      if (s > 0.001) {
        s *= Math.exp(-3.2 * dt);
        netSways[side] = s;
        g.back.position.x = side * (GOAL.depth + Math.sin(time * 26) * s * 0.35);
        g.top.position.y = GOAL.height - Math.abs(Math.sin(time * 24)) * s * 0.18;
      } else if (netSways[side] !== 0) {
        netSways[side] = 0;
        g.back.position.x = side * GOAL.depth;
        g.top.position.y = GOAL.height;
      }
    }
  }

  const api = {
    group, preset: p, goals, boards,
    update,
    kickNet(side, speed = 10) { if (side in netSways) netSways[side] = Math.min(1, Math.max(netSways[side], speed / 26)); },
    // Portrait rig backs up behind a goal line when the ball is deep; hide that
    // goal's frame so its crossbar/net don't slice across the ball on screen.
    cutGoals(camX) {
      goals[-1].group.visible = camX > -PITCH.halfX - 0.4;
      goals[1].group.visible = camX < PITCH.halfX + 0.4;
    },
    dispose() {
      scene.remove(group);
      for (const d of disposables) if (d && d.dispose) d.dispose();
      group.traverse((o) => { if (o.isMesh) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); } });
    },
  };
  return api;
}
