// STREET FC: OVERDRIVE — boot, screen router, game loop, rewards, settings.
import { createSceneManager } from './render/sceneManager.js';
import { buildArena } from './render/arenas.js';
import { createCameraRig, worldToScreen } from './render/cameraRig.js';
import { createVFX } from './render/vfx.js';
import { createWalkout } from './render/walkoutScene.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { createInputTouch } from './ui/inputTouch.js';
import { createHud } from './ui/hudController.js';
import { createMenuScreen } from './ui/menuScreens.js';
import { createSquadScreen } from './ui/squadScreen.js';
import { createShopScreen } from './ui/shopScreen.js';
import { createMatchSession, buildAwayRoster } from './matchSession.js';
import { createSaveProfile, loadSave, saveProfile, resetProgress } from './meta/saveManager.js';
import { getBossProfile, difficultyProfile } from './ai/bossProfiles.js';
import { ARENAS } from './core/constants.js';
import { clamp } from './core/math.js';
import { addXp, matchReward, updateQuests, duplicateToShards } from './meta/progression.js';
import { computeSquad } from './meta/chemistry.js';
import { getPlayerById, overallOf } from './meta/rosterData.js';

const $ = (id) => document.getElementById(id);
const app = {
  profile: null, sfx: null, sm: null, rig: null, vfx: null, session: null, walkout: null,
  arenaCtl: null, arenaIndex: -1, cameraPreset: 'tv', screen: null, screenName: '',
  settings: () => app.profile.settings || (app.profile.settings = { graphics: 'standard', bloom: true, vibration: true, leftHanded: false, hudLayout: {}, stickSize: 1 }),
  save: async () => { try { await saveProfile(app.profile); } catch (e) { /* memory copy kept */ } },
  toast: (text, ms = 1800) => toast(text, ms),
  applySettings: () => applySettings(),
  go: (name, params) => go(name, params),
  back: () => go('home'),
  startMatch: (cfg) => startMatch(cfg),
  replaceProfile: (p) => { app.profile = p; applySettings(); saveAndRefresh(); },
};

let touch = null, hud = null;
let booted = false;
let lastNow = 0, running = false;
let bgTime = 0;

