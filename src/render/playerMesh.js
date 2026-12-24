// PlayerMesh — sculpted procedural street footballers with a procedural run/slide/tackle
// animation layer. No external models needed; glbStudio can swap the visual later.
// createPlayerMesh(opts) -> { group, update(dt, player, time), setActive, setCandidate, setUlt, dispose }

import * as THREE from 'three';
import { PSTATE } from '../core/playerPhysics.js';

const TEAM_COLORS = [
  { shirt: 0x2f6bff, trim: 0x9cc4ff, shorts: 0x101828, boots: 0xffd24a },
  { shirt: 0xff3b4a, trim: 0xffb3b0, shorts: 0x1a0d12, boots: 0xf2f5ff },
];
const GK_COLORS = [
  { shirt: 0x24d17e, trim: 0xd6ffe9, shorts: 0x0d1a14, boots: 0xf2f5ff },
  { shirt: 0xffb020, trim: 0xfff0cc, shorts: 0x1a1408, boots: 0xf2f5ff },
];
const SKINS = [0xf2c9a0, 0xd9a066, 0xa9713f, 0x6f4a2a, 0x4a2f1c];
const HAIRS = [0x1a1a1f, 0x3b2416, 0xb98b3a, 0xe8e8ee, 0x8b2f2f];

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.72, metalness: opts.metal ?? 0.05, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 0 });
}

function limb(radius, length, material, bootColor) {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 8), material);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  g.add(mesh);
  if (bootColor !== undefined) {
    const boot = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.2, radius * 1.3, radius * 3.4), mat(bootColor, { rough: 0.5 }));
    boot.position.set(0, -length, radius * 0.7);
    boot.castShadow = true;
    g.add(boot);
  }
  return g;
}

