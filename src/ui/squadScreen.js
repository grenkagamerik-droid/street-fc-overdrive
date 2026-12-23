// STREET FC: OVERDRIVE — Squad screen: 3+2 lineup, chemistry links, card upgrades.
import { getPlayerById, overallOf } from '../meta/rosterData.js';
import { computeSquad } from '../meta/chemistry.js';
import { XP_PER_LEVEL, addXp, maxLevelFor, RANK_SHARDS_FOR_25 } from '../meta/progression.js';

const SLOTS = [
  { key: 'gk', role: 'GK', short: 'ВРТ', label: 'Вратарь' },
  { key: 'df', role: 'DF', short: 'ЗАЩ', label: 'Защитник' },
  { key: 'fw', role: 'FW', short: 'НАП', label: 'Нападающий' },
];
const BENCH_LABEL = ['Замена 1', 'Замена 2'];
const ROLE_RU = { GK: 'Вратарь', DF: 'Защитник', FW: 'Нападающий' };
const STYLE_RU = { tech: 'Технарь', power: 'Силовик', speed: 'Молния' };
const DISTRICT_RU = { port: 'Порт', center: 'Центр', industrial: 'Промзона', neon: 'Неон-Сити' };
const ULT_RU = { wall: 'Стена', finesse: 'Сухой лист', phantom: 'Фантом', cannon: 'Пушка' };
const STAT_DEFS = [['pac', 'СКО'], ['sho', 'УДР'], ['drb', 'ДРБ'], ['def', 'ОТБ']];
const RARITY_RU = { bronze: 'Бронза', silver: 'Серебро', gold: 'Золото', elite: 'Элита', icon: 'Икона' };
const RARITY_VAR = { bronze: 'var(--r-bronze)', silver: 'var(--r-silver)', gold: 'var(--r-gold)', elite: 'var(--r-elite)', icon: 'var(--r-icon)' };
const RARITY_CLASS = { bronze: 'rarity-0', silver: 'rarity-1', gold: 'rarity-2', elite: 'rarity-3', icon: 'rarity-4' };
const STYLE_ORDER = ['tech', 'power', 'speed'];
const DISTRICT_ORDER = ['port', 'center', 'industrial', 'neon'];