// ------------------------------------------------------------------ toast / overlays
function toast(text, ms = 1800) {
  const root = $('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  root.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

function ensureStyle(id, css) {
  if (document.getElementById(id)) return;
  const s = document.createElement('style');
  s.id = id; s.textContent = css;
  document.head.appendChild(s);
}

ensureStyle('mainOverlayCss', `
.toast{pointer-events:none;margin:6px auto;padding:10px 16px;border-radius:12px;background:var(--panel2,#182030);border:1px solid var(--line,rgba(140,180,255,.16));color:var(--txt,#e9f1ff);font-size:13px;font-weight:700;transition:opacity .25s,transform .25s}
.toast.out{opacity:0;transform:translateY(-6px)}
.ovl{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(4,7,13,.72);backdrop-filter:blur(6px)}
.ovl-card{width:min(420px,94vw);max-height:90vh;overflow:auto;border-radius:18px;padding:18px;background:linear-gradient(165deg,#16233c,#0a0f1a 78%);border:1px solid var(--line,rgba(140,180,255,.16));color:var(--txt,#e9f1ff);text-align:center}
.ovl-card h2{margin:0 0 6px;font-size:22px;letter-spacing:.04em}
.ovl-sub{color:var(--muted,#8b98b0);font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
.ovl-score{font-size:44px;font-weight:900;margin:10px 0 4px;letter-spacing:.04em}
.ovl-score .w{color:var(--green,#34d399)} .ovl-score .l{color:var(--red,#ff4a5a)} .ovl-score .d{color:var(--gold,#ffd24a)}
.ovl-row{display:flex;justify-content:space-between;gap:8px;padding:7px 10px;margin:6px 0;border-radius:11px;background:rgba(255,255,255,.04);font-size:13px}
.ovl-row b{color:var(--gold,#ffd24a)}
.ovl-btns{display:flex;gap:10px;margin-top:14px}
.ovl-btns button{flex:1;min-height:48px;border-radius:13px;border:1px solid var(--line,rgba(140,180,255,.16));background:var(--panel2,#182030);color:var(--txt,#e9f1ff);font-weight:800;font-size:14px;cursor:pointer}
.ovl-btns button.pri{background:linear-gradient(135deg,var(--accent,#6ee7ff),var(--accent2,#a06bff));color:#06101c;border:none}
`);

function makeOverlay(html) {
  const root = $('modalRoot') || $('app');
  const el = document.createElement('div');
  el.className = 'ovl';
  el.innerHTML = `<div class="ovl-card">${html}</div>`;
  root.appendChild(el);
  return el;
}

// ------------------------------------------------------------------ settings
function applySettings() {
  const s = app.settings();
  try { app.sm && app.sm.setQuality(s.graphics || 'standard'); } catch (e) { /* quality fallback */ }
  try { app.vfx && app.vfx.setQuality(s.graphics === 'ultra' ? 'ultra' : s.graphics === 'eco' ? 'eco' : 'standard'); } catch (e) { /* */ }
  try {
    app.sfx && app.sfx.setEnabled(s.sound !== false);
    app.sfx && app.sfx.setMasterVolume(typeof s.volume === 'number' ? s.volume : 0.8);
  } catch (e) { /* */ }
  if (touch && s.hudLayout) { try { touch.resetLayout && null; } catch (e) { /* */ } }
  document.body.classList.toggle('left-handed', !!s.leftHanded);
  if (touch && touch.layout && (s.leftHanded != null)) {
    try { touch.applyLayout && touch.applyLayout(s.hudLayout || {}, { leftHanded: !!s.leftHanded, stickSize: s.stickSize || 1 }); } catch (e) { /* */ }
  }
}

async function saveAndRefresh() {
  await app.save();
}

// ------------------------------------------------------------------ arenas
function setArena(index) {
  const i = clamp(index | 0, 0, ARENAS.length - 1);
  if (app.arenaIndex === i && app.arenaCtl) return;
  if (app.arenaCtl) { try { app.arenaCtl.dispose && app.arenaCtl.dispose(); } catch (e) { /* */ } }
  const preset = ARENAS[i] || ARENAS[0];
  app.arenaCtl = buildArena(app.sm.scene, preset, app.sm.lights);
  app.arenaIndex = i;
  try { app.sm.setFog && app.sm.setFog(preset.fogColor ?? 0x0a1220, preset.fogDensity ?? 0.012); } catch (e) { /* */ }
}

// ------------------------------------------------------------------ screens
const screenFactories = {
  menu: () => createMenuScreen(app, screenHost()),
  squad: () => createSquadScreen(app, screenHost()),
  shop: () => createShopScreen(app, screenHost()),
};
const screenCache = {};

function screenHost() {
  const root = $('screenRoot');
  let host = root.querySelector('.screen.active');
  if (!host) {
    host = document.createElement('div');
    host.className = 'screen active';
    root.appendChild(host);
  }
  return host;
}

const MENU_SCREENS = new Set(['home', 'menu', 'league', 'modes', 'settings', 'howto']);

async function go(name, params = {}) {
  if (name === 'match') return startMatch(params);
  if (app.screen && app.screen.unmount) { try { app.screen.unmount(); } catch (e) { /* */ } }
  app.screen = null;
  const root = $('screenRoot');
  if (root) root.innerHTML = '';
  $('hud') && $('hud').classList.add('hidden');
  if (app.session && app.session.state) app.session.stop();
  app.screenName = name;
  const which = MENU_SCREENS.has(name) ? 'menu' : name;
  const factory = screenFactories[which] || screenFactories.menu;
  const scr = factory();
  app.screen = scr;
  const p = which === 'menu' ? { screen: MENU_SCREENS.has(name) ? name : 'home', ...params } : params;
  if (scr && scr.mount) scr.mount(p);
  else if (which === 'menu') { app.screen = null; screenCache.menu = null; }
  if (app.arenaCtl) { /* menu backdrop: keep last arena */ }
}

// ------------------------------------------------------------------ match
const PAUSED_CSS = `
.pause-menu{position:absolute;inset:0;z-index:55;display:flex;align-items:center;justify-content:center;background:rgba(4,7,13,.62);backdrop-filter:blur(4px)}
.pause-menu .pm{width:min(340px,90vw);display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:18px;background:linear-gradient(165deg,#16233c,#0a0f1a 78%);border:1px solid var(--line,rgba(140,180,255,.16))}
.pause-menu h3{margin:0 0 4px;text-align:center;letter-spacing:.08em}
.pause-menu button{min-height:48px;border-radius:13px;border:1px solid var(--line,rgba(140,180,255,.16));background:var(--panel2,#182030);color:var(--txt,#e9f1ff);font-weight:800;font-size:14px;cursor:pointer}
.pause-menu button.pri{background:linear-gradient(135deg,var(--accent,#6ee7ff),var(--accent2,#a06bff));color:#06101c;border:none}
`;
ensureStyle('pauseCss', PAUSED_CSS);

let pauseEl = null;
function showPause() {
  if (pauseEl || !app.session || !app.session.state) return;
  app.session.setPaused(true);
  pauseEl = document.createElement('div');
  pauseEl.className = 'pause-menu';
  pauseEl.innerHTML = `<div class="pm"><h3>ПАУЗА</h3>
    <button class="pri" data-a="resume">ПРОДОЛЖИТЬ</button>
    <button data-a="camera">КАМЕРА: <span id="pmCam">ТВ ПРО</span></button>
    <button data-a="quit">ВЫЙТИ В МЕНЮ</button></div>`;
  ($('app') || document.body).appendChild(pauseEl);
  pauseEl.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    app.sfx && app.sfx.play('uiClick', { volume: 0.7 });
    if (a.dataset.a === 'resume') closePause();
    else if (a.dataset.a === 'camera') { const np = app.rig.nextPreset ? app.rig.nextPreset() : null; app.cameraPreset = np ? np.name : app.cameraPreset; const c = $('pmCam'); if (c) c.textContent = (app.rig.preset && app.rig.preset.label) || app.cameraPreset.toUpperCase(); }
    else if (a.dataset.a === 'quit') { closePause(true); go('home'); }
  });
}
function closePause(noResume) {
  if (pauseEl) { pauseEl.remove(); pauseEl = null; }
  if (!noResume && app.session && app.session.state) app.session.setPaused(false);
  else if (noResume && app.session && app.session.state) app.session.setPaused(false);
}

