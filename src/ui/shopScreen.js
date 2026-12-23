// STREET FC: OVERDRIVE — Shop: 4 gacha boxes, pity counters, open flow, result card.
import { BOXES, openBox, defaultGachaState } from '../meta/gachaBoxes.js';
import { getPlayerById, overallOf } from '../meta/rosterData.js';
import { updateQuests } from '../meta/progression.js';

const RARITY_ORDER = ['bronze', 'silver', 'gold', 'elite', 'icon'];
const RARITY_RU = { bronze: 'Бронза', silver: 'Серебро', gold: 'Золото', elite: 'Элита', icon: 'Икона' };
const RARITY_VAR = { bronze: 'var(--r-bronze)', silver: 'var(--r-silver)', gold: 'var(--r-gold)', elite: 'var(--r-elite)', icon: 'var(--r-icon)' };
const RARITY_CLASS = { bronze: 'rarity-0', silver: 'rarity-1', gold: 'rarity-2', elite: 'rarity-3', icon: 'rarity-4' };
const RARITY_PLUS = { silver: 'Silver+', gold: 'Gold+', elite: 'Elite+', icon: 'Icon+' };
const ROLE_RU = { GK: 'Вратарь', DF: 'Защитник', FW: 'Нападающий' };
const STYLE_RU = { tech: 'Технарь', power: 'Силовик', speed: 'Молния' };
const DISTRICT_RU = { port: 'Порт', center: 'Центр', industrial: 'Промзона', neon: 'Неон-Сити' };
const BOX_BADGE = { street: 'Бесплатно', district: 'Монеты', neon: 'Кристаллы', position: 'Выбор позиции' };
const BOX_BTN = { street: '', district: 'primary', neon: 'gold', position: 'primary' };
const POSITIONS = [
  { id: 'GK', ru: 'Вратарь', sub: 'ВРТ' },
  { id: 'DF', ru: 'Защитник', sub: 'ЗАЩ' },
  { id: 'FW', ru: 'Нападающий', sub: 'НАП' },
];

const CSS = `
.sh-money{gap:6px;flex-wrap:nowrap}
.sh-box{display:flex;flex-direction:column;gap:9px;padding:13px;position:relative;overflow:hidden}
.sh-box::before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 90% at 100% 0%,var(--sh-glow,transparent),transparent 60%)}
.sh-box.street{--sh-glow:rgba(52,211,153,.17)}
.sh-box.district{--sh-glow:rgba(110,231,255,.17)}
.sh-box.neon{--sh-glow:rgba(176,123,255,.24)}
.sh-box.position{--sh-glow:rgba(255,210,74,.19)}
.sh-box>*{position:relative;z-index:1}
.sh-name{font-size:16px;font-weight:900;line-height:1.15}
.sh-desc{flex:1 1 auto;margin:0}
.sh-pity-head{text-transform:uppercase;letter-spacing:.1em;font-weight:900;font-size:10px}
.sh-pity{display:flex;flex-direction:column;gap:6px;padding:9px 10px;border-radius:12px;background:rgba(8,12,20,.55);border:1px solid var(--line)}
.sh-pity-row{display:flex;flex-direction:column;gap:4px}
.sh-pity-row .bar{height:7px}
.sh-pity-row .bar-fill.silver{background:linear-gradient(90deg,#8f9bb0,#e6edf7)}
.sh-pity-row .bar-fill.gold{background:linear-gradient(90deg,#ffb020,#ffe37a)}
.sh-pity-row .bar-fill.elite{background:linear-gradient(90deg,#7a4bff,#c9a6ff)}
.sh-pity-row .bar-fill.icon{background:linear-gradient(90deg,#ffd24a,#fff3c4)}
.sh-need{color:#ffb9bf}
.sh-open{min-height:48px}
.sh-pos-back,.sh-res-back{position:fixed;inset:0;z-index:80;background:rgba(3,5,10,.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px}
.sh-pos,.sh-res{width:100%;max-width:420px;background:var(--panel2);border:1px solid var(--line);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:12px;box-shadow:0 20px 60px rgba(0,0,0,.6);max-height:90vh;overflow-y:auto;animation:scrIn .2s ease both}
.sh-res-tag{text-align:center;font-size:11px;font-weight:900;letter-spacing:.18em;text-transform:uppercase;color:var(--accent)}
.sh-res-card{min-height:auto;cursor:default;display:flex;flex-direction:column;gap:6px;align-items:center;text-align:center;padding:16px}
.sh-res-card::after{display:none}
.sh-res-ovr{font-size:62px;font-weight:900;line-height:1;color:var(--rc,var(--txt))}
.sh-res-name{font-size:22px;font-weight:900}
.sh-res-card .c-stats{justify-content:center;flex-wrap:wrap}
.sh-res-card .c-style{text-align:center}
.sh-dup{text-align:center;font-size:13px;font-weight:800;color:#c7a6ff}
.sh-pos-title{font-size:18px;font-weight:900;text-align:center}
.sh-pos-btn{min-height:76px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:15px}
.sh-pos-btn small{font-size:10px;color:var(--muted);font-weight:800;letter-spacing:.08em}
`;

