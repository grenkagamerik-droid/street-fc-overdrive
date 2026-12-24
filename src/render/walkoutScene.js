// STREET FC: OVERDRIVE — 3D walkout: dark stage, rarity spotlights, smoke, player run-out, card overlay.
import * as THREE from 'three';
import { overallOf, getPlayerById } from '../meta/rosterData.js';
import { createPlayerMesh } from './playerMesh.js';

const RARITY_HEX = { bronze: 0xb87333, silver: 0xc0c6d0, gold: 0xffd24a, elite: 0x8f6bff, icon: 0xffe08a };
const RARITY_CSS = { bronze: '#c8834a', silver: '#c9d4e4', gold: '#ffd24a', elite: '#b07bff', icon: '#ffe9a8' };
const RARITY_IDX = { bronze: 0, silver: 1, gold: 2, elite: 3, icon: 4 };
const RARITY_RU = { bronze: 'Бронза', silver: 'Серебро', gold: 'Золото', elite: 'Элита', icon: 'Икона' };
const ROLE_RU = { GK: 'Вратарь', DF: 'Защитник', FW: 'Нападающий' };
const STYLE_RU = { tech: 'Технарь', power: 'Силовик', speed: 'Молния' };
const DISTRICT_RU = { port: 'Порт', center: 'Центр', industrial: 'Промзона', neon: 'Неон-Сити' };

const SZ = 140;            // stage sits far behind the pitch; the black dome hides the arena
const REVEAL_AT = 1.55;    // seconds until the card/flash reveal
const DURATION = 3.2;      // total walkout length
const RUN_DUR = 1.45;      // run-out duration
const START_Z = -8.5;
const END_Z = 1.4;