function ghostRosterFromData(data) {
  const entries = (data.squad || []).map((e) => ({ playerId: e.playerId, level: e.level, shards: e.shards }));
  const sq = computeSquad(entries);
  return sq.adjusted.map((a) => {
    const src = getPlayerById(a.playerId) || {};
    const order = ['bronze', 'silver', 'gold', 'elite', 'icon'];
    return {
      name: a.name, role: a.role, style: a.style, district: a.district,
      stats: { ...a.stats, ovr: overallOf(a.stats) }, look: src.look || {},
      rarityIdx: Math.max(0, order.indexOf(a.rarity)),
    };
  });
}

async function startMatch(cfg = {}) {
  if (app.screen && app.screen.unmount) { try { app.screen.unmount(); } catch (e) { /* */ } }
  app.screen = null;
  const root = $('screenRoot'); if (root) root.innerHTML = '';
  const arenaIdx = cfg.arena ?? 0;
  setArena(arenaIdx);
  app.cameraPreset = cfg.cameraPreset || 'tv';
  const duration = cfg.duration ?? 180;
  const startCfg = {
    mode: cfg.mode || 'league', arena: arenaIdx, duration,
    division: cfg.division ?? 0, bossProfile: cfg.bossProfile || getBossProfile(cfg.division ?? 0),
    awayRoster: cfg.awayRoster || null, label: cfg.label || 'МАТЧ',
  };
  app.lastMatchCfg = cfg;
  $('hud').classList.remove('hidden');
  app.session.start(startCfg);
  if (app.sfx) { app.sfx.resume && app.sfx.resume(); app.sfx.play('whistle', {}); }
}