function ensureCss() {
  if (document.getElementById('sh-css')) return;
  const st = document.createElement('style');
  st.id = 'sh-css';
  st.textContent = CSS;
  document.head.appendChild(st);
}
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('ru-RU');
}
function priceText(price) {
  const p = price || {};
  const parts = [];
  if (Number(p.coins) > 0) parts.push(`${fmt(p.coins)} монет`);
  if (Number(p.crystals) > 0) parts.push(`${fmt(p.crystals)} кристаллов`);
  return parts.length ? parts.join(' + ') : 'бесплатно';
}
export function createShopScreen(app, root) {
  let overlay = null; // { type: 'position' } | { type: 'result', player, res, box, totalShards }
  let busy = false;
  let alive = true;
  let bound = false;
  const sfx = (name, opts) => { try { if (app.sfx && typeof app.sfx.play === 'function') app.sfx.play(name, opts || {}); } catch (e) { /* noop */ } };
  const toast = (t) => { try { if (typeof app.toast === 'function') app.toast(t); } catch (e) { /* noop */ } };
  const go = (name) => { try { if (typeof app.go === 'function') app.go(name); } catch (e) { /* noop */ } };
  async function persist() { try { if (typeof app.save === 'function') await app.save(); } catch (e) { /* keep memory state */ } }
  function profile() { return app.profile || null; }
  function gachaState() {
    const p = profile();
    if (!p) return defaultGachaState();
    const gs = p.gachaState && typeof p.gachaState === 'object' ? p.gachaState : null;
    if (!gs || !gs.counters) {
      const base = defaultGachaState();
      p.gachaState = gs ? { ...base, ...gs, counters: base.counters } : base;
    }
    if (!p.gachaState.counters) p.gachaState.counters = defaultGachaState().counters;
    return p.gachaState;
  }
  function boxById(id) {
    return BOXES.find((b) => b.id === id) || null;
  }
  function pityHtml(box) {
    const cur = Math.max(0, Number(gachaState().counters[box.id]) || 0);
    const tiers = Object.entries(box.pity || {})
      .map(([rarity, threshold]) => ({ rarity, threshold: Number(threshold) || 0 }))
      .filter((t) => t.threshold > 0)
      .sort((a, b) => a.threshold - b.threshold);
    if (!tiers.length) {
      return `<div class="hint">Без гаранта · открыто: ${cur}</div>`;
    }
    const rows = tiers.map(({ rarity, threshold }) => {
      const rest = cur % threshold;
      const left = threshold - rest;
      const pct = Math.round((rest / threshold) * 100);
      return `<div class="sh-pity-row">
        <div class="row between"><span class="hint">${RARITY_PLUS[rarity] || rarity} на ${threshold}-м</span><span class="hint">через ${left}</span></div>
        <div class="bar"><div class="bar-fill ${rarity}" style="width:${pct}%"></div></div>
      </div>`;
    }).join('');
    return `<div class="sh-pity-head hint">Гарант · счётчик ${cur}</div>${rows}`;
  }
  function freeLeft(box) {
    if (!box || !box.cooldownMs) return 0;
    const p = profile();
    const at = Number(p && p.gachaState && p.gachaState.freeAt) || 0;
    return Math.max(0, at + box.cooldownMs - Date.now());
  }
  function cdText(ms) {
    const m = Math.ceil(ms / 60000), h = Math.floor(m / 60);
    return h > 0 ? `${h} ч ${m % 60} мин` : `${m} мин`;
  }
  function boxCard(box) {
    const p = profile();
    const price = box.price || {};
    const coins = Number(p && p.coins) || 0;
    const crystals = Number(p && p.crystals) || 0;
    const lackCoins = Number(price.coins) > 0 ? Math.max(0, Number(price.coins) - coins) : 0;
    const lackCrystals = Number(price.crystals) > 0 ? Math.max(0, Number(price.crystals) - crystals) : 0;
    const cd = freeLeft(box);
    const afford = lackCoins === 0 && lackCrystals === 0 && cd <= 0;
    const btnClass = BOX_BTN[box.id] ? ` ${BOX_BTN[box.id]}` : '';
    return `<div class="panel sh-box ${esc(box.id)}">
      <div class="row between">
        <div class="sh-name">${esc(box.name)}</div>
        <span class="badge">${BOX_BADGE[box.id] || 'Бокс'}</span>
      </div>
      <p class="hint sh-desc">${esc(box.desc)}</p>
      <div class="sh-pity">${pityHtml(box)}</div>
      <button class="btn${btnClass} wide sh-open" data-act="open" data-box="${esc(box.id)}" ${afford && !busy ? '' : 'disabled'}>
        Открыть · ${priceText(price)}
      </button>
      ${cd > 0 ? `<div class="hint sh-need">Следующий бесплатный через ${cdText(cd)}</div>` : ''}
      ${lackCoins > 0 ? `<div class="hint sh-need">Не хватает ${fmt(lackCoins)} монет</div>` : ''}
      ${lackCrystals > 0 ? `<div class="hint sh-need">Не хватает ${fmt(lackCrystals)} кристаллов</div>` : ''}
    </div>`;
  }
  function positionHtml() {
    const box = boxById('position');
    const price = (box && box.price) || {};
    const btns = POSITIONS.map((r) => `<button class="btn ghost sh-pos-btn" data-act="pick-pos" data-pos="${r.id}">${r.sub}<small>${r.ru}</small></button>`).join('');
    return `<div class="sh-pos-back">
      <div class="sh-pos">
        <div class="sh-pos-title">Бокс позиции</div>
        <div class="hint center">Выбери роль — игрок выпадет именно на неё. Цена: ${priceText(price)}, спишется после выбора.</div>
        <div class="grid three">${btns}</div>
        <button class="btn ghost wide" data-act="close-pos">Отмена</button>
      </div>
    </div>`;
  }
  function resultHtml(ov) {
    const pl = ov.player;
    const rk = pl.rarity;
    const rc = RARITY_VAR[rk] || 'var(--accent)';
    const ovr = overallOf(pl.stats);
    return `<div class="sh-res-back">
      <div class="sh-res">
        <div class="sh-res-tag">${ov.res.duplicate ? 'Дубликат' : 'Новый игрок'} · ${esc(ov.box.name)}</div>
        <div class="card ${RARITY_CLASS[rk] || ''} sh-res-card" style="--rc:${rc}">
          <div class="c-meta" style="color:${rc}">${RARITY_RU[rk] || rk} · ${ROLE_RU[pl.role] || pl.role}</div>
          <div class="sh-res-ovr">${ovr}</div>
          <div class="sh-res-name">${esc(pl.name)}</div>
          <div class="c-style">${STYLE_RU[pl.style] || pl.style} · ${DISTRICT_RU[pl.district] || pl.district}</div>
          <div class="c-stats">СКО <b>${pl.stats.pac}</b> УДР <b>${pl.stats.sho}</b> ДРБ <b>${pl.stats.drb}</b> ОТБ <b>${pl.stats.def}</b></div>
        </div>
        ${ov.res.duplicate
          ? `<div class="sh-dup">Дубликат → +${ov.res.shards} осколков ранга (всего ${ov.totalShards})</div>`
          : '<div class="hint center">Карта добавлена в коллекцию. Прокачай её в «Составе».</div>'}
        <button class="btn primary wide" data-act="close-res">Продолжить</button>
      </div>
    </div>`;
  }
  function render() {
    const p = profile();
    if (!p) {
      root.innerHTML = '<div class="scr-wrap"><div class="empty">Профиль не загружен</div></div>';
      return;
    }
    const coins = Number(p.coins) || 0;
    const crystals = Number(p.crystals) || 0;
    const opened = Math.max(0, Number(gachaState().opened) || 0);
    const cards = BOXES.map((b) => boxCard(b)).join('');
    let ov = '';
    if (overlay && overlay.type === 'position') ov = positionHtml();
    else if (overlay && overlay.type === 'result') ov = resultHtml(overlay);
    root.innerHTML = `<div class="scr-wrap">
      <div class="scr-head">
        <button class="btn small ghost" data-act="back">← МЕНЮ</button>
        <h1 class="scr-title">Магазин</h1>
        <div class="row sh-money"><span class="pill coins">${fmt(coins)}</span><span class="pill crystals">${fmt(crystals)}</span></div>
      </div>
      <div class="row between">
        <p class="scr-sub" style="margin:0">Открывай боксы, собирай игроков и прокачивай состав.</p>
        <span class="badge">Открыто боксов: ${fmt(opened)}</span>
      </div>
      <div class="grid two">${cards}</div>
      <div class="hint">Гарант считается по счётчику каждого бокса: заполненная полоса — до следующей гарантированной редкости.</div>
      ${ov}
    </div>`;
  }
  function makeRec(playerId) {
    return { playerId, level: 1, xp: 0, shards: 0, count: 1 };
  }
  function startReveal(player, res, box) {
    const walkout = app.walkout && typeof app.walkout.play === 'function' ? app.walkout : null;
    let shown = false;
    const showResult = () => {
      if (shown) return;
      shown = true;
      if (!alive) return;
      const rec = (profile() && profile().owned || []).find((o) => o && o.playerId === player.id);
      overlay = { type: 'result', player, res, box, totalShards: rec ? Math.max(0, Number(rec.shards) || 0) : 0 };
      render();
    };
    if (walkout) {
      let ret = null;
      try {
        ret = walkout.play({ player, rarity: res.rarity, onDone: showResult });
      } catch (err) {
        showResult();
        return;
      }
      if (ret && typeof ret.then === 'function') ret.then(showResult, showResult);
    } else {
      sfx('boxOpen');
      sfx('reveal', { rarity: Math.max(0, RARITY_ORDER.indexOf(res.rarity)) });
      showResult();
    }
  }
  async function tryOpen(boxId, position) {
    if (busy) return;
    const p = profile();
    const box = boxById(boxId);
    if (!p || !box) return;
    const price = box.price || {};
    const coins = Number(p.coins) || 0;
    const crystals = Number(p.crystals) || 0;
    const cd = freeLeft(box);
    if (cd > 0) {
      toast(`Бесплатный кейс откроется через ${cdText(cd)}`);
      sfx('uiBack');
      return;
    }
    if (Number(price.coins) > 0 && coins < Number(price.coins)) {
      toast(`Не хватает ${fmt(Number(price.coins) - coins)} монет`);
      sfx('uiBack');
      return;
    }
    if (Number(price.crystals) > 0 && crystals < Number(price.crystals)) {
      toast(`Не хватает ${fmt(Number(price.crystals) - crystals)} кристаллов`);
      sfx('uiBack');
      return;
    }
    if (box.id === 'position' && !position) return;
    busy = true;
    // Pay first; refund if openBox throws.
    if (Number(price.coins) > 0) p.coins = coins - Number(price.coins);
    if (Number(price.crystals) > 0) p.crystals = crystals - Number(price.crystals);
    if (!Array.isArray(p.owned)) p.owned = [];
    const owned = new Set(p.owned.map((o) => o && o.playerId).filter(Boolean));
    let res;
    try {
      res = openBox(box.id, gachaState(), Math.random, { owned, position: position || undefined });
    } catch (err) {
      if (Number(price.coins) > 0) p.coins = (Number(p.coins) || 0) + Number(price.coins);
      if (Number(price.crystals) > 0) p.crystals = (Number(p.crystals) || 0) + Number(price.crystals);
      busy = false;
      toast('Не удалось открыть бокс');
      render();
      return;
    }
    const player = getPlayerById(res.playerId);
    if (!player) {
      if (Number(price.coins) > 0) p.coins = (Number(p.coins) || 0) + Number(price.coins);
      if (Number(price.crystals) > 0) p.crystals = (Number(p.crystals) || 0) + Number(price.crystals);
      busy = false;
      toast('Ошибка данных бокса');
      render();
      return;
    }
    let rec = p.owned.find((o) => o && o.playerId === res.playerId);
    if (rec) {
      rec.count = (Number(rec.count) || 1) + 1;
      rec.shards = (Number(rec.shards) || 0) + (Number(res.shards) || 0);
    } else {
      rec = makeRec(res.playerId);
      p.owned.push(rec);
    }
    p.gachaState = { ...res.boxState, freeAt: box.id === 'street' ? Date.now() : (Number(p.gachaState && p.gachaState.freeAt) || 0) };
    if (!p.stats || typeof p.stats !== 'object') p.stats = {};
    p.stats.boxesOpened = (Number(p.stats.boxesOpened) || 0) + 1;
    if (Array.isArray(p.quests)) {
      try { p.quests = updateQuests(p.quests, { type: 'boxes' }); } catch (e) { /* quests stay as-is */ }
    }
    overlay = null;
    await persist();
    if (!alive) { busy = false; return; }
    render();
    // busy stays true until the result overlay is closed so the box cannot be opened twice.
    startReveal(player, res, box);
  }
  function onClick(e) {
    const t = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) {
      const isBack = e.target && e.target.classList && (e.target.classList.contains('sh-pos-back') || e.target.classList.contains('sh-res-back'));
      if (isBack) {
        overlay = null;
        busy = false;
        render();
      }
      return;
    }
    const act = t.getAttribute('data-act');
    try { if (app.sfx && typeof app.sfx.resume === 'function') app.sfx.resume(); } catch (err) { /* noop */ }
    if (act === 'back') {
      if (busy) return;
      sfx('uiBack');
      go('home');
      return;
    }
    if (act === 'open') {
      const boxId = t.getAttribute('data-box');
      const box = boxById(boxId);
      if (!box || busy) return;
      sfx('uiClick');
      if (box.position) {
        overlay = { type: 'position' };
        render();
      } else {
        tryOpen(boxId);
      }
      return;
    }
    if (act === 'pick-pos') {
      const pos = t.getAttribute('data-pos');
      if (!POSITIONS.some((r) => r.id === pos)) return;
      sfx('uiClick');
      overlay = null;
      render();
      tryOpen('position', pos);
      return;
    }
    if (act === 'close-pos') {
      if (busy) return;
      sfx('uiBack');
      overlay = null;
      render();
      return;
    }
    if (act === 'close-res') {
      sfx('uiClick');
      overlay = null;
      busy = false;
      render();
    }
  }
  function mount() {
    ensureCss();
    alive = true;
    busy = false;
    overlay = null;
    root.classList.add('screen', 'active');
    if (!bound) {
      root.addEventListener('click', onClick);
      bound = true;
    }
    render();
  }
  function unmount() {
    alive = false;
    busy = false;
    overlay = null;
    if (bound) {
      root.removeEventListener('click', onClick);
      bound = false;
    }
    try {
      if (app.walkout && app.walkout.active && typeof app.walkout.skip === 'function') app.walkout.skip();
    } catch (e) { /* noop */ }
    root.classList.remove('active');
    root.innerHTML = '';
  }
  return { mount, unmount };
}