export function createPlayerMesh(opts = {}) {
  const team = opts.team ?? 0;
  const isGK = !!opts.isGK || opts.role === 'GK';
  const pal = isGK ? GK_COLORS[team % 2] : TEAM_COLORS[team % 2];
  const look = opts.look || {};
  const skin = SKINS[(look.skin ?? (opts.id ?? 0)) % SKINS.length];
  const hair = HAIRS[(look.hair ?? (opts.id ?? 0) + 1) % HAIRS.length];
  const rarity = opts.rarity ?? 0; // 0..4 — Icon gets a golden aura

  const root = new THREE.Group();
  root.name = 'player:' + (opts.id ?? 0);
  const body = new THREE.Group(); // everything that leans/bobs
  root.add(body);

  const skinMat = mat(skin, { rough: 0.62 });
  const shirtMat = mat(pal.shirt, { rough: 0.68 });
  const trimMat = mat(pal.trim, { rough: 0.5, emissive: pal.trim, ei: 0.12 });
  const shortsMat = mat(pal.shorts, { rough: 0.8 });
  const glowMats = [shirtMat, trimMat];

  // Scale by role: GK slightly taller, FW leaner.
  const scale = isGK ? 1.08 : opts.role === 'DF' ? 1.04 : 1.0;
  body.scale.setScalar(scale);

  // ---- Torso (tapered capsule + chest plate)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 0.4, 6, 12), shirtMat);
  torso.scale.set(1.15, 1, 0.78);
  torso.position.y = 1.16;
  torso.castShadow = true;
  body.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.1), trimMat);
  chest.position.set(0, 1.3, 0.21);
  body.add(chest);

  // ---- Hips & shorts
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.12, 4, 10), shortsMat);
  hips.scale.set(1.1, 1, 0.85);
  hips.position.y = 0.86;
  hips.castShadow = true;
  body.add(hips);

  // ---- Head
  const head = new THREE.Group();
  head.position.y = 1.62;
  body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 14), skinMat);
  skull.scale.set(0.95, 1.08, 0.95);
  skull.castShadow = true;
  head.add(skull);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(hair, { rough: 0.9 }));
  hairMesh.position.y = 0.02;
  head.add(hairMesh);
  if (look.hairStyle === 'mohawk') {
    const moh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.34), mat(hair));
    moh.position.y = 0.24;
    head.add(moh);
  }

  // ---- Arms
  const armL = limb(0.075, 0.62, skinMat);
  armL.position.set(-0.33, 1.42, 0);
  const armR = limb(0.075, 0.62, skinMat);
  armR.position.set(0.33, 1.42, 0);
  const sleeveL = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.16, 4, 8), shirtMat);
  sleeveL.position.y = -0.1;
  armL.add(sleeveL);
  const sleeveR = sleeveL.clone();
  armR.add(sleeveR);
  body.add(armL, armR);

  // ---- Legs (hip pivot → thigh, knee pivot → shin + boot)
  const legs = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(sx * 0.15, 0.82, 0);
    const thigh = limb(0.105, 0.42, skinMat);
    hip.add(thigh);
    const shortLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.1, 4, 8), shortsMat);
    shortLeg.position.y = -0.12;
    thigh.add(shortLeg);
    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);
    const shin = limb(0.085, 0.42, skinMat);
    knee.add(shin);
    const sock = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.16, 4, 8), trimMat);
    sock.position.y = -0.26;
    shin.add(sock);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.34), mat(pal.boots, { rough: 0.45, metal: 0.15 }));
    boot.position.set(0, -0.44, 0.08);
    boot.castShadow = true;
    knee.add(boot);
    body.add(hip);
    legs.push({ hip, knee, sx });
  }

  // ---- Selection ring + candidate marker (▽)
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x64e6ff, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.62, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.visible = false;
  root.add(ring);

  const candMat = new THREE.MeshBasicMaterial({ color: 0xb9c2d0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const cand = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 4), candMat);
  cand.rotation.x = Math.PI;
  cand.position.y = 2.45;
  cand.visible = false;
  root.add(cand);

  // ---- Icon aura (golden ring on the ground)
  let aura = null;
  if (rarity >= 4) {
    aura = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.05, 32), new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.02;
    root.add(aura);
  }

  // ---- Animation state
  const anim = { phase: Math.random() * Math.PI * 2, speed: 0, run: 0, lean: 0, crouch: 0, slide: 0, stun: 0, ultGlow: 0, ultType: null, shake: 0, active: false, candidate: false };

  function setActive(v) { anim.active = !!v; ring.visible = !!v; }
  function setCandidate(v) { anim.candidate = !!v; cand.visible = !!v; }
  function setUlt(type) {
    anim.ultType = type;
    for (const m of glowMats) {
      m.emissive.setHex(type === 'cannon' ? 0xff6a2a : type === 'phantom' ? 0x36e0ff : type === 'wall' ? 0xffe066 : type === 'finesse' ? 0x5ee7ff : 0x000000);
      m.emissiveIntensity = type ? 0.75 : 0.12;
    }
  }

  function update(dt, p, time = 0) {
    if (!p) return;
    root.position.set(p.pos.x, 0, p.pos.z);
    // facingAngle is in the XZ plane: 0 → +X (attacking +X for team 0). Ease the
    // mesh toward it on the shortest arc — raw assignment snapped on every turn.
    let dy = -p.facingAngle - root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    root.rotation.y += dy * (1 - Math.exp(-dt * 14));
    const v = p.vel || { x: 0, z: 0 };
    const sp = Math.hypot(v.x, v.z);
    anim.speed += (sp - anim.speed) * (1 - Math.exp(-dt * 10));

    const st = p.state;
    const running = sp > 0.25 && st !== PSTATE.SLIDE && st !== PSTATE.STUN && st !== PSTATE.DOWN;
    const sprinting = !!p.sprinting;
    // Blend into/out of the run cycle instead of switching pose in one frame;
    // the phase keeps advancing while the blend decays so the stride finishes.
    anim.run += ((running ? 1 : 0) - anim.run) * (1 - Math.exp(-dt * 13));
    const freq = 6.2 + anim.speed * 1.55;
    if (anim.run > 0.02) anim.phase += dt * freq;
    const amp = anim.run * Math.min(1, 0.35 + anim.speed / 8.5) * (sprinting ? 1.18 : 0.92);
    const runPose = anim.run > 0.02 && st !== PSTATE.SLIDE;

    // ---- body lean & crouch targets
    let leanT = running ? Math.min(0.42, 0.05 + anim.speed * 0.045 + (sprinting ? 0.09 : 0)) : 0.02;
    let crouchT = st === PSTATE.JOCKEY ? 0.25 : st === PSTATE.TACKLE ? 0.3 : 0;
    let slideT = st === PSTATE.SLIDE ? 1 : st === PSTATE.RECOVER || st === PSTATE.DOWN ? 0.55 : 0;
    let stunT = st === PSTATE.STUN ? 1 : 0;
    anim.lean += (leanT - anim.lean) * Math.min(1, dt * 10);
    anim.crouch += (crouchT - anim.crouch) * Math.min(1, dt * 14);
    anim.slide += (slideT - anim.slide) * Math.min(1, dt * 9);
    anim.stun += (stunT - anim.stun) * Math.min(1, dt * 9);

    body.rotation.x = anim.lean + anim.slide * 1.15;
    body.position.y = -anim.crouch * 0.22 - anim.slide * 0.42 + (anim.run > 0.02 ? Math.abs(Math.sin(anim.phase)) * 0.055 * amp : Math.sin(time * 1.7 + anim.phase) * 0.012);
    body.rotation.z = anim.stun * Math.sin(time * 16) * 0.22;

    // ---- legs
    for (let i = 0; i < 2; i++) {
      const { hip, knee, sx } = legs[i];
      if (runPose) {
        const ph = anim.phase + (i === 0 ? 0 : Math.PI);
        hip.rotation.x = Math.sin(ph) * 0.95 * amp - anim.crouch * 0.5 - anim.slide * 1.35;
        knee.rotation.x = -(Math.max(0, Math.cos(ph)) * 1.25 + 0.18) * amp - anim.crouch * 0.55 - anim.slide * 0.25;
      } else if (anim.slide > 0.2) {
        hip.rotation.x = -1.35 * anim.slide + (i === 0 ? 0.25 : 0);
        knee.rotation.x = -0.25 * anim.slide - (i === 0 ? 0.5 : 0.15);
      } else {
        hip.rotation.x += (-anim.crouch * 0.5 - hip.rotation.x) * Math.min(1, dt * 10);
        knee.rotation.x += (-anim.crouch * 0.6 - knee.rotation.x) * Math.min(1, dt * 10);
      }
      hip.rotation.z = sx * (0.04 + anim.crouch * 0.14);
    }

    // ---- arms (counter-swing)
    if (runPose) {
      const a1 = Math.sin(anim.phase + Math.PI) * 0.85 * amp;
      const a2 = Math.sin(anim.phase) * 0.85 * amp;
      armL.rotation.x = a1;
      armR.rotation.x = a2;
      armL.rotation.z = -0.12 - (sprinting ? 0.25 : 0.05);
      armR.rotation.z = 0.12 + (sprinting ? 0.25 : 0.05);
      armL.rotation.z *= 1;
      armR.rotation.z *= 1;
    } else {
      armL.rotation.x += ((anim.crouch ? -0.6 : 0.05) - armL.rotation.x) * Math.min(1, dt * 8);
      armR.rotation.x += ((anim.crouch ? -0.6 : 0.05) - armR.rotation.x) * Math.min(1, dt * 8);
      armL.rotation.z = -0.16 - Math.sin(time * 1.9) * 0.02;
      armR.rotation.z = 0.16 + Math.sin(time * 1.9) * 0.02;
    }
    if (st === PSTATE.TACKLE) {
      // standing tackle: right leg lunges forward
      legs[1].hip.rotation.x = -1.25;
      legs[1].knee.rotation.x = -0.15;
      armR.rotation.x = 0.9;
      armL.rotation.x = -0.7;
    }
    if (st === PSTATE.CHARGE) {
      // wind-up for a shot: plant left foot, swing right leg back
      legs[1].hip.rotation.x = 0.95;
      legs[1].knee.rotation.x = -1.35;
      legs[0].hip.rotation.x = -0.25;
      armL.rotation.x = 0.5;
      armR.rotation.x = -0.8;
      body.rotation.z = -0.12;
    } else if (st !== PSTATE.STUN) {
      body.rotation.z += (0 - body.rotation.z) * Math.min(1, dt * 10);
    }

    // ---- selection ring pulse / candidate marker bob
    if (anim.active) {
      const s = 1 + Math.sin(time * 5.2) * 0.06;
      ring.scale.set(s, s, 1);
      ringMat.opacity = 0.62 + Math.sin(time * 5.2) * 0.16;
    }
    if (anim.candidate) cand.position.y = 2.45 + Math.sin(time * 4.4) * 0.08;
    if (aura) {
      const s = 1 + Math.sin(time * 2.6 + (opts.id || 0)) * 0.09;
      aura.scale.set(s, s, 1);
    }

    // ---- ult glow fade
    const wantGlow = p.ult && p.ult.active ? 1 : 0;
    anim.ultGlow += (wantGlow - anim.ultGlow) * Math.min(1, dt * 8);
    if (anim.ultGlow > 0.01) {
      for (const m of glowMats) m.emissiveIntensity = 0.25 + anim.ultGlow * (0.6 + Math.sin(time * 14) * 0.2);
      candMat.opacity = 0.55;
    }
  }

  function dispose() {
    root.traverse((o) => {
      if (o.isMesh) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      }
    });
  }

  return { group: root, update, setActive, setCandidate, setUlt, dispose, anim };
}

/** Simple ball mesh with a rotating street-ball texture. */
export function createBallMesh() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ff8a1e'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#111420';
  for (let i = 0; i < 360; i += 60) {
    g.beginPath();
    g.arc(128 + Math.cos((i * Math.PI) / 180) * 92, 128 + Math.sin((i * Math.PI) / 180) * 92, 26, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath(); g.arc(128, 128, 34, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#fff3c4'; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 122, 0, Math.PI * 2); g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 18), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.05, emissive: 0xff8a1e, emissiveIntensity: 0.28 }));
  mesh.castShadow = true;
  mesh.name = 'ball';
  return { mesh, texture: tex };
}