function onMatchEnd(res) {
  const { roster } = { roster: null };
  const p = app.profile;
  const win = res.winner === 0;
  const mode = res.mode || 'league';
  const rew = matchReward({ win, goals: res.score[0], mode });
  p.coins = (p.coins || 0) + rew.coins;
  p.crystals = (p.crystals || 0) + rew.crystals;
  p.stats = p.stats || { matchesPlayed: 0, wins: 0, goals: 0, boxesOpened: 0 };
  p.stats.matchesPlayed++; if (win) p.stats.wins++; p.stats.goals += res.score[0];
  // squad XP
  const ids = [p.squad.gk, p.squad.df, p.squad.fw].filter(Boolean);
  for (const id of ids) {
    const o = (p.owned || []).find((x) => x.playerId === id);
    if (!o) continue;
    const nx = addXp(o, win ? rew.xp : Math.round(rew.xp * 0.5));
    o.level = nx.level; o.xp = nx.xp;
  }
  // division progress (league: boss clears the division, opens the next arena)
  const cfg = app.lastMatchCfg || {};
  if (mode === 'league' && win) {
    p.division.matchesPlayed = (p.division.matchesPlayed || 0) + 1;
    p.division.wins = (p.division.wins || 0) + 1;
    const div = cfg.division ?? 0;
    if ((cfg.bossProfile && cfg.bossProfile.division === div) || cfg.division != null) {
      if (!p.division.cleared.includes(div)) p.division.cleared.push(div);
      if (div >= (p.division.index || 0) && div < 4) { p.division.index = div + 1; p.division.bossDefeated = false; }
    }
  }
  if (mode !== 'league' && win) { p.division.wins = (p.division.wins || 0) + 1; }
  p.quests = updateQuests(p.quests, { type: 'match', win, goals: res.score[0], mode });
  app.save();
  app.sfx && app.sfx.play(win ? 'levelUp' : 'uiBack', {});
  const cls = win ? 'w' : (res.winner === 1 ? 'l' : 'd');
  const title = win ? 'ПОБЕДА!' : res.winner === 1 ? 'ПОРАЖЕНИЕ' : 'НИЧЬЯ';
  const ovl = makeOverlay(`
    <div class="ovl-sub">${(cfg.label || mode).toUpperCase()}</div>
    <h2 class="${cls}">${title}</h2>
    <div class="ovl-score"><span class="${cls}">${res.score[0]} : ${res.score[1]}</span></div>
    <div class="ovl-row"><span>Монеты</span><b>+${rew.coins}</b></div>
    <div class="ovl-row"><span>Кристаллы</span><b>+${rew.crystals}</b></div>
    <div class="ovl-row"><span>Опыт команды</span><b>+${rew.xp}</b></div>
    <div class="ovl-row"><span>Удары / в створ</span><b>${res.shots[0]} / ${res.onTarget[0]}</b></div>
    <div class="ovl-btns"><button data-a="again" class="pri">ЕЩЁ РАЗ</button><button data-a="home">В МЕНЮ</button></div>`);
  ovl.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]'); if (!a) return;
    ovl.remove();
    if (a.dataset.a === 'again') startMatch(app.lastMatchCfg || {});
    else go('home');
  });
}

