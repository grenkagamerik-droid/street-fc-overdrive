// HUD controller — scoreboard, clock, overdrive meter, 2D radar, off-screen arrows,
// event banners, replay overlay and camera/pause buttons.
// createHud(root, handlers) -> { update(dt, ctx), banner, setUltReady, setOverdrive, showReplay, setCameraLabel, setVisible, setEditLabel }

import { PITCH, PLAYER } from '../core/constants.js';
import { clamp } from '../core/math.js';

export function createHud(root, handlers = {}) {
  const $ = (sel) => root.querySelector(sel);
  const elScoreHome = $('#hudScoreHome');
  const elScoreAway = $('#hudScoreAway');
  const elClock = $('#hudClock');
  const elOdFill = $('#hudOdFill');
  const elOdPct = $('#hudOdPct');
  const elBanner = $('#hudBanner');
  const elBannerTitle = $('#hudBannerTitle');
  const elBannerSub = $('#hudBannerSub');
  const elReplay = $('#hudReplay');
  const elReplayInfo = $('#hudReplayInfo');
  const elCamLabel = $('#hudCamLabel');
  const elPhase = $('#hudPhase');
  const radar = $('#hudRadar');
  const arrows = $('#hudArrows');
  let rctx = radar ? radar.getContext('2d') : null;

  let bannerTimer = 0;
  let lastScore = [0, 0];
  let flashTimer = 0;
  const arrowEls = {};

  if (elReplay) {
    const skip = elReplay.querySelector('[data-act="skip"]');
    if (skip) skip.addEventListener('click', () => handlers.onSkipReplay && handlers.onSkipReplay());
  }
  const camBtn = $('#hudCamBtn');
  if (camBtn) camBtn.addEventListener('click', () => handlers.onCamera && handlers.onCamera());
  const pauseBtn = $('#hudPause');
  if (pauseBtn) pauseBtn.addEventListener('click', () => handlers.onPause && handlers.onPause());

  function fmtTime(s) {
    const t = Math.max(0, Math.ceil(s));
    const m = Math.floor(t / 60);
    return `${m}:${String(t % 60).padStart(2, '0')}`;
  }

  function banner(title, sub = '', ms = 1600, cls = '') {
    if (!elBanner) return;
    elBannerTitle.textContent = title;
    elBannerSub.textContent = sub;
    elBanner.className = 'hud-banner show ' + cls;
    bannerTimer = ms / 1000;
  }

  function setUltReady(ready) {
    const el = $('#hudUlt');
    if (el) el.classList.toggle('ready', !!ready);
  }

  // Impact flash: a vignette pulse over the whole screen — the one hit cue that never
  // gets lost in a crowd. Fades out on a CSS transition, so it costs nothing per frame.
  const elFx = document.createElement('div');
  elFx.className = 'hud-impact';
  elFx.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;z-index:60';
  root.appendChild(elFx);
  function impact(strength = 1, rgb = '255,170,80') {
    const a = (0.26 + 0.34 * clamp(strength, 0, 1)).toFixed(2);
    elFx.style.background = `radial-gradient(ellipse at 50% 52%, rgba(${rgb},0) 30%, rgba(${rgb},${a}) 100%)`;
    elFx.style.transition = 'none';
    elFx.style.opacity = '1';
    setTimeout(() => { elFx.style.transition = 'opacity 420ms ease-out'; elFx.style.opacity = '0'; }, 50);
  }
  function setOverdrive(v) {
    const p = clamp(v, 0, 100);
    if (elOdFill) elOdFill.style.width = `${p}%`;
    if (elOdPct) elOdPct.textContent = `${Math.round(p)}%`;
  }
  function showReplay(on, info = '') {
    if (!elReplay) return;
    elReplay.classList.toggle('show', !!on);
    if (elReplayInfo) elReplayInfo.textContent = info;
  }
  function setCameraLabel(label) { if (elCamLabel) elCamLabel.textContent = label; }
  function setVisible(v) { root.classList.toggle('hud-hidden', !v); }
  function setEditLabel(on) { if (camBtn) camBtn.textContent = on ? 'ГОТОВО' : (camBtn.dataset.label || 'КАМЕРА'); }

  function drawRadar(state) {
    if (!rctx) return;
    // Portrait: the camera looks "up the pitch", so the radar is drawn vertically too
    // (long axis = screen vertical, +x up, attacked goal at the top).
    const vert = window.innerHeight > window.innerWidth;
    const wantW = vert ? 116 : 188, wantH = vert ? 188 : 116;
    if (radar.width !== wantW || radar.height !== wantH) { radar.width = wantW; radar.height = wantH; }
    const W = radar.width, H = radar.height;
    rctx = radar.getContext('2d');
    rctx.clearRect(0, 0, W, H);
    const pad = 8;
    const w = W - pad * 2, h = H - pad * 2;
    const ux = (x) => pad + ((x + PITCH.halfX) / (PITCH.halfX * 2)) * (vert ? h : w);
    const uz = (z) => pad + ((z + PITCH.halfZ) / (PITCH.halfZ * 2)) * (vert ? w : h);
    const px = (x, z) => (vert ? uz(z) : ux(x));
    const py = (x, z) => (vert ? (H - ux(x)) : uz(z));
    rctx.fillStyle = 'rgba(10,14,22,0.62)';
    rctx.fillRect(pad, pad, w, h);
    rctx.strokeStyle = 'rgba(150,190,255,0.55)';
    rctx.lineWidth = 1.5;
    rctx.strokeRect(pad, pad, w, h);
    if (vert) {
      rctx.beginPath(); rctx.moveTo(pad, H / 2); rctx.lineTo(pad + w, H / 2); rctx.stroke();
      rctx.beginPath(); rctx.arc(W / 2, H / 2, w * 0.24, 0, Math.PI * 2); rctx.stroke();
    } else {
      rctx.beginPath(); rctx.moveTo(W / 2, pad); rctx.lineTo(W / 2, pad + h); rctx.stroke();
      rctx.beginPath(); rctx.arc(W / 2, pad + h / 2, h * 0.16, 0, Math.PI * 2); rctx.stroke();
    }
    // goal mouths
    rctx.strokeStyle = '#ffd24a';
    rctx.lineWidth = 3;
    const gh = (PITCH.halfZ ? 5 / (PITCH.halfZ * 2) : 0.2) * (vert ? w : h);
    if (vert) {
      rctx.beginPath(); rctx.moveTo(W / 2 - gh / 2, pad); rctx.lineTo(W / 2 + gh / 2, pad); rctx.stroke();
      rctx.beginPath(); rctx.moveTo(W / 2 - gh / 2, pad + h); rctx.lineTo(W / 2 + gh / 2, pad + h); rctx.stroke();
    } else {
      rctx.beginPath(); rctx.moveTo(pad, pad + h / 2 - gh / 2); rctx.lineTo(pad, pad + h / 2 + gh / 2); rctx.stroke();
      rctx.beginPath(); rctx.moveTo(pad + w, pad + h / 2 - gh / 2); rctx.lineTo(pad + w, pad + h / 2 + gh / 2); rctx.stroke();
    }

    for (const p of state.players) {
      const isActive = p.team === 0 && p.id === state.players[state.activeIdx[0]]?.id;
      rctx.beginPath();
      rctx.arc(px(p.pos.x, p.pos.z), py(p.pos.x, p.pos.z), p.isGK ? 3 : isActive ? 4.6 : 3.4, 0, Math.PI * 2);
      rctx.fillStyle = p.team === 0 ? (isActive ? '#8fe3ff' : '#2f6bff') : '#ff4a5a';
      rctx.fill();
      if (isActive) { rctx.strokeStyle = '#fff'; rctx.lineWidth = 1.4; rctx.stroke(); }
    }
    rctx.beginPath();
    rctx.arc(px(state.ball.pos.x, state.ball.pos.z), py(state.ball.pos.x, state.ball.pos.z), 2.6, 0, Math.PI * 2);
    rctx.fillStyle = '#ffe37a';
    rctx.fill();
    rctx.strokeStyle = 'rgba(0,0,0,0.6)'; rctx.lineWidth = 1; rctx.stroke();
  }

  function placeArrow(key, label, screen, W, H, color) {
    let el = arrowEls[key];
    if (!el) {
      el = document.createElement('div');
      el.className = 'hud-arrow';
      el.textContent = label;
      if (arrows) arrows.appendChild(el);
      arrowEls[key] = el;
    }
    if (!screen || screen.on) { el.style.display = 'none'; return; }
    el.style.display = 'flex';
    const ang = Math.atan2(screen.y - H / 2, screen.x - W / 2);
    const rx = W * 0.42, ry = H * 0.4;
    const x = W / 2 + Math.cos(ang) * rx;
    const y = H / 2 + Math.sin(ang) * ry;
    el.style.transform = `translate(${x}px, ${y}px) rotate(${ang}rad)`;
    el.style.color = color;
  }

  function update(dt, ctx) {
    const state = ctx.state;
    if (!state) return;
    // score / clock
    if (elScoreHome && lastScore[0] !== state.score[0]) { elScoreHome.textContent = state.score[0]; flashTimer = 0.8; }
    if (elScoreAway && lastScore[1] !== state.score[1]) { elScoreAway.textContent = state.score[1]; flashTimer = 0.8; }
    lastScore[0] = state.score[0]; lastScore[1] = state.score[1];
    if (elClock) elClock.textContent = ctx.compact ? fmtTime(Math.max(0, state.duration - state.time)) : fmtTime(Math.max(0, state.duration - state.time));
    setOverdrive(state.overdrive[0]);
    // phase hint
    if (elPhase) {
      const map = { kickoff: 'СТАРТ', play: '', goal: 'ГОЛ!', foul: 'ФОЛ', ended: 'МАТЧ ЗАВЕРШЁН' };
      elPhase.textContent = map[state.phase] || '';
    }
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0 && elBanner) elBanner.classList.remove('show');
    }
    if (flashTimer > 0) flashTimer -= dt;

    drawRadar(state);
    if (arrows && ctx.camera) {
      const W = ctx.camera.w || window.innerWidth, H = ctx.camera.h || window.innerHeight;
      const proj = ctx.project;
      if (proj) {
        const act = state.players[state.activeIdx[0]];
        const mate = act ? state.players.find((p) => p.team === 0 && p.id !== act.id && !p.isGK) : null;
        placeArrow('ball', '⚽', proj(state.ball.pos), W, H, '#ffe37a');
        if (mate) placeArrow('mate', '▽', proj({ x: mate.pos.x, y: 1.2, z: mate.pos.z }), W, H, '#8fe3ff');
      }
    }
  }

  return { update, banner, impact, setUltReady, setOverdrive, showReplay, setCameraLabel, setVisible, setEditLabel };
}