const CSS = `
.wk-ov{position:fixed;inset:0;z-index:58;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:18px 18px calc(22px + var(--safe-b,0px));pointer-events:none;color:var(--txt,#e9f1ff);font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif}
.wk-hidden{display:none!important}
.wk-flash{position:absolute;inset:0;opacity:0;pointer-events:none;background:radial-gradient(circle at 50% 56%,#fff 0%,#fff1cf 26%,rgba(255,255,255,0) 68%)}.wk-flash.on{animation:wkFlash .52s ease-out both}
@keyframes wkFlash{0%{opacity:0}10%{opacity:.95}100%{opacity:0}}
.wk-skip{position:absolute;top:calc(14px + var(--safe-t,0px));right:14px;pointer-events:auto}.wk-bottom{position:relative;width:100%;max-width:350px;display:flex;flex-direction:column;align-items:center;gap:10px;pointer-events:auto}
.wk-card{position:relative;width:100%;border-radius:20px;padding:14px 18px 16px;text-align:center;overflow:hidden;background:linear-gradient(160deg,#1a2233,#0b101a 74%);border:1px solid var(--rc,#6ee7ff);box-shadow:0 0 52px -10px var(--rc,#6ee7ff),0 22px 54px rgba(0,0,0,.62);animation:wkCardIn .5s cubic-bezier(.16,1,.3,1) both}
.wk-card>*{position:relative;z-index:1}.wk-card::before{content:'';position:absolute;inset:-45%;z-index:0;background:conic-gradient(from 0deg,transparent,rgba(255,255,255,.12),transparent 36%);animation:wkSpin 5s linear infinite}
@keyframes wkCardIn{from{opacity:0;transform:translateY(26px) scale(.9)}to{opacity:1;transform:none}}
@keyframes wkSpin{to{transform:rotate(360deg)}}
.wk-rar{font-size:11px;font-weight:900;letter-spacing:.16em;text-transform:uppercase;color:var(--rc,#6ee7ff)}.wk-main{display:flex;align-items:center;justify-content:center;gap:14px;margin:6px 0}
.wk-ovr{font-size:54px;font-weight:900;line-height:1;letter-spacing:-.02em}
.wk-txt{text-align:left;min-width:0}.wk-name{font-size:21px;font-weight:900;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:186px}.wk-sub{font-size:11px;color:var(--muted,#8b98b0);letter-spacing:.05em;text-transform:uppercase;margin-top:3px}
.wk-stats{font-size:11px;color:var(--muted,#8b98b0);font-weight:700;letter-spacing:.04em;margin-top:6px}.wk-stats b{color:var(--txt,#e9f1ff)}.wk-next{width:100%;min-height:48px}
@media (max-width:380px){.wk-ovr{font-size:46px}.wk-name{font-size:18px;max-width:150px}}
`;
let cssDone = false;
function ensureCss() {
  if (cssDone) return;
  cssDone = true;
  if (document.getElementById('wk-css')) return;
  const st = document.createElement('style');
  st.id = 'wk-css';
  st.textContent = CSS;
  document.head.appendChild(st);
}
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function hashId(str) {
  let h = 7;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 997;
  return h;
}
function makeSmokeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255,255,255,0.8)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.3)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 18 + ((i * 37) % 24);
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    const hole = g.createRadialGradient(x, y, 2, x, y, 22);
    hole.addColorStop(0, 'rgba(0,0,0,0.35)');
    hole.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = hole;
    g.beginPath();
    g.arc(x, y, 22, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
export function createWalkout(sceneMgr, sfx) {
  const scene = sceneMgr.scene;
  const group = new THREE.Group();
  group.name = 'walkout';
  group.position.set(0, 0, SZ);
  group.visible = false;
  scene.add(group);
  // ---- Dark dome: only visible from inside, occludes the arena behind us.
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(30, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x020409, side: THREE.BackSide, fog: false })
  );
  dome.renderOrder = -10;
  group.add(dome);
  // ---- Stage floor.
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(15, 44),
    new THREE.MeshStandardMaterial({ color: 0x0d1220, roughness: 0.48, metalness: 0.35, fog: false })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  group.add(floor);
  // ---- Tunnel arch the player runs out of.
  const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x0a1120, roughness: 0.55, metalness: 0.45, emissive: 0x14233d, emissiveIntensity: 0.7, fog: false });
  const trimMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, fog: false, toneMapped: false });
  const arch = new THREE.Group();
  arch.position.set(0, 0, -8.2);
  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.6, 0.7), tunnelMat);
    pillar.position.set(sx * 2.15, 2.3, 0);
    arch.add(pillar);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 4.2, 0.1), trimMat);
    strip.position.set(sx * 1.74, 2.2, 0.38);
    arch.add(strip);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.7, 0.7), tunnelMat);
  beam.position.set(0, 4.5, 0);
  arch.add(beam);
  const topStrip = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.07, 0.1), trimMat);
  topStrip.position.set(0, 4.1, 0.38);
  arch.add(topStrip);
  group.add(arch);
  // ---- Reveal ring on the floor.
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0, fog: false, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.045, 8, 56), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.035;
  group.add(ring);
  // ---- Spotlights (rarity colour is assigned on play).
  const target = new THREE.Object3D();
  target.position.set(0, 1.05, 0.2);
  group.add(target);
  const mkSpot = (x, y, z, intensity, angle) => {
    const s = new THREE.SpotLight(0xffffff, intensity, 48, angle, 0.68, 2);
    s.position.set(x, y, z);
    s.target = target;
    group.add(s);
    return s;
  };
  const spotA = mkSpot(-4.8, 7.0, 3.4, 900, 0.46);
  const spotB = mkSpot(4.8, 7.0, 3.4, 440, 0.52);
  const spotC = mkSpot(0, 8.2, -2.2, 820, 0.4);
  const flashLight = new THREE.PointLight(0xfff0d0, 0, 32, 2);
  flashLight.position.set(0, 1.7, 0.7);
  group.add(flashLight);
  // ---- Smoke sprites.
  const smokeTex = makeSmokeTexture();
  const smokes = [];
  for (let i = 0; i < 18; i++) {
    const mat = new THREE.SpriteMaterial({ map: smokeTex, color: 0x9fb6d6, transparent: true, opacity: 0, depthWrite: false, fog: false });
    const sprite = new THREE.Sprite(mat);
    const ang = (i / 18) * Math.PI * 2 + (i % 5) * 0.27;
    const rad = 1.7 + ((i * 53) % 34) / 10;
    sprite.position.set(Math.cos(ang) * rad, 0.2, Math.sin(ang) * rad * 0.85 + 0.5);
    const sc = 2.4 + ((i * 29) % 26) / 10;
    sprite.scale.set(sc, sc, 1);
    sprite.userData = { baseY: 0.2 + ((i * 17) % 16) / 10, phase: (i * 1.7) % 6.28, vy: 0.22 + ((i * 13) % 5) / 10, baseOp: 0.1 + ((i * 11) % 10) / 100, rot: ((i % 2) ? 0.3 : -0.25) };
    group.add(sprite);
    smokes.push(sprite);
  }
  let active = false;
  let revealed = false;
  let time = 0;
  let clock = 0;
  let rarityKey = 'bronze';
  let playerMesh = null;
  let runner = null;
  let pendingDone = null;
  let pendingResolve = null;
  let savedCam = null;
  let savedLights = null;
  let overlay = null;
  let overlaySkip = null;
  let overlayBottom = null;
  let overlayFlash = null;
  function removeOverlay() {
    if (!overlay) return;
    const sk = overlaySkip;
    const nx = overlay.querySelector('[data-wk="next"]');
    if (sk) sk.removeEventListener('click', onSkipClick);
    if (nx) nx.removeEventListener('click', onNextClick);
    if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    overlaySkip = null;
    overlayBottom = null;
    overlayFlash = null;
  }
  function onSkipClick() {
    try { if (sfx && sfx.play) sfx.play('uiClick'); } catch (e) { /* noop */ }
    finish();
  }
  function onNextClick() {
    try { if (sfx && sfx.play) sfx.play('uiClick'); } catch (e) { /* noop */ }
    finish();
  }
  function buildOverlay(player, rk) {
    removeOverlay();
    const hexCss = RARITY_CSS[rk] || RARITY_CSS.bronze;
    const ovr = overallOf(player.stats);
    const el = document.createElement('div');
    el.className = 'wk-ov';
    el.innerHTML = `
      <div class="wk-flash" data-wk="flash"></div>
      <button class="btn small ghost wk-skip" data-wk="skip">ПРОПУСТИТЬ ▶▶</button>
      <div class="wk-bottom wk-hidden" data-wk="bottom">
        <div class="wk-card" style="--rc:${hexCss}">
          <div class="wk-rar">${RARITY_RU[rk] || rk} · ${ROLE_RU[player.role] || player.role}</div>
          <div class="wk-main">
            <div class="wk-ovr">${ovr}</div>
            <div class="wk-txt">
              <div class="wk-name">${esc(player.name)}</div>
              <div class="wk-sub">${STYLE_RU[player.style] || player.style} · ${DISTRICT_RU[player.district] || player.district}</div>
            </div>
          </div>
          <div class="wk-stats">СКО <b>${player.stats.pac}</b> · УДР <b>${player.stats.sho}</b> · ДРБ <b>${player.stats.drb}</b> · ОТБ <b>${player.stats.def}</b></div>
        </div>
        <button class="btn primary wide wk-next" data-wk="next">ДАЛЕЕ</button>
      </div>`;
    document.body.appendChild(el);
    overlay = el;
    overlaySkip = el.querySelector('[data-wk="skip"]');
    overlayBottom = el.querySelector('[data-wk="bottom"]');
    overlayFlash = el.querySelector('[data-wk="flash"]');
    overlaySkip.addEventListener('click', onSkipClick);
    el.querySelector('[data-wk="next"]').addEventListener('click', onNextClick);
  }
  function doReveal() {
    revealed = true;
    ringMat.opacity = 0.9;
    if (overlaySkip) overlaySkip.classList.add('wk-hidden');
    if (overlayBottom) overlayBottom.classList.remove('wk-hidden');
    if (overlayFlash) {
      overlayFlash.classList.remove('on');
      void overlayFlash.offsetWidth;
      overlayFlash.classList.add('on');
    }
    try { if (sfx && sfx.play) sfx.play('reveal', { rarity: RARITY_IDX[rarityKey] || 0 }); } catch (e) { /* noop */ }
    try { if (sceneMgr.addShake) sceneMgr.addShake(0.32); } catch (e) { /* noop */ }
  }
  function disposePlayer() {
    if (!playerMesh) return;
    group.remove(playerMesh.group);
    try { playerMesh.dispose(); } catch (e) { /* noop */ }
    playerMesh = null;
    runner = null;
  }
  function restoreStage() {
    if (savedCam && sceneMgr.camera) {
      sceneMgr.camera.position.copy(savedCam.pos);
      sceneMgr.camera.quaternion.copy(savedCam.quat);
    }
    savedCam = null;
    if (savedLights) {
      const L = sceneMgr.lights;
      if (L) {
        for (const k of Object.keys(savedLights)) {
          if (L[k]) L[k].intensity = savedLights[k];
        }
      }
    }
    savedLights = null;
  }
  function finish() {
    if (!active) return;
    active = false;
    revealed = false;
    time = 0;
    group.visible = false;
    restoreStage();
    disposePlayer();
    removeOverlay();
    spotA.intensity = 0;
    spotB.intensity = 0;
    spotC.intensity = 0;
    flashLight.intensity = 0;
    ringMat.opacity = 0;
    const done = pendingDone;
    const res = pendingResolve;
    pendingDone = null;
    pendingResolve = null;
    if (done) {
      try { done(); } catch (e) { console.warn('[walkout] onDone failed:', e); }
    }
    if (res) res();
  }
  function play(opts = {}) {
    ensureCss();
    if (active) finish();
    let player = opts.player;
    if (typeof player === 'string') player = getPlayerById(player);
    if (!player || !player.stats) {
      const done = typeof opts.onDone === 'function' ? opts.onDone : null;
      if (done) { try { done(); } catch (e) { /* noop */ } }
      return Promise.resolve();
    }
    rarityKey = (opts.rarity && RARITY_HEX[opts.rarity]) ? opts.rarity : (RARITY_HEX[player.rarity] ? player.rarity : 'bronze');
    const hex = RARITY_HEX[rarityKey];
    spotA.color.setHex(hex);
    spotC.color.setHex(hex);
    spotB.color.setHex(0xdfe9ff);
    trimMat.color.setHex(hex);
    ringMat.color.setHex(hex);
    ringMat.opacity = 0;
    smokes.forEach((s, i) => s.material.color.setHex(i % 3 === 0 ? hex : 0x8fa4c4));
    // Dim the arena lights and take over the camera.
    savedLights = null;
    const L = sceneMgr.lights;
    if (L) {
      savedLights = {};
      for (const k of ['hemi', 'key', 'rim']) {
        if (L[k]) {
          savedLights[k] = L[k].intensity;
          L[k].intensity = savedLights[k] * 0.06;
        }
      }
    }
    const cam = sceneMgr.camera;
    savedCam = cam ? { pos: cam.position.clone(), quat: cam.quaternion.clone() } : null;
    disposePlayer();
    const mesh = createPlayerMesh({
      id: hashId(String(player.id)),
      role: player.role,
      look: player.look || {},
      rarity: RARITY_IDX[rarityKey] || 0,
      team: 0,
    });
    playerMesh = mesh;
    group.add(mesh.group);
    runner = { pos: { x: 0, z: START_Z }, vel: { x: 0, z: 0 }, facingAngle: Math.PI / 2, state: 'run', sprinting: true, ult: { active: null } };
    mesh.update(0, runner, 0);
    buildOverlay(player, rarityKey);
    time = 0;
    clock = 0;
    revealed = false;
    active = true;
    group.visible = true;
    try { if (sfx && sfx.play) sfx.play('boxOpen'); } catch (e) { /* noop */ }
    return new Promise((resolve) => {
      pendingResolve = resolve;
      pendingDone = typeof opts.onDone === 'function' ? opts.onDone : null;
    });
  }
  function update(dt) {
    if (!active) return;
    const d = Math.min(0.1, Math.max(0, Number(dt) || 0));
    time += d;
    clock += d;
    // ---- Camera: slow orbit, push-in on reveal.
    const cam = sceneMgr.camera;
    if (cam) {
      const zoom = revealed ? Math.min(1, (time - REVEAL_AT) / 0.55) : 0;
      const ez = zoom * zoom * (3 - 2 * zoom);
      const orbit = Math.sin(clock * 0.7) * 0.55 * (1 - ez * 0.75);
      cam.position.set(orbit, 1.62 - ez * 0.18, SZ + 6.5 - ez * 1.5);
      cam.lookAt(0, 1.12 + ez * 0.06, SZ + 0.35);
    }
    // ---- Spotlights.
    const pulse = 0.86 + Math.sin(clock * 7.5) * 0.1;
    const surge = revealed ? Math.max(0, 1 - (time - REVEAL_AT) / 0.45) : 0;
    spotA.position.x = -4.8 + Math.sin(clock * 1.5) * 1.3;
    spotB.position.x = 4.8 + Math.sin(clock * 1.25 + 1.7) * 1.25;
    spotC.position.z = -2.2 + Math.cos(clock * 1.1) * 1.1;
    const k = pulse * (1 + surge * 0.8);
    spotA.intensity = 120 * k;
    spotB.intensity = 55 * k;
    spotC.intensity = 105 * k;
    flashLight.intensity = surge > 0 ? 140 * surge * surge : 0;
    // ---- Ring.
    if (revealed) {
      ringMat.opacity = 0.55 + Math.sin(clock * 4) * 0.2;
      const rs = 1 + Math.sin(clock * 3.2) * 0.05;
      ring.scale.set(rs, rs, 1);
    }
    // ---- Smoke.
    const fadeIn = Math.min(1, time / 0.4);
    for (const s of smokes) {
      const u = s.userData;
      const frac = ((clock * u.vy + u.phase) % 3.2) / 3.2;
      s.position.y = u.baseY + frac * 3.0;
      s.material.opacity = u.baseOp * (1 - frac) * (0.65 + Math.sin(clock * 1.3 + u.phase) * 0.35) * fadeIn;
      s.material.rotation += u.rot * d;
    }
    // ---- Runner.
    if (runner && playerMesh) {
      const runT = Math.min(1, time / RUN_DUR);
      const ease = 1 - Math.pow(1 - runT, 2.3);
      runner.pos.z = START_Z + (END_Z - START_Z) * ease;
      runner.vel.z = runT < 1 ? ((END_Z - START_Z) * 2.3 * Math.pow(1 - runT, 1.3)) / RUN_DUR : 0;
      runner.state = runT < 1 ? 'run' : 'idle';
      runner.sprinting = runT < 0.75;
      playerMesh.update(d, runner, clock);
    }
    if (!revealed && time >= REVEAL_AT) doReveal();
    if (time >= DURATION) finish();
  }
  function skip() {
    if (!active) return;
    try { if (sfx && sfx.play) sfx.play('uiClick'); } catch (e) { /* noop */ }
    finish();
  }
  function setVisible(v) {
    group.visible = !!v;
    if (overlay) overlay.style.display = v ? '' : 'none';
  }
  function dispose() {
    if (active) finish();
    removeOverlay();
    disposePlayer();
    group.traverse((o) => {
      if (o.isMesh || o.isSprite) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (o.material.map) o.material.map.dispose();
          o.material.dispose();
        }
      }
    });
    if (smokeTex) smokeTex.dispose();
    if (group.parent) group.parent.remove(group);
    spotA.intensity = 0;
    spotB.intensity = 0;
    spotC.intensity = 0;
    flashLight.intensity = 0;
  }
  return {
    play,
    skip,
    update,
    setVisible,
    dispose,
    get active() { return active; },
  };
}