// ------------------------------------------------------------------ boot
async function boot() {
  const fill = $('bootFill'), msg = $('bootMsg');
  const step = (p, t) => { if (fill) fill.style.width = `${Math.round(p * 100)}%`; if (msg) msg.textContent = t; };
  step(0.08, 'Загрузка профиля…');
  let profile = await loadSave();
  if (!profile || typeof profile !== 'object') profile = createSaveProfile();
  if (!profile.settings) profile.settings = createSaveProfile().settings;
  if (!profile.squad) profile.squad = createSaveProfile().squad;
  if (!profile.owned) profile.owned = createSaveProfile().owned;
  if (!profile.division) profile.division = createSaveProfile().division;
  if (!profile.quests) profile.quests = createSaveProfile().quests;
  if (!profile.gachaState) profile.gachaState = createSaveProfile().gachaState;
  app.profile = profile;

  step(0.25, 'Инициализация рендера…');
  const canvas = $('gl');
  app.sm = createSceneManager(canvas, { quality: app.settings().graphics || 'standard' });
  app.rig = createCameraRig(app.sm.camera);
  app.vfx = createVFX(app.sm.scene, { quality: app.settings().graphics === 'ultra' ? 'ultra' : app.settings().graphics === 'eco' ? 'eco' : 'standard' });
  app.sfx = createSoundEngine();
  step(0.45, 'Сборка арены…');
  setArena(profile.division.index || 0);
  app.sm.resize && app.sm.resize();
  step(0.6, 'Интерфейс…');
  hud = createHud($('hud'), {
    onUlt: () => { /* handled by session via touch.ctrl.ult */ },
    onSwitch: () => app.sfx && app.sfx.play('uiClick', { volume: 0.4 }),
    onPause: () => showPause(),
    onCamera: () => { const np3 = app.rig.nextPreset(); app.cameraPreset = np3 ? np3.name : app.cameraPreset; const l = app.rig.preset; hud.setCameraLabel && hud.setCameraLabel(l ? l.label : app.cameraPreset); },
  });
  touch = createInputTouch({
    root: $('hud'),
    onUlt: () => { if (touch) touch.ctrl.ult = true; }, // control-cluster ULT button (tap), same path as #hudUlt
    onSwitch: () => app.session && app.session.nextPlayer && app.session.nextPlayer(),
    onPause: () => showPause(),
    onCamera: () => { const np3 = app.rig.nextPreset(); app.cameraPreset = np3 ? np3.name : app.cameraPreset; const l = app.rig.preset; hud.setCameraLabel && hud.setCameraLabel(l ? l.label : app.cameraPreset); },
  });
  app.hud = hud; app.touch = touch;
  app.session = createMatchSession(app);
  app.walkout = createWalkout(app.sm, app.sfx);
  // Во время 3D-выбега экраны меты скрываем, чтобы была видна сцена.
  {
    const _play = app.walkout.play.bind(app.walkout);
    app.walkout.play = (o) => {
      const el = document.getElementById('screenRoot');
      if (el) el.style.visibility = 'hidden';
      const done = o && typeof o.onDone === 'function' ? o.onDone : () => {};
      return _play({ ...o, onDone: (...a) => { if (el) el.style.visibility = ''; done(...a); } });
    };
  }
  app.onMatchEnd = onMatchEnd;
  app.touch = touch;
  touch.ctrl && (touch.ctrl.ult = false);
  const replaySkip = $('hudReplay');
  if (replaySkip) replaySkip.addEventListener('click', () => app.session && app.session.endReplay && app.session.endReplay());
  const hudUlt = $('hudUlt');
  if (hudUlt) hudUlt.addEventListener('click', () => { if (touch) touch.ctrl.ult = true; });
  applySettings();
  step(0.85, 'Меню…');
  window.addEventListener('resize', () => { app.sm.resize && app.sm.resize(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && app.session && app.session.state && !app.session.paused) showPause(); });
  await go('home');
  step(1, 'Готово');
  setTimeout(() => { const b = $('boot'); if (b) b.classList.add('hidden'); }, 350);
  booted = true;
  if (!running) { running = true; lastNow = performance.now(); requestAnimationFrame(frame); }
}

function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - lastNow) / 1000;
  lastNow = now;
  if (!(dt > 0)) dt = 1 / 60;
  dt = Math.min(dt, 0.05);
  if (app.session && app.session.state) {
    app.session.update(dt, now);
    if (app.walkout && app.walkout.active) app.walkout.update(dt);
  } else {
    // menu backdrop: slow idle camera orbit around the centre of the arena
    bgTime += dt;
    if (app.rig && app.rig.focus) {
      const a = bgTime * 0.12;
      app.sm.camera.position.set(Math.cos(a) * 24, 11 + Math.sin(bgTime * 0.05) * 0.6, Math.sin(a) * 24);
      app.sm.camera.lookAt(0, 0.6, 0);
    }
    if (app.arenaCtl && app.arenaCtl.update) app.arenaCtl.update(dt, bgTime);
    if (app.vfx) app.vfx.update(dt);
    if (app.walkout && app.walkout.active) { app.walkout.update(dt); }
  }
  if (app.sm) { app.sm.update(dt); app.sm.render(); }
}

// PWA: оффлайн-кэш (sw.js) — регистрируем только если браузер позволяет.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('[STREET FC] SW', e));
  });
}

app.boot = boot;
app.worldToScreen = (v, w, h) => worldToScreen(app.sm.camera, v, w || window.innerWidth, h || window.innerHeight);
window.__sfc = app;
boot().catch((err) => {
  const m = $('bootMsg');
  if (m) { m.textContent = `Ошибка запуска: ${err && err.message ? err.message : err}`; m.style.color = '#ff4a5a'; }
  console.error('[STREET FC] boot failed', err);
});