const CSS = `
.sq-money{gap:6px;flex-wrap:nowrap}
.sq-kicker{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-weight:900}
.sq-chem{display:flex;flex-direction:column;gap:10px}
.sq-chem-top{align-items:flex-end}
.sq-chem-val{font-size:38px;font-weight:900;line-height:1;color:var(--green)}
.sq-chem-val span{font-size:14px;color:var(--muted);font-weight:800}
.sq-team-ovr{font-size:34px;font-weight:900;line-height:1;text-align:right}
.sq-team-ovr small{font-size:14px;color:var(--green);margin-left:4px}
.sq-chem-bar .bar-fill{background:linear-gradient(90deg,#34d399,#6ee7ff)}
.sq-links .pill{font-size:11px}
.sq-link{color:var(--accent)}
.sq-link-d{color:var(--gold)}
.sq-perk{display:flex;flex-direction:column;gap:2px;padding:9px 11px;border-radius:12px;background:rgba(110,231,255,.08);border:1px solid rgba(110,231,255,.28)}
.sq-perk b{font-size:13px;color:var(--accent);letter-spacing:.03em}
.sq-form{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.sq-slot{width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;align-items:flex-start;min-height:132px;padding:10px 11px}
.sq-slot .c-ovr{font-size:32px}
.sq-slot .c-name{width:100%;font-size:12px}
.sq-slot .c-meta{display:block;font-size:9px;line-height:1.25;letter-spacing:.06em}
.sq-slot.sq-sel{box-shadow:0 0 0 2px var(--rc,var(--accent)),0 8px 24px rgba(0,0,0,.45)}
.sq-slot-role{font-size:9px;font-weight:900;letter-spacing:.08em;color:var(--muted)}
.sq-slot.slot-empty{justify-content:center;align-items:center;text-align:center;gap:4px}
.sq-slot.slot-empty .sq-slot-role{position:absolute;top:10px;left:12px}
.sq-slot.slot-empty b{color:var(--accent)}
.sq-detail{display:flex;flex-direction:column;gap:10px;border-color:var(--rc,var(--line))}
.sq-detail .bar-fill{background:linear-gradient(90deg,var(--rc,var(--accent)),#6ee7ff)}
.sq-d-name{font-size:22px;font-weight:900;line-height:1.1}
.sq-d-ovr{display:flex;flex-direction:column;align-items:center;line-height:1;flex:0 0 auto}
.sq-d-ovr b{font-size:40px;font-weight:900}
.sq-d-ovr span{font-size:9px;letter-spacing:.14em;color:var(--muted);font-weight:900}
.sq-lvl-row{align-items:baseline}
.sq-stats{display:flex;flex-direction:column;gap:6px}
.sq-stats .stat-row{grid-template-columns:36px 1fr 66px}
.sq-plus{font-style:normal;color:var(--green);font-weight:900}
.sq-ult{font-size:13px;font-weight:800}
.sq-passive{font-size:12px;color:var(--muted);line-height:1.4;padding:8px 10px;border-radius:10px;background:rgba(160,107,255,.08);border:1px solid rgba(160,107,255,.25)}
.sq-pick-back{position:fixed;inset:0;z-index:80;background:rgba(3,5,10,.78);backdrop-filter:blur(5px);display:flex;align-items:flex-end;justify-content:center;padding:14px 14px calc(14px + var(--safe-b,0px))}
.sq-pick{width:100%;max-width:520px;max-height:78vh;background:var(--panel2);border:1px solid var(--line);border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:10px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
.sq-pick-title{font-size:16px;font-weight:900}
.sq-pick-list{overflow-y:auto;gap:8px;padding-right:2px}
.sq-pick-item{width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer;border-left:3px solid var(--rc,var(--line))}
.sq-pick-item .li-name,.sq-pick-item .li-sub{display:block}
.sq-pick-ovr{font-size:20px;font-weight:900;min-width:34px;text-align:center;color:var(--rc,var(--txt))}
`;
function ensureCss() {
  if (document.getElementById('sq-css')) return;
  const st = document.createElement('style');
  st.id = 'sq-css';
  st.textContent = CSS;
  document.head.appendChild(st);
}
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('ru-RU');
}
function trainCost(level) {
  return 70 + 30 * (Math.max(1, level) - 1);
}
function trainXp(level) {
  return Math.max(1, Math.round(XP_PER_LEVEL(level) * 0.6));
}
export function createSquadScreen(app, root) {
  let selId = null;
  let pick = null; // slot key: 'gk' | 'df' | 'fw' | 'bench0' | 'bench1'
  let bound = false;
  const sfx = (name, opts) => { try { if (app.sfx && typeof app.sfx.play === 'function') app.sfx.play(name, opts || {}); } catch (e) { /* noop */ } };
  const toast = (t) => { try { if (typeof app.toast === 'function') app.toast(t); } catch (e) { /* noop */ } };
  const go = (name) => { try { if (typeof app.go === 'function') app.go(name); } catch (e) { /* noop */ } };
  async function persist() { try { if (typeof app.save === 'function') await app.save(); } catch (e) { /* keep memory state */ } }
  function profile() { return app.profile || null; }
  function normalize() {
    const p = profile();
    if (!p) return;
    if (!Array.isArray(p.owned)) p.owned = [];
    if (!p.squad || typeof p.squad !== 'object') p.squad = { gk: null, df: null, fw: null, bench: [] };
    const sq = p.squad;
    if (!Array.isArray(sq.bench)) sq.bench = [];
    const owned = new Set();
    for (const o of p.owned) if (o && o.playerId) owned.add(o.playerId);
    const used = new Set();
    for (const s of SLOTS) {
      const pl = sq[s.key] ? getPlayerById(sq[s.key]) : null;
      if (!pl || !owned.has(pl.id) || pl.role !== s.role || used.has(pl.id)) sq[s.key] = null;
      else used.add(pl.id);
    }
    const bench = [];
    for (const id of sq.bench) {
      if (bench.length >= 2) break;
      if (!id || used.has(id) || !owned.has(id) || !getPlayerById(id)) continue;
      used.add(id);
      bench.push(id);
    }
    sq.bench = bench;
  }
  function ownedRec(id) {
    const p = profile();
    const list = p && Array.isArray(p.owned) ? p.owned : [];
    for (const o of list) if (o && o.playerId === id) return o;
    return null;
  }
  function squad() {
    const p = profile();
    if (!p) return { gk: null, df: null, fw: null, bench: [] };
    if (!p.squad) p.squad = { gk: null, df: null, fw: null, bench: [] };
    if (!Array.isArray(p.squad.bench)) p.squad.bench = [];
    return p.squad;
  }
  function slotId(slot) {
    const sq = squad();
    if (slot === 'bench0') return sq.bench[0] || null;
    if (slot === 'bench1') return sq.bench[1] || null;
    return sq[slot] || null;
  }
  function slotMeta(slot) {
    if (slot === 'bench0' || slot === 'bench1') {
      const benchIdx = slot === 'bench0' ? 0 : 1;
      return { key: slot, benchIdx, role: null, short: 'ЗАП', label: BENCH_LABEL[benchIdx] };
    }
    const s = SLOTS.find((x) => x.key === slot) || SLOTS[0];
    return { ...s, benchIdx: -1 };
  }
  function analyse() {
    const sq = squad();
    const starterIds = SLOTS.map((s) => sq[s.key]).filter(Boolean);
    const benchIds = sq.bench.filter(Boolean).slice(0, 2);
    const mk = (id) => {
      const r = ownedRec(id);
      return { playerId: id, level: r ? Math.max(1, Number(r.level) || 1) : 1, shards: r ? Math.max(0, Number(r.shards) || 0) : 0 };
    };
    const full = computeSquad([...starterIds, ...benchIds].map(mk));
    const adj = new Map(full.adjusted.map((a) => [a.playerId, a]));
    const stAdj = starterIds.map((id) => adj.get(id)).filter(Boolean);
    const teamOvr = stAdj.length ? Math.round(stAdj.reduce((s, a) => s + a.ovr, 0) / stAdj.length) : 0;
    const baseOvr = stAdj.length ? Math.round(stAdj.reduce((s, a) => s + a.baseOvr, 0) / stAdj.length) : 0;
    return { full, adj, teamOvr, baseOvr, starterIds, benchIds };
  }
  function chemHtml(a) {
    const full = a.full;
    const links = [];
    for (const st of STYLE_ORDER) {
      const n = full.links.byStyle[st] || 0;
      if (n >= 2) links.push(`<span class="pill sq-link">${STYLE_RU[st]} ×${n} · +${n >= 3 ? 7 : 3}</span>`);
    }
    for (const d of DISTRICT_ORDER) {
      const n = full.links.byDistrict[d] || 0;
      if (n >= 2) links.push(`<span class="pill sq-link-d">${DISTRICT_RU[d]} ×${n} · +${n >= 3 ? 7 : 3}</span>`);
    }
    const perks = full.perks.length
      ? full.perks.map((p) => `<div class="sq-perk"><b>${esc(p.name)}</b><span class="hint">${esc(p.desc)}</span></div>`).join('')
      : '<div class="hint">Активный перк: нужны 3 игрока одного стиля (основа + запас).</div>';
    const diff = a.teamOvr > a.baseOvr ? `<small>+${a.teamOvr - a.baseOvr}</small>` : '';
    return `<div class="panel sq-chem">
      <div class="row between sq-chem-top">
        <div><div class="sq-kicker">Химия состава</div><div class="sq-chem-val">${full.chemistry}<span>/100</span></div></div>
        <div><div class="sq-kicker">OVR команды</div><div class="sq-team-ovr">${a.teamOvr}${diff}</div><div class="hint">база ${a.baseOvr}</div></div>
      </div>
      <div class="bar sq-chem-bar"><div class="bar-fill" style="width:${full.chemistry}%"></div></div>
      ${links.length ? `<div class="row sq-links">${links.join('')}</div>` : '<div class="hint">Связи: собери 2 игроков одного стиля или района (запас тоже считается).</div>'}
      ${perks}
    </div>`;
  }
  function slotCard(slot, a) {
    const meta = slotMeta(slot);
    const id = slotId(slot);
    const pl = id ? getPlayerById(id) : null;
    if (!pl) {
      return `<button class="card slot-empty sq-slot" data-act="slot" data-slot="${slot}">
        <span class="sq-slot-role">${meta.short}</span>
        <span>${meta.label}<br><b>Выбрать</b></span>
      </button>`;
    }
    const adj = a.adj.get(pl.id);
    const ovr = adj ? adj.ovr : overallOf(pl.stats);
    const bonus = adj ? adj.chemBonus : 0;
    const rec = ownedRec(pl.id);
    const lvl = rec ? Math.max(1, Number(rec.level) || 1) : 1;
    const rc = RARITY_VAR[pl.rarity] || 'var(--line)';
    return `<button class="card ${RARITY_CLASS[pl.rarity] || ''} sq-slot ${selId === pl.id ? 'sq-sel' : ''}" data-act="slot" data-slot="${slot}" style="--rc:${rc}">
      <span class="c-role">${meta.short}</span>
      <span class="sq-slot-role">Lv.${lvl}</span>
      <span class="c-ovr">${ovr}</span>
      <span class="c-name">${esc(pl.name)}</span>
      <span class="c-meta">${ROLE_RU[pl.role] || pl.role} · ${STYLE_RU[pl.style] || pl.style}</span>
      ${bonus > 0 ? `<span class="c-chem">+${bonus}</span>` : ''}
    </button>`;
  }
  function detailHtml(id, a) {
    const pl = getPlayerById(id);
    const rec = ownedRec(id);
    if (!pl || !rec) return '';
    const adj = a.adj.get(id) || null;
    const stats = adj ? adj.stats : pl.stats;
    const ovr = adj ? adj.ovr : overallOf(pl.stats);
    const chem = adj ? adj.chemBonus : 0;
    const inSquad = Boolean(adj);
    const lvl = Math.max(1, Number(rec.level) || 1);
    const shards = Math.max(0, Number(rec.shards) || 0);
    const cap = maxLevelFor(shards);
    const maxed = lvl >= cap;
    const xp = maxed ? 0 : Math.max(0, Number(rec.xp) || 0);
    const need = maxed ? 0 : XP_PER_LEVEL(lvl);
    const pct = maxed ? 100 : Math.min(100, Math.round((xp / Math.max(1, need)) * 100));
    const cost = trainCost(lvl);
    const gain = trainXp(lvl);
    const coins = Number(profile() && profile().coins) || 0;
    const canPay = coins >= cost;
    const rc = RARITY_VAR[pl.rarity] || 'var(--accent)';
    const statRows = STAT_DEFS.map(([k, label]) => {
      const val = Math.max(0, Number(stats[k]) || 0);
      const plus = chem > 0 && inSquad ? ` <em class="sq-plus">+${chem}</em>` : '';
      return `<div class="stat-row"><span>${label}</span><div class="bar"><div class="bar-fill" style="width:${Math.min(100, val)}%"></div></div><span class="sv">${val}${plus}</span></div>`;
    }).join('');
    const btnLabel = maxed ? `Максимальный уровень · Lv.${cap}` : `Прокачать · ${fmt(cost)} монет · +${gain} XP`;
    return `<div class="panel sq-detail" style="--rc:${rc}">
      <div class="row between">
        <div class="grow">
          <div class="sq-kicker" style="color:${rc}">${RARITY_RU[pl.rarity] || pl.rarity} · ${ROLE_RU[pl.role] || pl.role}${inSquad ? ' · В СОСТАВЕ' : ''}</div>
          <div class="sq-d-name">${esc(pl.name)}</div>
          <div class="hint">${STYLE_RU[pl.style] || pl.style} · ${DISTRICT_RU[pl.district] || pl.district}</div>
        </div>
        <div class="sq-d-ovr"><b>${ovr}</b><span>OVR</span></div>
      </div>
      <div class="row between sq-lvl-row">
        <span class="sq-kicker">Уровень ${lvl} / ${cap}</span>
        <span class="hint">${maxed ? 'XP не копится' : `${xp} / ${need} XP`}</span>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${pct}%"></div></div>
      <div class="sq-stats">${statRows}</div>
      ${pl.ult ? `<div class="sq-ult"><span class="sq-kicker">Ульта</span> ${ULT_RU[pl.ult] || pl.ult}</div>` : '<div class="hint">Ульты нет (карты Bronze).</div>'}
      ${pl.passive ? `<div class="sq-passive">${esc(pl.passive)}</div>` : ''}
      <div class="hint">Осколки ранга: ${shards}${shards >= RANK_SHARDS_FOR_25 ? ' · предел Lv.25 открыт' : ` · до Lv.25 ещё ${RANK_SHARDS_FOR_25 - shards}`}</div>
      <button class="btn primary wide" data-act="train" ${maxed || !canPay ? 'disabled' : ''}>${btnLabel}</button>
      ${!maxed && !canPay ? `<div class="hint center">Не хватает ${fmt(cost - coins)} монет</div>` : ''}
    </div>`;
  }
  function pickerHtml(slot, a) {
    const meta = slotMeta(slot);
    const p = profile();
    const sq = squad();
    const cur = slotId(slot);
    const candidates = [];
    for (const o of (p && p.owned) || []) {
      if (!o || !o.playerId) continue;
      const pl = getPlayerById(o.playerId);
      if (!pl) continue;
      if (meta.role && pl.role !== meta.role) continue;
      candidates.push({ pl, o });
    }
    candidates.sort((x, y) => overallOf(y.pl.stats) - overallOf(x.pl.stats) || x.pl.name.localeCompare(y.pl.name, 'ru'));
    const whereMap = {};
    for (const s of SLOTS) if (sq[s.key]) whereMap[sq[s.key]] = s.short;
    sq.bench.forEach((id) => { if (id) whereMap[id] = 'ЗАП'; });
    const items = candidates.map(({ pl, o }) => {
      const idx = a.adj.get(pl.id);
      const ovr = idx ? idx.ovr : overallOf(pl.stats);
      const badge = pl.id === cur ? '<span class="badge">ТУТ</span>' : (whereMap[pl.id] ? `<span class="badge">${whereMap[pl.id]}</span>` : '');
      return `<button class="list-item sq-pick-item ${pl.id === cur ? 'sel' : ''}" data-act="pick" data-id="${pl.id}" style="--rc:${RARITY_VAR[pl.rarity] || 'var(--line)'}">
        <span class="sq-pick-ovr">${ovr}</span>
        <span class="li-main"><span class="li-name">${esc(pl.name)}</span><span class="li-sub">${ROLE_RU[pl.role]} · ${STYLE_RU[pl.style]} · Lv.${Math.max(1, Number(o.level) || 1)}</span></span>
        ${badge}
      </button>`;
    }).join('');
    const title = meta.role ? `Выбери: ${meta.label.toLowerCase()}` : `${meta.label}: любой игрок`;
    return `<div class="sq-pick-back">
      <div class="sq-pick">
        <div class="row between"><div class="sq-pick-title">${title}</div><button class="btn small ghost" data-act="close-pick">✕</button></div>
        <div class="col sq-pick-list">${items || '<div class="empty">Нет подходящих игроков.<br>Открой боксы, чтобы пополнить коллекцию.</div>'}</div>
        ${items ? '' : '<button class="btn primary wide" data-act="to-shop">В магазин</button>'}
      </div>
    </div>`;
  }
  function render() {
    const p = profile();
    if (!p) {
      root.innerHTML = '<div class="scr-wrap"><div class="empty">Профиль не загружен</div></div>';
      return;
    }
    const a = analyse();
    const sq = squad();
    const coins = Number(p.coins) || 0;
    const crystals = Number(p.crystals) || 0;
    if (!selId || !ownedRec(selId) || !getPlayerById(selId)) {
      const firstOwned = (p.owned || []).find((o) => o && o.playerId && getPlayerById(o.playerId));
      selId = sq.fw || sq.df || sq.gk || sq.bench[0] || (firstOwned ? firstOwned.playerId : null);
    }
    const detail = selId ? detailHtml(selId, a) : '<div class="empty">В коллекции пока нет игроков. Открой бокс в магазине.</div>';
    root.innerHTML = `<div class="scr-wrap">
      <div class="scr-head">
        <button class="btn small ghost" data-act="back">← МЕНЮ</button>
        <h1 class="scr-title">Состав</h1>
        <div class="row sq-money"><span class="pill coins">${fmt(coins)}</span><span class="pill crystals">${fmt(crystals)}</span></div>
      </div>
      ${chemHtml(a)}
      <div class="col">
        <div class="row between"><span class="sq-kicker">Основа · 3</span><span class="hint">${a.starterIds.length}/3</span></div>
        <div class="sq-form">${SLOTS.map((s) => slotCard(s.key, a)).join('')}</div>
        <div class="row between"><span class="sq-kicker">Запас · 2</span><span class="hint">${a.benchIds.length}/2</span></div>
        <div class="grid two">${slotCard('bench0', a)}${slotCard('bench1', a)}</div>
      </div>
      ${detail}
      ${pick ? pickerHtml(pick.slot, a) : ''}
    </div>`;
  }
  function assign(slot, id) {
    const pl = getPlayerById(id);
    if (!pl) return;
    const sq = squad();
    const meta = slotMeta(slot);
    if (meta.role && pl.role !== meta.role) return;
    if (slotId(slot) === id) return;
    let fromStarter = null;
    for (const s of SLOTS) if (sq[s.key] === id) fromStarter = s.key;
    const fromBench = sq.bench.indexOf(id);
    const displaced = slotId(slot);
    if (meta.benchIdx >= 0) {
      if (fromStarter) {
        const dpl = displaced ? getPlayerById(displaced) : null;
        sq[fromStarter] = dpl && dpl.role === fromStarter.toUpperCase() ? displaced : null;
      } else if (fromBench >= 0) {
        sq.bench[fromBench] = displaced;
      }
      while (sq.bench.length <= meta.benchIdx) sq.bench.push(null);
      sq.bench[meta.benchIdx] = id;
    } else {
      if (fromBench >= 0) sq.bench[fromBench] = displaced;
      sq[slot] = id;
    }
    normalize();
  }
  function train() {
    const p = profile();
    const rec = selId ? ownedRec(selId) : null;
    const pl = selId ? getPlayerById(selId) : null;
    if (!p || !rec || !pl) return;
    const lvl = Math.max(1, Number(rec.level) || 1);
    const cap = maxLevelFor(Number(rec.shards) || 0);
    if (lvl >= cap) {
      toast(`Lv.${cap} — максимум`);
      sfx('uiBack');
      return;
    }
    const cost = trainCost(lvl);
    const coins = Number(p.coins) || 0;
    if (coins < cost) {
      toast(`Не хватает ${fmt(cost - coins)} монет`);
      sfx('uiBack');
      return;
    }
    const gain = trainXp(lvl);
    const next = addXp({ level: lvl, xp: Number(rec.xp) || 0, shards: Number(rec.shards) || 0 }, gain);
    p.coins = coins - cost;
    rec.level = next.level;
    rec.xp = next.xp;
    if (next.level > lvl) {
      sfx('levelUp');
      toast(`${pl.name}: Lv.${next.level}!`);
    } else {
      sfx('coin');
    }
    persist();
    render();
  }
  function onClick(e) {
    const t = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t) {
      if (e.target && e.target.classList && e.target.classList.contains('sq-pick-back')) {
        pick = null;
        render();
      }
      return;
    }
    const act = t.getAttribute('data-act');
    try { if (app.sfx && typeof app.sfx.resume === 'function') app.sfx.resume(); } catch (err) { /* noop */ }
    if (act === 'back') { sfx('uiBack'); go('home'); return; }
    if (act === 'slot') { sfx('uiClick'); pick = { slot: t.getAttribute('data-slot') || 'bench0' }; render(); return; }
    if (act === 'close-pick') { sfx('uiBack'); pick = null; render(); return; }
    if (act === 'to-shop') { pick = null; sfx('uiClick'); go('shop'); return; }
    if (act === 'pick') {
      const id = t.getAttribute('data-id');
      const slot = pick ? pick.slot : null;
      if (slot && id) {
        assign(slot, id);
        if (ownedRec(id)) selId = id;
      }
      pick = null;
      sfx('uiClick');
      persist();
      render();
      return;
    }
    if (act === 'select') {
      const id = t.getAttribute('data-id');
      if (id) { selId = id; sfx('uiClick'); render(); }
      return;
    }
    if (act === 'train') { train(); }
  }
  function mount(params) {
    ensureCss();
    normalize();
    if (params && typeof params === 'object' && params.playerId && ownedRec(params.playerId)) selId = params.playerId;
    pick = null;
    root.classList.add('screen', 'active');
    if (!bound) {
      root.addEventListener('click', onClick);
      bound = true;
    }
    render();
  }
  function unmount() {
    if (bound) {
      root.removeEventListener('click', onClick);
      bound = false;
    }
    root.classList.remove('active');
    root.innerHTML = '';
    pick = null;
  }
  return { mount, unmount };
}