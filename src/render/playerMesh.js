// PlayerMesh — procedural street footballers on a jointed rig (pelvis → spine → head,
// hip → knee → ankle, shoulder → elbow) with a procedural run / idle / jockey / kick /
// slide / stun / down animation layer. Mesh forward is local +Z.
// createPlayerMesh(opts) -> { group, update(dt, player, time), setActive, setCandidate, setUlt, dispose }

import * as THREE from 'three';
import { PSTATE } from '../core/playerPhysics.js';
import { PLAYER } from '../core/constants.js';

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
const TAU = Math.PI * 2;
// Rig lengths (body space, ground at y = 0): thigh 0.44, shin 0.42, ankle 0.08.
const THIGH = 0.44, SHIN = 0.42, LEG = THIGH + SHIN;
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
const damp = (cur, target, k) => cur + (target - cur) * k;

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.72, metalness: opts.metal ?? 0.05, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 0 });
}

/** A limb segment hanging down from its joint origin. */
function limb(radius, length, material) {
  const g = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 8), material);
  mesh.position.y = -length / 2;
  mesh.castShadow = true;
  g.add(mesh);
  return g;
}

export function createPlayerMesh(opts = {}) {
  const team = opts.team ?? 0;
  const isGK = !!opts.isGK || opts.role === 'GK';
  const pal = isGK ? GK_COLORS[team % 2] : TEAM_COLORS[team % 2];
  const look = opts.look || {};
  const skin = SKINS[(look.skin ?? (opts.id ?? 0)) % SKINS.length];
  const hair = HAIRS[(look.hair ?? (opts.id ?? 0) + 1) % HAIRS.length];
  const rarity = opts.rarity ?? 0;

  const root = new THREE.Group();
  root.name = 'player:' + (opts.id ?? 0);
  const body = new THREE.Group(); // pivot at the feet: leans and falls
  root.add(body);

  const skinMat = mat(skin, { rough: 0.62 });
  const shirtMat = mat(pal.shirt, { rough: 0.68 });
  const trimMat = mat(pal.trim, { rough: 0.5, emissive: pal.trim, ei: 0.12 });
  const shortsMat = mat(pal.shorts, { rough: 0.8 });
  const bootMat = mat(pal.boots, { rough: 0.45, metal: 0.15 });
  const glowMats = [shirtMat, trimMat];

  body.scale.setScalar(isGK ? 1.08 : opts.role === 'DF' ? 1.04 : 1.0);

  // ---- Pelvis (hips of the rig, shorts)
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.96;
  body.add(pelvis);
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.215, 0.1, 4, 10), shortsMat);
  hips.scale.set(1.12, 1, 0.86);
  hips.castShadow = true;
  pelvis.add(hips);

  // ---- Spine: torso, chest trim, head
  const spine = new THREE.Group();
  spine.position.y = 0.02;
  pelvis.add(spine);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.42, 6, 12), shirtMat);
  torso.scale.set(1.16, 1, 0.78);
  torso.position.y = 0.3;
  torso.castShadow = true;
  spine.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.05), trimMat);
  chest.position.set(0, 0.42, 0.2);
  spine.add(chest);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.1, 10), skinMat);
  neck.position.y = 0.56;
  spine.add(neck);
  const head = new THREE.Group();
  head.position.y = 0.63;
  spine.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.185, 16, 14), skinMat);
  skull.scale.set(0.95, 1.08, 0.95);
  skull.position.y = 0.1;
  skull.castShadow = true;
  head.add(skull);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.195, 14, 10, 0, TAU, 0, Math.PI * 0.55), mat(hair, { rough: 0.9 }));
  hairMesh.position.y = 0.115;
  head.add(hairMesh);
  if (look.hairStyle === 'mohawk') {
    const moh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.34), mat(hair));
    moh.position.y = 0.34;
    head.add(moh);
  }

  // ---- Arms: shoulder → elbow → fist
  const arms = [];
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? -1 : 1;
    const sh = new THREE.Group();
    sh.position.set(sx * 0.295, 0.44, 0);
    spine.add(sh);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.13, 4, 8), shirtMat);
    sleeve.position.y = -0.1;
    sleeve.castShadow = true;
    sh.add(sleeve);
    sh.add(limb(0.068, 0.28, skinMat));
    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    sh.add(elbow);
    elbow.add(limb(0.06, 0.26, skinMat));
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), skinMat);
    fist.position.y = -0.27;
    fist.castShadow = true;
    elbow.add(fist);
    arms.push({ sh, elbow, sx });
  }

  // ---- Legs: hip → knee → ankle → boot
  const legs = [];
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? -1 : 1;
    const hip = new THREE.Group();
    hip.position.set(sx * 0.145, -0.02, 0);
    pelvis.add(hip);
    hip.add(limb(0.1, THIGH, skinMat));
    const shortLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.122, 0.16, 4, 8), shortsMat);
    shortLeg.position.y = -0.1;
    shortLeg.castShadow = true;
    hip.add(shortLeg);
    const knee = new THREE.Group();
    knee.position.y = -THIGH;
    hip.add(knee);
    knee.add(limb(0.082, SHIN, skinMat));
    const sock = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.26, 4, 8), trimMat);
    sock.position.y = -0.29;
    knee.add(sock);
    const ankle = new THREE.Group();
    ankle.position.y = -SHIN;
    knee.add(ankle);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.11, 0.33), bootMat);
    boot.position.set(0, -0.03, 0.07);
    boot.castShadow = true;
    ankle.add(boot);
    legs.push({ hip, knee, ankle, sx });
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
  const anim = { phase: Math.random() * TAU, speed: 0, run: 0, jockey: 0, tackle: 0, charge: 0, slide: 0, down: 0, stun: 0, ultGlow: 0, ultType: null, active: false, candidate: false, seed: Math.random() * 10 };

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
    // facingAngle is atan2(z, x) in the XZ plane while the mesh faces local +Z, so the
    // root yaw is π/2 − a. Getting this wrong turned every player sideways to his run.
    let dy = (Math.PI / 2 - p.facingAngle) - root.rotation.y;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    root.rotation.y += dy * ease(dt, 14);

    const v = p.vel || { x: 0, z: 0 };
    const sp = Math.hypot(v.x, v.z);
    anim.speed = damp(anim.speed, sp, ease(dt, 10));
    const st = p.state;
    const locked = st === PSTATE.SLIDE || st === PSTATE.RECOVER || st === PSTATE.STUN || st === PSTATE.DOWN || st === PSTATE.TACKLE;
    const moving = sp > 0.25 && !locked;
    anim.run = damp(anim.run, moving ? 1 : 0, ease(dt, 12));
    // Cadence locked to ground speed (and to PLAYER.strideLength, the same distance the
    // engine counts a step over), so the feet stop skating: one full cycle = 2 strides.
    if (anim.run > 0.02 || sp > 0.25) anim.phase += dt * Math.max(0.45, sp / (PLAYER.strideLength * 2)) * TAU;
    const run = anim.run, ph = anim.phase;
    const amp = run * Math.min(1.0, 0.4 + anim.speed / 6.5) * (p.sprinting ? 1.12 : 0.95);

    // ---- state blends
    anim.jockey = damp(anim.jockey, st === PSTATE.JOCKEY ? 1 : 0, ease(dt, 16));
    anim.tackle = damp(anim.tackle, st === PSTATE.TACKLE ? 1 : 0, ease(dt, 20));
    anim.charge = damp(anim.charge, st === PSTATE.CHARGE ? 1 : 0, ease(dt, 18));
    anim.slide = damp(anim.slide, st === PSTATE.SLIDE ? 1 : st === PSTATE.RECOVER ? 0.5 : 0, ease(dt, 11));
    anim.down = damp(anim.down, st === PSTATE.DOWN ? 1 : 0, ease(dt, 12));
    anim.stun = damp(anim.stun, st === PSTATE.STUN ? 1 : 0, ease(dt, 12));
    const w = { gk: isGK ? 1 : 0, jk: anim.jockey, tk: anim.tackle, ch: anim.charge, sl: anim.slide, dn: anim.down, st: anim.stun, idle: 1 - run };

    // ---- legs: run cycle (hip swings ±), knee folds while the leg travels forward
    for (let i = 0; i < 2; i++) {
      const ph2 = ph + (i ? Math.PI : 0);
      const s = Math.sin(ph2);
      const sp = Math.max(0, s);
      // Upper leg swings forward with s > 0; the knee is nearly straight at the reach
      // (s > 0) and folds hard behind (s < 0) to whip the heel up — the classic run cycle.
      let hip = -(0.1 + 0.62 * s) * amp - 0.03;
      let knee = (0.16 + 0.3 * sp + 1.3 * Math.pow(Math.max(0, -s), 1.3)) * amp + 0.06;
      hip += w.idle * (i === 0 ? 0.07 : -0.03);
      knee += w.idle * 0.1;
      // Stance overrides replace the running cycle instead of stacking on top of it, so a
      // shuffling jockey / keeper doesn't keep an amplified sprint stride in its legs.
      const side = i === 0 ? 1 : -1;
      const blendTo = (h, k, wgt) => { hip = hip * (1 - wgt) + h * wgt; knee = knee * (1 - wgt) + k * wgt; };
      blendTo(-0.2 + side * 0.08, 0.42, w.gk);
      blendTo(-0.44 + side * 0.12, 0.8, w.jk);
      blendTo(-0.16 + side * 0.1, 0.45, w.st);
      if (i === 1) { // right leg: tackle lunge, kick wind-up, slide extension
        hip = hip * (1 - w.tk * 0.9) - 1.05 * w.tk + 0.75 * w.ch;
        knee = knee * (1 - w.tk) + 0.22 * w.tk + 1.25 * w.ch;
        hip = hip * (1 - w.sl) - 1.0 * w.sl;
        knee = knee * (1 - w.sl) + 0.3 * w.sl;
      } else { // left leg: plant / tuck
        hip += 0.3 * w.tk - 0.12 * w.ch;
        knee += 0.2 * w.tk + 0.18 * w.ch;
        hip = hip * (1 - w.sl) - 1.05 * w.sl;
        knee = knee * (1 - w.sl) + 0.22 * w.sl;
      }
      hip -= 0.2 * w.dn;
      knee += 0.3 * w.dn;
      const hz = 0.05 + 0.12 * w.gk + 0.1 * w.jk + 0.12 * w.st + 0.07 * w.idle;
      const L = legs[i];
      L.hip.rotation.x = damp(L.hip.rotation.x, hip, ease(dt, 22));
      L.knee.rotation.x = damp(L.knee.rotation.x, knee, ease(dt, 22));
      // Keep the sole roughly flat on the ground for the current leg pose.
      L.ankle.rotation.x = damp(L.ankle.rotation.x, -(L.hip.rotation.x + L.knee.rotation.x) * 0.42, ease(dt, 22));
      L.hip.rotation.z = damp(L.hip.rotation.z, L.sx * hz, ease(dt, 14));
    }
    // Knees bend, so the pelvis has to sink by the shortening of the supporting leg,
    // otherwise the boots hover. Min of both legs = the straighter (supporting) one.
    const short = (L) => {
      const a = -L.hip.rotation.x, b = L.knee.rotation.x;
      return LEG - THIGH * Math.cos(a) - SHIN * Math.cos(b - a);
    };
    const drop = Math.max(0, Math.min(0.1, Math.min(short(legs[0]), short(legs[1]))));

    // ---- arms: counter-swing to the same-side leg, elbows always bent
    for (let i = 0; i < 2; i++) {
      const A = arms[i];
      const sx = A.sx;
      // Same phase as the same-side leg; a positive shoulder X swings the arm back, so the
      // arm ends up opposite the leg (left leg forward → left arm back).
      let sh = (0.12 + 0.62 * Math.sin(ph + (i ? Math.PI : 0))) * amp;
      let shz = sx * (0.1 + 0.14 * amp);
      let el = -0.25 - 1.1 * amp;
      sh += w.gk * -0.35 + w.jk * -0.2 + 0.9 * w.sl;
      shz = shz * (1 - w.gk) + sx * 0.78 * w.gk;
      shz = shz * (1 - w.jk) + sx * 0.55 * w.jk;
      el += -0.65 * w.gk - 0.55 * w.jk - 0.4 * w.tk - 0.3 * w.ch - 0.5 * w.sl;
      if (i === 1) { // right arm: back on tackle, back on kick wind-up, wide on slide
        sh += 0.5 * w.tk + 0.55 * w.ch;
        shz += sx * (0.55 * w.tk + 0.35 * w.ch + 0.5 * w.sl);
      } else {
        sh += -0.4 * w.tk - 0.75 * w.ch;
        shz += sx * (0.55 * w.tk + 0.35 * w.ch + 0.5 * w.sl);
      }
      sh += w.st * (-0.55 + Math.sin(time * 13 + i * 2.1) * 0.35) + w.dn * (-0.2);
      shz += sx * (0.6 * w.st + 0.75 * w.dn);
      A.sh.rotation.x = damp(A.sh.rotation.x, sh, ease(dt, 20));
      A.sh.rotation.z = damp(A.sh.rotation.z, shz, ease(dt, 16));
      A.elbow.rotation.x = damp(A.elbow.rotation.x, el, ease(dt, 20));
    }

    // ---- torso: lean with speed, counter-twist the pelvis, head stays level
    const lean = (0.06 + 0.045 * anim.speed + (p.sprinting ? 0.08 : 0)) * run + 0.16 * w.gk + 0.28 * w.jk
      + 0.35 * w.tk + 0.12 * w.ch + 0.3 * w.sl + 0.1 * w.st + 0.04 * w.idle;
    const twist = 0.2 * amp * Math.sin(ph);
    pelvis.rotation.y = damp(pelvis.rotation.y, twist, ease(dt, 18));
    spine.rotation.x = damp(spine.rotation.x, lean, ease(dt, 18));
    spine.rotation.y = damp(spine.rotation.y, -twist * 1.5 - 0.4 * w.ch + 0.25 * w.tk, ease(dt, 18));
    spine.rotation.z = damp(spine.rotation.z, -0.14 * w.ch + Math.sin(time * 15) * 0.24 * w.st + Math.sin(time * 1.25 + anim.seed) * 0.012 * w.idle, ease(dt, 14));
    head.rotation.x = damp(head.rotation.x, -spine.rotation.x * 0.55, ease(dt, 18));
    head.rotation.y = damp(head.rotation.y, -spine.rotation.y * 0.7, ease(dt, 18));

    body.rotation.x = -0.5 * w.sl - 1.32 * w.dn;
    // A slide sits the pelvis ~0.2 m off the grass (body pivot is at the feet, so the
    // back-tilt already drops it by 0.96·(1−cos 0.5)); the rest is explicit.
    body.position.y = -drop * (1 - Math.max(w.sl * 0.35, w.dn)) - 0.58 * w.sl - 0.1 * w.tk
      + 0.022 * amp * Math.cos(2 * ph) + Math.sin(time * 1.7 + anim.seed) * 0.007 * w.idle;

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
    anim.ultGlow = damp(anim.ultGlow, wantGlow, ease(dt, 8));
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

  return { group: root, update, setActive, setCandidate, setUlt, dispose, anim, rig: { body, pelvis, spine, head, arms, legs } };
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
  mesh.scale.setScalar(1.3); // physics radius stays BALL.R; the visual is 30% bigger so it reads past legs
  return { mesh, texture: tex };
}
