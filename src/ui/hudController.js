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
  const rctx = radar ? radar.getContext('2d') : null;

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
    const W = radar.width, H = radar.height;
    rctx.clearRect(0, 0, W, H);
    const pad = 8;
    const w = W - pad * 2, h = H - pad * 2;
    rctx.fillStyle = 'rgba(10,14,22,0.62)';
    rctx.fillRect(pad, pad, w, h);
    rctx.strokeStyle = 'rgba(150,190,255,0.55)';
    rctx.lineWidth = 1.5;
    rctx.strokeRect(pad, pad, w, h);
    rctx.beginPath(); rctx.moveTo(W / 2, pad); rctx.lineTo(W / 2, pad + h); rctx.stroke();
    rctx.beginPath(); rctx.arc(W / 2, pad + h / 2, h * 0.16, 0, Math.PI * 2); rctx.stroke();
    // goal mouths
    rctx.strokeStyle = '#ffd24a';
    rctx.lineWidth = 3;
    const gh = (PITCH.halfZ ? 5 / (PITCH.halfZ * 2) : 0.2) * h;
    rctx.beginPath(); rctx.moveTo(pad, pad + h / 2 - gh / 2); rctx.lineTo(pad, pad + h / 2 + gh / 2); rctx.stroke();
    rctx.beginPath(); rctx.moveTo(pad + w, pad + h / 2 - gh / 2); rctx.lineTo(pad + w, pad + h / 2 + gh / 2); rctx.stroke();

    const mx = (x) => pad + ((x + PITCH.halfX) / (PITCH.halfX * 2)) * w;
    const mz = (z) => pad + ((z + PITCH.halfZ) / (PITCH.halfZ * 2)) * h;
    for (const p of state.players) {
      const isActive = p.team === 0 && p.id === state.players[state.activeIdx[0]]?.id;
      rctx.beginPath();
      rctx.arc(mx(p.pos.x), mz(p.pos.z), p.isGK ? 3 : isActive ? 4.6 : 3.4, 0, Math.PI * 2);
      rctx.fillStyle = p.team === 0 ? (isActive ? '#8fe3ff' : '#2f6bff') : '#ff4a5a';
      rctx.fill();
      if (isActive) { rctx.strokeStyle = '#fff'; rctx.lineWidth = 1.4; rctx.stroke(); }
    }
    rctx.beginPath();
    rctx.arc(mx(state.ball.pos.x), mz(state.ball.pos.z), 2.6, 0, Math.PI * 2);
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

  return { update, banner, setUltReady, setOverdrive, showReplay, setCameraLabel, setVisible, setEditLabel };
}
