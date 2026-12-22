'use strict';
/* Garden Planner app. Data lives on the phone (localStorage), same format as version 1. */
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const N = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const has = v => v !== '' && v != null && Number.isFinite(+v);
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o ?? null));
const r1 = n => Math.round(n * 10) / 10;
const APP = !!window.GP;
const TODAY = new Date(), THIS_Y = TODAY.getFullYear();
const LKEY = 'garden-planner-v1', TKEY = 'gp-theme';
const BAGS = [[1, 7], [2, 8], [3, 10], [5, 12], [7, 14], [10, 16], [15, 18], [20, 21], [25, 22], [30, 24], [50, 30], [100, 38]];
const MOV = [[2, 4], [2, 6], [2, 8], [3, 3], [3, 6], [4, 4], [4, 8]];

/* ---------------- state & storage ---------------- */
const S = { settings: null, yard: null, beds: [], plantings: [], seeds: [], layouts: [], done: {} };
const UI = { tab: 'today', prevTab: 'today', year: TODAY.getMonth() >= 7 ? THIS_Y + 1 : THIS_Y, view: 'back', zoom: 1, sun: false, sel: null,
  ov: null, bs: null, tool: null, sq: null, confirm: null, q: '', cat: 'All', pick: null, more: false,
  edit: false, phase: 0, layers: false, sheetBig: false, search: '', seedMode: 'mine', seedCat: 'All', seedQ: '', expanded: {}, calMode: 'bed', toast: null };
function importAll(o) {
  S.settings = o.settings || null; S.yard = o.yard || null;
  for (const k of ['beds', 'plantings', 'seeds', 'layouts']) S[k] = Array.isArray(o[k]) ? o[k].filter(x => x && typeof x === 'object' && x.id) : [];
  S.done = o.done && typeof o.done === 'object' && !Array.isArray(o.done) ? o.done : {};
}
let schedT = null;
function save() { try { localStorage.setItem(LKEY, JSON.stringify(S)); } catch (e) {} clearTimeout(schedT); schedT = setTimeout(() => { try { pushSchedule(); } catch (e) {} }, 400); }
/* undo: a snapshot of the garden taken before a change */
const UNDO = [];
function pushUndo() { UNDO.push(JSON.stringify({ yard: S.yard, beds: S.beds, plantings: S.plantings, layouts: S.layouts, seeds: S.seeds })); if (UNDO.length > 30) UNDO.shift(); }
function popUndo() { const t = UNDO.pop(); if (!t) return false; const o = JSON.parse(t); S.yard = o.yard; S.beds = o.beds; S.plantings = o.plantings; S.layouts = o.layouts; S.seeds = o.seeds; return true; }
let toastT = null;
function toast(msg, undo) { UI.toast = { msg, undo: !!undo }; renderToast(); clearTimeout(toastT); toastT = setTimeout(() => { UI.toast = null; renderToast(); }, 6000); }
function renderToast() { let el = document.getElementById('toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.innerHTML = UI.toast ? `<div class="toast" role="status"><span>${esc(UI.toast.msg)}</span>${UI.toast.undo ? '<button data-act="undo">Undo</button>' : ''}</div>` : ''; }
function load() { try { const o = JSON.parse(localStorage.getItem(LKEY) || 'null'); if (o) { importAll(o); return true; } } catch (e) {} return false; }
const sett = () => ({ lastFrost: '04-10', firstFrost: '11-05', ...(S.settings || {}) });
const NOTIFY0 = { daily: true, skip: true, frost: true, weekly: false, time: '07:00' };
const notifyS = () => ({ ...NOTIFY0, ...((S.settings || {}).notify || {}) });
const LOC0 = { name: 'Lynbrook, NY', lat: 40.6548, lon: -73.6718 };
const loc = () => { const l = (S.settings || {}).loc; return l === null ? null : (l && Number.isFinite(+l.lat) ? l : LOC0); };
const yard = () => { const y = S.yard || { w: 50, d: 100, north: 0, street: '', features: [] }; return { ...y, features: Array.isArray(y.features) ? y.features : [] }; };
function commit() { save(); render(); }
const bedOf = id => S.beds.find(b => b.id === id);
const plOf = id => S.plantings.find(p => p.id === id);
function upsert(coll, o) { const a = S[coll]; const i = a.findIndex(x => x.id === o.id); if (i < 0) a.push(o); else a[i] = o; }
function removeFrom(coll, id) { S[coll] = S[coll].filter(x => x.id !== id); }
function putYard(Y) { S.yard = Y; }

/* ---------------- theme ---------------- */
const mq = matchMedia('(prefers-color-scheme: dark)');
const themePref = () => { try { return localStorage.getItem(TKEY) || 'system'; } catch (e) { return 'system'; } };
function applyTheme() {
  const t = themePref(), dark = t === 'dark' || (t === 'system' && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (APP) try { GP.setBarColor(dark ? '#121510' : '#F3F1EA', !dark); } catch (e) {}
}
try { mq.addEventListener('change', () => { applyTheme(); drawMap(); }); } catch (e) {}

/* ---------------- plants ---------------- */
const deacc = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ALIAS = CROPS.flatMap(c => [c.n.toLowerCase(), c.k, ...(c.a ? c.a.split(',') : [])].map(a => [deacc(a.trim()), c.k])).filter(x => x[0]).sort((a, b) => b[0].length - a[0].length);
function matchCrop(t) {
  t = deacc(t).toLowerCase().trim(); if (!t) return null; if (CROP[t]) return t;
  for (const [a, k] of ALIAS) if (t === a) return k;
  for (const [a, k] of ALIAS) if (a.length > 3 && t.includes(a)) return k;
  return null;
}
const DEF = { k: '', n: 'Plant', cat: 'Other', f: 'oth', ic: 'leafy', c1: '#4E8A3A', c2: '#8DBB3F', i: null, t: null, s: 0, sf: null, d: 60, sp: 12, per: false, v: [] };
function customCrop(seed) {
  const base = CROP[seed.like] || DEF;
  return { ...base, k: 'my:' + seed.id, n: seed.cropName || seed.variety || 'My plant', cat: seed.cat || base.cat || 'Other', custom: true, v: [],
    d: has(seed.dtm) ? +seed.dtm : base.d, sp: has(seed.sp) ? +seed.sp : base.sp, per: seed.per != null ? !!seed.per : base.per };
}
function cropByKey(k) { if (!k) return null; if (k.startsWith('my:')) { const s = S.seeds.find(x => x.id === k.slice(3)); return s ? customCrop(s) : null; } return CROP[k] || null; }
function cropOf(p) {
  const seed = p.seedId && S.seeds.find(s => s.id === p.seedId);
  let c = cropByKey(p.crop);
  if (!c && seed) c = seed.custom ? customCrop(seed) : (CROP[seed.crop] || CROP[matchCrop(seed.crop)] || CROP[matchCrop(seed.cropName)] || null);
  if (!c) c = CROP[matchCrop(p.cropName)] || { ...DEF, n: p.cropName || (seed && (seed.cropName || seed.crop)) || 'Plant' };
  if (seed && !seed.custom && (has(seed.dtm) || has(seed.indoor) || has(seed.out) || has(seed.sp))) {
    c = { ...c };
    if (has(seed.dtm)) c.d = +seed.dtm;
    if (has(seed.indoor)) { c.i = -Math.abs(+seed.indoor); if (c.t == null) { c.t = 2; c.s = null; c.sf = null; } }
    if (has(seed.out)) { const o = +seed.out; c.sf = null; if (c.i != null) { c.t = o; c.s = null; } else { c.s = o; c.t = null; } }
    if (has(seed.sp) && +seed.sp > 0) c.sp = +seed.sp;
  }
  return c;
}
function info(p) {
  const c = cropOf(p), seed = p.seedId && S.seeds.find(s => s.id === p.seedId);
  let v = p.variety || '';
  if (!v && seed && !seed.custom && seed.variety && seed.variety.toLowerCase() !== c.n.toLowerCase() && seed.variety.toLowerCase() !== String(seed.crop).toLowerCase()) v = seed.variety;
  return { c, v, label: v ? `${c.n} ‘${v}’` : c.n, short: v || c.n, color: c.c2 };
}
function myVarieties(k) { return [...new Set(S.seeds.filter(s => !s.custom && (s.crop === k || matchCrop(s.crop) === k) && s.variety && s.variety.toLowerCase() !== (CROP[k] ? CROP[k].n.toLowerCase() : '')).sort(byHeat).map(s => s.variety))]; }
function uniqV(a) { const seen = new Set(); return a.filter(v => { const l = v.toLowerCase(); if (seen.has(l)) return false; seen.add(l); return true; }); }
function rememberVariety(k, v) {
  if (!v || !CROP[k]) return; if (CROP[k].v.some(x => x.toLowerCase() === v.toLowerCase())) return;
  if (myVarieties(k).some(x => x.toLowerCase() === v.toLowerCase())) return;
  S.seeds.push({ id: rid(), crop: k, cropName: CROP[k].n, variety: v, notes: '' });
}
function perSq(c) { const sp = N(c.sp, 12); if (sp <= 12) return { n: Math.min(16, Math.max(1, Math.floor(12 / sp) ** 2)), per: 1 }; if (sp <= 24) return { n: 1, per: 1 }; return { n: 1, per: Math.ceil(sp / 12) ** 2 }; }
const perText = c => { const q = perSq(c); return q.per > 1 ? `1 plant per ${q.per} squares` : `${q.n} per square`; };

/* plant icons: simple top-down drawings in each crop's colours */
function icon(c, s) {
  const a = c.c1, b = c.c2; let g = '';
  switch (c.ic) {
    case 'fruit': g = `<g fill="${a}"><ellipse cx="18" cy="9" rx="5" ry="8"/><ellipse cx="27" cy="16" rx="8" ry="5"/><ellipse cx="23" cy="27" rx="5" ry="8" transform="rotate(-35 23 27)"/><ellipse cx="12" cy="27" rx="5" ry="8" transform="rotate(35 12 27)"/><ellipse cx="9" cy="16" rx="8" ry="5"/></g><circle cx="14" cy="16" r="5" fill="${b}"/><circle cx="22" cy="19" r="5.5" fill="${b}"/><circle cx="16" cy="24" r="4" fill="${b}" opacity=".85"/>`; break;
    case 'leafy': g = `<circle cx="18" cy="18" r="15" fill="${a}"/><circle cx="18" cy="18" r="11" fill="${b}" stroke="${a}" stroke-width="1.5" stroke-dasharray="3 2" opacity=".85"/><circle cx="18" cy="18" r="5.5" fill="${b}"/>`; break;
    case 'herb': g = `<g fill="${a}"><ellipse cx="18" cy="9" rx="6" ry="8"/><ellipse cx="18" cy="27" rx="6" ry="8"/><ellipse cx="9" cy="18" rx="8" ry="6"/><ellipse cx="27" cy="18" rx="8" ry="6"/></g><g fill="${b}"><ellipse cx="12" cy="12" rx="4" ry="6" transform="rotate(-45 12 12)"/><ellipse cx="24" cy="24" rx="4" ry="6" transform="rotate(-45 24 24)"/></g><circle cx="18" cy="18" r="3" fill="${a}"/>`; break;
    case 'stem': g = `<g fill="${a}"><ellipse cx="18" cy="9" rx="7" ry="9"/><ellipse cx="9" cy="24" rx="7" ry="9" transform="rotate(50 9 24)"/><ellipse cx="27" cy="24" rx="7" ry="9" transform="rotate(-50 27 24)"/></g><g stroke="${b}" stroke-width="2.6" stroke-linecap="round"><path d="M18 18V4"/><path d="M18 18L6 28"/><path d="M18 18l12 10"/></g>`; break;
    case 'spike': g = `<g stroke="${a}" stroke-width="2.6" stroke-linecap="round">${[0, 40, 80, 120, 160, 200, 240, 280, 320].map(d => `<path d="M18 18L${(18 + 15 * Math.cos(d * Math.PI / 180)).toFixed(1)} ${(18 + 15 * Math.sin(d * Math.PI / 180)).toFixed(1)}"/>`).join('')}</g><circle cx="18" cy="18" r="5" fill="${b}"/>`; break;
    case 'vine': g = `<g fill="${a}"><circle cx="12" cy="13" r="8"/><circle cx="24" cy="12" r="7"/><circle cx="20" cy="24" r="8"/></g><ellipse cx="13" cy="26" rx="6" ry="4.5" fill="${b}" transform="rotate(-25 13 26)"/>`; break;
    case 'root': g = `<g fill="${a}">${[-60, -30, 0, 30, 60].map(d => `<ellipse cx="18" cy="9" rx="2.6" ry="8" transform="rotate(${d} 18 18)"/>`).join('')}</g><circle cx="18" cy="22" r="8" fill="${b}"/><circle cx="16" cy="20" r="2.5" fill="#fff" opacity=".25"/>`; break;
    case 'pod': g = `<g fill="${a}"><ellipse cx="11" cy="11" rx="7" ry="5" transform="rotate(30 11 11)"/><ellipse cx="25" cy="11" rx="7" ry="5" transform="rotate(-30 25 11)"/><ellipse cx="18" cy="26" rx="5" ry="8"/></g><g stroke="${b}" stroke-width="3.2" stroke-linecap="round" fill="none"><path d="M9 20c2 6 6 9 10 10"/><path d="M27 18c-1 6-3 9-6 11"/></g>`; break;
    case 'corn': g = `<g stroke="${a}" stroke-width="3" stroke-linecap="round"><path d="M5 30L31 6"/><path d="M5 6l26 24"/><path d="M18 2v32"/></g><ellipse cx="18" cy="18" rx="4.5" ry="8" fill="${b}"/>`; break;
    case 'flower': g = `<g fill="${a}"><ellipse cx="7" cy="27" rx="5" ry="3" transform="rotate(-30 7 27)"/><ellipse cx="29" cy="27" rx="5" ry="3" transform="rotate(30 29 27)"/></g><g fill="${b}">${[0, 45, 90, 135, 180, 225, 270, 315].map(d => `<ellipse cx="18" cy="8" rx="4" ry="7" transform="rotate(${d} 18 17)"/>`).join('')}</g><circle cx="18" cy="17" r="4.5" fill="#6B4729"/>`; break;
    case 'berry': g = `<g fill="${a}"><ellipse cx="11" cy="12" rx="8" ry="6" transform="rotate(-20 11 12)"/><ellipse cx="25" cy="12" rx="8" ry="6" transform="rotate(20 25 12)"/><ellipse cx="18" cy="25" rx="8" ry="7"/></g><g fill="${b}"><circle cx="14" cy="20" r="3.5"/><circle cx="21" cy="21" r="3.5"/><circle cx="18" cy="15" r="3"/><circle cx="23" cy="15" r="2.5"/></g>`; break;
    case 'tree': g = `<circle cx="18" cy="18" r="15" fill="${a}"/><circle cx="13" cy="13" r="6" fill="#fff" opacity=".16"/><g fill="${b}"><circle cx="12" cy="20" r="2.8"/><circle cx="23" cy="14" r="2.8"/><circle cx="21" cy="25" r="2.8"/><circle cx="27" cy="21" r="2.4"/></g>`; break;
    default: g = `<circle cx="18" cy="18" r="14" fill="${a}"/><circle cx="18" cy="18" r="6" fill="${b}"/>`;
  }
  return `<svg width="${s}" height="${s}" viewBox="0 0 36 36" aria-hidden="true">${g}</svg>`;
}
const tint = (c, pct = 22) => `color-mix(in srgb,${c} ${pct}%,var(--panel))`;

/* ---------------- dates ---------------- */
const md = (y, s) => { const [m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addD = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmt = d => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const PERHV = { strawberry: ['06-01', '07-05'], raspberry: ['07-01', '10-01'], blackberry: ['07-15', '08-31'], blueberry: ['07-01', '08-15'], grape: ['09-01', '10-15'],
  fig: ['08-15', '10-15'], apple: ['09-01', '10-31'], pear: ['08-15', '10-15'], peach: ['07-15', '08-31'], cherry: ['06-15', '07-15'], plum: ['08-01', '09-15'],
  rhubarb: ['04-20', '06-15'], asparagus: ['04-15', '06-01'], mint: ['05-15', '10-15'], chives: ['04-15', '10-15'], oregano: ['06-01', '10-15'], thyme: ['05-15', '10-31'],
  sage: ['05-15', '10-31'], sorrel: ['04-01', '06-15'], horseradish: ['10-01', '11-15'], sunchoke: ['10-15', '11-30'], lavender: ['06-15', '07-31'], lemonbalm: ['05-15', '10-01'],
  tarragon: ['05-15', '09-01'], catnip: ['06-01', '09-30'] };
const UNTIL_FROST = new Set('tomato pepper hotpepper eggplant tomatillo groundcherry okra chard kale collards basil parsley celery malabar amaranth cucamelon shiso stevia lemongrass rosemary marigold nasturtium calendula zinnia cosmos fennel bokchoy'.split(' '));
const HW = { cucumber: 8, zucchini: 10, summersquash: 10, polebean: 8, runnerbean: 8, limabean: 4, bushbean: 3, cowpea: 6, lettuce: 5, spinach: 4, arugula: 4, mustardgreens: 4, radish: 2,
  pea: 4, broccoli: 4, cabbage: 3, cauliflower: 2, carrot: 4, beet: 4, onion: 2, garlic: 2, potato: 3, drybean: 3, corn: 2, popcorn: 3, wsquash: 3, pumpkin: 3, melon: 4, watermelon: 4,
  sunflower: 4, chamomile: 8, borage: 8, dill: 6, cilantro: 4, savory: 8, chervil: 4, sweetpea: 6 };
/* the dates a planting goes through; for a perennial, the picking window in year Y */
function plan(p, Y) {
  const { c } = info(p), sh = N(p.shift);
  if (p.perennial || c.per) { const hv = PERHV[c.k]; const y = Y || THIS_Y; return hv ? { per: true, hs: md(y, hv[0]), he: md(y, hv[1]) } : { per: true }; }
  const y = +p.year, L = md(y, sett().lastFrost), F = md(y, sett().firstFrost);
  const start = c.i != null ? addD(L, c.i * 7 + sh) : null, out = c.t != null ? addD(L, c.t * 7 + sh) : null;
  const sow = c.s != null ? addD(L, c.s * 7 + sh) : (c.sf != null ? addD(F, c.sf * 7 + sh) : null);
  let base = out || sow; if (!base) return {};
  let st2 = start, out2 = out, sow2 = sow;
  if (N(p.phase) > 0) { const ps = phaseStart(p.bedId, y, N(p.phase)); if (ps && base < ps) { const dd = Math.round((ps - base) / 864e5); st2 = start && addD(start, dd); out2 = out && addD(out, dd); sow2 = sow && addD(sow, dd); base = out2 || sow2; } }
  const hs = addD(base, N(c.d, 60)); let he;
  if (UNTIL_FROST.has(c.k) || c.cat === 'Flowers') { const Fh = md(hs.getFullYear(), sett().firstFrost); he = Fh > addD(hs, 14) ? Fh : addD(hs, 14); }
  else he = addD(hs, 7 * (HW[c.k] || (c.cat === 'Herbs' ? 10 : c.cat === 'Leafy greens' ? 5 : 4)));
  return { start: st2, out: out2, sow: sow2, hs, he };
}
/* crops one after another in a bed: phase 0 first, each later one starts when the one before ends */
function phaseStart(bedId, y, ph) {
  if (ph <= 0) return null;
  const prev = S.plantings.filter(q => q.bedId === bedId && +q.year === +y && N(q.phase) === ph - 1 && !q.perennial);
  if (!prev.length) return phaseStart(bedId, y, ph - 1);
  let end = null; for (const q of prev) { const P = plan(q); if (P.he && (!end || P.he > end)) end = P.he; }
  return end ? addD(end, 3) : null;
}
function phasesOf(bedId, y) { const set = new Set([0]); S.plantings.forEach(p => { if (p.bedId === bedId && +p.year === +y && !p.perennial) set.add(N(p.phase)); }); return [...set].sort((a, b) => a - b); }
function phaseWin(bedId, y, ph) { let a = null, b = null, ind = null;
  for (const p of S.plantings) { if (p.bedId !== bedId || +p.year !== +y || p.perennial || N(p.phase) !== ph) continue; const P = plan(p), go = P.out || P.sow;
    if (go && (!a || go < a)) a = go; if (P.he && (!b || P.he > b)) b = P.he; if (P.start && (!ind || P.start < ind)) ind = P.start; }
  return { a, b, ind }; }
function mapPhase(b) { if (+UI.year !== THIS_Y) return 0; const t = new Date(); let cur = 0;
  for (const ph of phasesOf(b.id, UI.year)) { const w = phaseWin(b.id, UI.year, ph); if (w.a && w.a <= t) cur = ph; } return cur; }
function keyDates(p) {
  const P = plan(p, UI.year), out = [];
  if (P.per) { if (P.hs) out.push([P.hs, 'Picking usually starts'], [P.he, 'Picking winds down']); return out; }
  if (P.start) out.push([P.start, 'Start seeds indoors']);
  if (P.start && P.out) out.push([addD(P.out, -14), 'Start hardening off outside']);
  if (P.out) out.push([P.out, 'Plant out']);
  if (P.sow) out.push([P.sow, cropOf(p).sf != null ? 'Plant (fall)' : 'Sow outside']);
  if (P.hs) out.push([P.hs, 'First harvest, roughly']);
  return out;
}
function segs(p, Y) {
  const P = plan(p, Y), y0 = new Date(Y, 0, 1), y1 = new Date(Y + 1, 0, 1), days = (y1 - y0) / 864e5;
  const list = [];
  if (P.per) { if (P.hs) list.push(['p', P.hs, P.he]); }
  else {
    const go = P.out || P.sow;
    if (P.start && go) list.push(['i', P.start, go]);
    if (go && P.hs) list.push(['g', go, P.hs]);
    if (P.hs && P.he) list.push(['p', P.hs, P.he]);
  }
  return list.map(([k, a, b]) => [k, Math.max(0, (a - y0) / 864e5), Math.min(days, (b - y0) / 864e5)]).filter(s => s[2] > s[1]).map(s => [s[0], s[1] / days, s[2] / days]);
}
const SEGC = { i: 'var(--lilac)', g: 'var(--leaf)', p: 'var(--gold)' };

/* plantings in a bed for a year (perennials carry forward) */
const inYear = (bedId, y) => S.plantings.filter(p => p.bedId === bedId && (+p.year === +y || (p.perennial && +p.year <= +y)));
const isRound = b => b.type === 'pot' || b.type === 'bag';
const isBed = b => !isRound(b);
const ftin = ft => { const n = Math.round(ft * 12), f = Math.floor(n / 12), i = n % 12; return (f ? f + ' ft' : '') + (f && i ? ' ' : '') + (i || !f ? i + ' in' : ''); };
const sizeText = b => b.type === 'bag' ? `${N(b.gal, 5)} gal grow bag` : b.type === 'pot' ? `${Math.round(N(b.w) * 12)} in pot` : `${ftin(N(b.w))} × ${ftin(N(b.h))}`;
const TYPE = { raised: 'Raised bed', ground: 'In-ground bed', movable: 'Movable bed', pot: 'Pot', bag: 'Grow bag' };
const FKIND = { area: 'Yard section', zone: 'Sun / shade area', paving: 'Path / paving', house: 'House', building: 'Building / shed', carport: 'Carport', hedge: 'Bushes / hedge',
  fence: 'Fence / netting', tree: 'Tree', pond: 'Pond', firepit: 'Fire pit', door: 'Door', landmark: 'Landmark', trellis: 'Trellis' };
function zoneAt(x, y) { let z = null; for (const f of yard().features) if (f.kind === 'zone' && x >= N(f.x) && x <= N(f.x) + N(f.w) && y >= N(f.y) && y <= N(f.y) + N(f.h)) z = f; return z; }

/* ---------------- bed grids ---------------- */
function gridOf(b) { const horiz = N(b.w) >= N(b.h), long = horiz ? N(b.w) : N(b.h), short = horiz ? N(b.h) : N(b.w); return { horiz, L: Math.max(1, Math.round(long)), full: Math.max(1, Math.round(short)), long, short }; }
const layoutOf = (bedId, y, ph = 0) => S.layouts.find(l => l.bedId === bedId && +l.year === +y && N(l.phase) === N(ph));
function acrossOf(b, lay) { const g = gridOf(b); return lay && lay.across ? Math.min(lay.across, g.full) : g.full; }
function cellsOf(b, lay, a) { const g = gridOf(b); if (!lay) return {}; if (a >= g.full) return lay.cells || {}; return (lay.alt && lay.alt[a]) || {}; }
const keyOf = (g, a, pos, row) => a >= g.full ? (g.horiz ? `${pos}-${row}` : `${row}-${pos}`) : `${pos}~${row}`;
function ensureLayout(b) {
  const ph = N(UI.phase); let L = layoutOf(b.id, UI.year, ph);
  if (!L) { L = { id: b.id + '_' + UI.year + (ph ? '_p' + ph : ''), bedId: b.id, year: +UI.year, cells: {} }; if (ph) L.phase = ph; S.layouts.push(L); }
  return L;
}

/* ---------------- map ---------------- */
let svg = null, K = 6, drag = null, lastW = 0;
function vb() {
  const Y = yard(), W = N(Y.w, 50), D = N(Y.d, 100), h = Y.features.find(f => f.kind === 'house');
  if (UI.view === 'back' && h) { const y0 = N(h.y) + N(h.h) * 0.55; return [-3, y0, W + 6, D + 3 - y0]; }
  if (UI.view === 'front' && h) return [-3, -12, W + 6, N(h.y) + 18];
  return [-3, -12, W + 6, D + 15];
}
const selIs = (t, id) => UI.sel && UI.sel.t === t && UI.sel.id === id;
function txt(x, y, s, size, extra = '') { return `<text class="l" x="${r1(x * 10) / 10}" y="${r1(y * 10) / 10}" font-size="${size}" stroke-width="${size * .3}"${extra}>${esc(s)}</text>`; }
function fit(s, room, base) { return Math.min(base, room * 1.8 / Math.max(3, String(s).length)); }
function featSVG(f, LF, SF) {
  const x = N(f.x), y = N(f.y), w = N(f.w, 1), h = N(f.h, 1), cx = x + w / 2, cy = y + h / 2, lab = f.label || '';
  const g = c => `<g class="it" data-t="feat" data-id="${esc(f.id)}"${f.locked ? ' style="pointer-events:none"' : ''}>${c}</g>`;
  const vert = h > w * 2.2, rot = vert ? ` transform="rotate(-90 ${cx} ${cy})"` : '';
  switch (f.kind) {
    case 'zone': if (!UI.sun) return ''; return g(`<rect class="z-${f.sun === 'shade' ? 'shade' : f.sun === 'part' ? 'part' : 'full'}" x="${x}" y="${y}" width="${w}" height="${h}" rx=".4"/><text class="zl" x="${x + .5}" y="${y + SF * 1.1}" font-size="${SF}">${esc(lab)}</text>`);
    case 'area': return g(`<rect class="area${f.blocked ? ' blk' : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx=".3"/>${lab ? txt(cx, cy + LF * .35, lab, fit(lab, vert ? h : w, LF), rot) : ''}`);
    case 'tree': { const r = N(f.r, 5); return g(`<circle class="canopy" cx="${x}" cy="${y}" r="${r}"/><circle class="trunk" cx="${x}" cy="${y}" r=".45"/><circle cx="${x}" cy="${y}" r="1.8" fill="transparent"/>${txt(x, y + 2.4, lab, SF)}`); }
    case 'door': return g(`<path class="door" d="M${x} ${y - 1} L${x + 1} ${y + .8} L${x - 1} ${y + .8}Z"/><circle cx="${x}" cy="${y}" r="1.8" fill="transparent"/>${txt(x, y + 2.3, lab, SF)}`);
    case 'fence': { const x2 = N(f.x2, x + 6), y2 = N(f.y2, y); return g(`<line class="fence" x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"/><line class="fhit" x1="${x}" y1="${y}" x2="${x2}" y2="${y2}"/>${txt((x + x2) / 2, (y + y2) / 2 - .9, lab, SF)}`); }
    case 'pond': return g(`<ellipse class="pond" cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}"/>${txt(cx, cy + SF * .35, lab, SF)}`);
    case 'firepit': return g(`<ellipse class="pit" cx="${cx}" cy="${cy}" rx="${w / 2}" ry="${h / 2}"/><ellipse class="pitin" cx="${cx}" cy="${cy}" rx="${Math.max(w / 2 - .7, .3)}" ry="${Math.max(h / 2 - .7, .3)}"/>${txt(cx, y + h + SF * 1.1, lab, SF)}`);
    case 'carport': return g(`<rect class="carport" x="${x}" y="${y}" width="${w}" height="${h}"/>${txt(cx, cy + LF * .35, lab, fit(lab, w, LF))}`);
    case 'trellis':
      if (w > 1.2 && h > 1.2) { const hor = w >= h, n = Math.max(2, Math.round((hor ? w : h) / 1.6)); let sl = '';
        for (let i = 1; i < n; i++) { const t = i / n; sl += hor ? `<line class="slat" x1="${x + w * t}" y1="${y - .5}" x2="${x + w * t}" y2="${y + h + .5}"/>` : `<line class="slat" x1="${x - .5}" y1="${y + h * t}" x2="${x + w + .5}" y2="${y + h * t}"/>`; }
        return `<g class="it" data-t="feat" data-id="${esc(f.id)}" style="pointer-events:${f.locked ? 'none' : 'auto'};opacity:${f.locked ? .55 : 1}"><rect class="pergola" x="${x}" y="${y}" width="${w}" height="${h}"/>${sl}</g>`; }
      return g(`<rect class="trellis" x="${x}" y="${y}" width="${w}" height="${h}"/>`);
  }
  if ((f.kind === 'house' || f.kind === 'hedge') && Array.isArray(f.pts) && f.pts.length > 2) {
    const P = f.pts.map(p => [x + N(p[0]), y + N(p[1])]); let d;
    if (f.smooth) { const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n = P.length, s0 = m(P[n - 1], P[0]); d = `M${s0[0]} ${s0[1]}`; for (let i = 0; i < n; i++) { const q = m(P[i], P[(i + 1) % n]); d += ` Q${P[i][0]} ${P[i][1]} ${q[0]} ${q[1]}`; } d += 'Z'; }
    else d = 'M' + P.map(p => p.join(' ')).join(' L') + 'Z';
    return g(`<path class="${f.kind === 'house' ? 'house' : 'hedge'}" d="${d}"/>${lab ? txt(x + N(f.lx, w / 2), y + N(f.ly, h / 2) + LF * .35, lab, LF) : ''}`);
  }
  if (f.kind === 'hedge') return g(`<rect class="hedge" x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(w, h) / 2}"/>${lab ? txt(cx, cy + SF * .35, lab, fit(lab, vert ? h : w, SF), rot) : ''}`);
  const cls = f.kind === 'house' ? 'house' : f.kind === 'building' ? 'bldg' : f.kind === 'paving' ? (f.mat === 'concrete' ? 'concrete' : 'pave') : 'mark';
  let joints = '';
  if (f.kind === 'paving' && f.mat === 'concrete') { const v2 = h >= w; for (let t = 10; t < (v2 ? h : w); t += 10) joints += v2 ? `<line x1="${x}" y1="${y + t}" x2="${x + w}" y2="${y + t}" stroke="var(--bldg)" stroke-width=".12" opacity=".4"/>` : `<line x1="${x + t}" y1="${y}" x2="${x + t}" y2="${y + h}" stroke="var(--bldg)" stroke-width=".12" opacity=".4"/>`; }
  const small = f.kind === 'landmark';
  return g(`<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx=".15"/>${joints}${lab ? txt(cx, cy + (small ? SF : LF) * .35, lab, fit(lab, vert ? h : w, small ? SF : LF), rot) : ''}`);
}
function bedSVG(b, i, LF, SF) {
  const x = N(b.x), y = N(b.y), w = N(b.w, 1), h = N(b.h, 1), ps = inYear(b.id, UI.year).map(info);
  let c = '';
  if (isRound(b)) {
    const r = w / 2, cx = x + r, cy = y + r;
    c = `<circle class="${b.type === 'bag' ? 'bag' : 'pot'}" cx="${cx}" cy="${cy}" r="${r}"/>`;
    if (ps[0]) c += `<circle cx="${cx}" cy="${cy}" r="${r * .5}" fill="${ps[0].color}"/>`;
    const crowded = S.beds.some(o => o !== b && isRound(o) && Math.abs(N(o.x) - x) < 3.5 && Math.abs(N(o.y) - y) < 2.6);
    if (!crowded || selIs('bed', b.id)) c += txt(cx, y + w + SF * 1.1, ps[0] ? ps[0].short : b.name, SF);
  } else {
    const rx = b.round ? Math.min(w, h) / 2 : .3, cid = 'cp' + i;
    c = `<rect class="bed${b.type === 'raised' ? ' raised' : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/><clipPath id="${cid}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/></clipPath><g clip-path="url(#${cid})">`;
    if (ps.some(r => r.c.per)) { const tr = Math.min(w, h) * .42, pc = ps.find(r => r.c.per).c; c += `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${tr}" fill="${pc.c1}"/><circle cx="${x + w / 2 - tr * .25}" cy="${y + h / 2 - tr * .25}" r="${tr * .45}" fill="#fff" opacity=".16"/>`; }
    else {
      const lay = layoutOf(b.id, UI.year, mapPhase(b)), g = gridOf(b), a = acrossOf(b, lay), cells = cellsOf(b, lay, a);
      const ent = Object.entries(cells);
      if (ent.length) {
        const cl = g.long / g.L, off = (g.short - a * (g.short / g.full)) / 2, cs = g.short / g.full;
        for (const [k, pid] of ent) {
          const pl = plOf(pid); if (!pl) continue; let pos, row;
          if (k.includes('~')) [pos, row] = k.split('~').map(Number);
          else { const [cc, rr] = k.split('-').map(Number); pos = g.horiz ? cc : rr; row = g.horiz ? rr : cc; }
          if (pos >= g.L || row >= a) continue;
          const along = (pos + .5) * cl, across = off + (row + .5) * cs;
          const px = g.horiz ? x + along : x + across, py = g.horiz ? y + across : y + along;
          c += `<circle cx="${px}" cy="${py}" r="${Math.min(cl, cs) * .36}" fill="${info(pl).color}"/>`;
        }
      } else ps.forEach((r, j) => {
        const n = ps.length, hor = w >= h;
        c += hor ? `<rect x="${x + j * w / n}" y="${y}" width="${w / n}" height="${h}" fill="${r.color}" opacity=".45"/>` : `<rect x="${x}" y="${y + j * h / n}" width="${w}" height="${h / n}" fill="${r.color}" opacity=".45"/>`;
      });
    }
    c += '</g>';
    const cx = x + w / 2, cy = y + h / 2, rot = h > w * 1.6 ? ` transform="rotate(-90 ${cx} ${cy})"` : '', long = h > w * 1.6 ? h : w;
    c += txt(cx, cy + LF * .35, b.name, fit(b.name, long, LF), rot);
  }
  return `<g class="it" data-t="bed" data-id="${esc(b.id)}">${c}</g>`;
}
function selOverlay(LF, SF) {
  if (!UI.sel) return '';
  const it = findItem(UI.sel.t, UI.sel.id); if (!it) return '';
  const locked = it.locked || !UI.edit, H = (hx, hy, id) => locked ? '' : `<circle class="hnd" data-h="${id}" cx="${hx}" cy="${hy}" r="${Math.max(.55, 9 / K)}"/><circle data-h="${id}" cx="${hx}" cy="${hy}" r="${Math.max(1.6, 22 / K)}" fill="transparent"/>`;
  if (UI.sel.t === 'bed' && isRound(it)) {
    const r = N(it.w) / 2, cx = N(it.x) + r, cy = N(it.y) + r;
    const lab = it.type === 'bag' ? `${N(it.gal, 5)} gal · ${Math.round(N(it.w) * 12)} in` : `${Math.round(N(it.w) * 12)} in pot`;
    return `<circle class="selring" cx="${cx}" cy="${cy}" r="${r + .35}"/>${UI.edit ? `<text class="dim" x="${cx}" y="${cy - r - .8}" text-anchor="middle" font-size="${LF}" stroke-width="${LF * .3}">${lab}</text>` : ''}${H(cx, cy - r, 'n')}${H(cx + r, cy, 'e')}${H(cx, cy + r, 's')}${H(cx - r, cy, 'w')}`;
  }
  if (it.kind === 'tree') { const r = N(it.r, 5); return `<circle class="selring" cx="${N(it.x)}" cy="${N(it.y)}" r="${r}"/>${H(N(it.x) + r, N(it.y), 'r')}`; }
  if (it.kind === 'fence' || it.kind === 'door' || Array.isArray(it.pts)) {
    const x = N(it.x), y = N(it.y);
    if (it.kind === 'fence') return `<line x1="${x}" y1="${y}" x2="${N(it.x2)}" y2="${N(it.y2)}" stroke="var(--gold)" stroke-width=".5" stroke-dasharray=".8 .4"/>`;
    if (it.kind === 'door') return `<circle class="selring" cx="${x}" cy="${y}" r="1.4"/>`;
    return `<rect class="selring" x="${x - .3}" y="${y - .3}" width="${N(it.w) + .6}" height="${N(it.h) + .6}"/>`;
  }
  const x = N(it.x), y = N(it.y), w = N(it.w), h = N(it.h), rx = it.round ? Math.min(w, h) / 2 + .3 : .4;
  const dims = `<path class="dimline" d="M${x} ${y - .7}v-.5h${w}v.5"/><text class="dim" x="${x + w / 2}" y="${y - 1.5}" text-anchor="middle" font-size="${SF}" stroke-width="${SF * .3}">${ftin(w)}</text><path class="dimline" d="M${x - .7} ${y}h-.5v${h}h.5"/><text class="dim" x="${x - 1.6}" y="${y + h / 2}" text-anchor="middle" font-size="${SF}" stroke-width="${SF * .3}" transform="rotate(-90 ${x - 1.6} ${y + h / 2})">${ftin(h)}</text>`;
  return `<rect class="selring" x="${x - .3}" y="${y - .3}" width="${w + .6}" height="${h + .6}" rx="${rx}"/>${UI.edit ? dims : ''}${H(x, y, 'nw')}${H(x + w, y, 'ne')}${H(x, y + h, 'sw')}${H(x + w, y + h, 'se')}`;
}
function findItem(t, id) { return t === 'bed' ? bedOf(id) : yard().features.find(f => f.id === id); }
function drawMap() {
  svg = $('#map'); if (!svg) return;
  const Y = yard(), W = N(Y.w, 50), D = N(Y.d, 100), V = vb();
  if (!UI.cam) fitCam(); clampCam(); setViewBox();
  const LF = Math.max(1.2, 13 / K), SF = Math.max(1, 11.5 / K);
  const order = k => ({ area: 0, zone: 1, paving: 2, pond: 6.5, firepit: 3, carport: 5, building: 5, house: 5, landmark: 5.5, hedge: 6, fence: 7, tree: 8, door: 9 }[k] ?? 4);
  let h = `<defs><pattern id="hatch" width="1.2" height="1.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line class="hatchl" x1="0" y1="0" x2="0" y2="1.2"/></pattern></defs>`;
  h += `<rect class="street" x="-6" y="-11" width="${W + 12}" height="7.6"/><text class="stxt" x="${W / 2}" y="-6.6" font-size="${Math.max(1.6, 13 / K)}">${esc(Y.street || 'Street')}</text><rect x="-6" y="-3.4" width="${W + 12}" height="2.2" fill="var(--pave)"/>`;
  h += `<rect class="lot" x="0" y="0" width="${W}" height="${D}"/>`;
  const fs = Y.features;
  h += fs.filter(f => f.kind !== 'trellis').sort((a, b) => order(a.kind) - order(b.kind)).map(f => featSVG(f, LF, SF)).join('');
  h += S.beds.map((b, i) => bedSVG(b, i, LF, SF)).join('');
  h += fs.filter(f => f.kind === 'trellis').map(f => featSVG(f, LF, SF)).join('');
  h += `<rect class="lotline" x="0" y="0" width="${W}" height="${D}"/>`;
  h += selOverlay(LF, SF);
  svg.innerHTML = h;
  lastW = svg.clientWidth;
  spreadLabels();
}
/* nudge map labels apart when two would touch (upright labels move; turned ones stay put) */
function spreadLabels() {
  const ctm = svg.getScreenCTM(); if (!ctm) return; const k = ctm.d || 1;
  const all = [...svg.querySelectorAll('text.l')].map(el => { const r = el.getBoundingClientRect(); return { el, rot: /rotate/.test(el.getAttribute('transform') || ''), b: { x: r.left, y: r.top, w: r.width, h: r.height } }; }).filter(o => o.b.w > 0);
  const hit = (a, z) => a.x < z.x + z.w - 1 && z.x < a.x + a.w - 1 && a.y < z.y + z.h - 1 && z.y < a.y + a.h - 1;
  const placed = all.filter(o => o.rot).map(o => o.b);
  svg.querySelectorAll('text.dim').forEach(el => { const r = el.getBoundingClientRect(); if (r.width) placed.push({ x: r.left, y: r.top, w: r.width, h: r.height }); });
  for (const o of all.filter(o => !o.rot).sort((a, z) => a.b.y - z.b.y)) {
    const b = { ...o.b }; let dy = 0;
    for (let i = 0; i < 4; i++) { const q = placed.find(z => hit(b, z)); if (!q) break; const m = q.y + q.h - b.y + 1; b.y += m; dy += m; }
    if (dy && dy < b.h * 2.2) o.el.setAttribute('y', +o.el.getAttribute('y') + dy / k);
    else if (dy) { // too far to push down: slide sideways instead, whichever way is shorter
      b.y = o.b.y; const q = placed.find(z => hit(b, z)), L = b.x + b.w - q.x + 1, R = q.x + q.w - b.x + 1, dx = L < R ? -L : R;
      const b2 = { ...b, x: b.x + dx };
      if (Math.abs(dx) < b.w * .9 && !placed.some(z => hit(b2, z))) { o.el.setAttribute('x', +o.el.getAttribute('x') + dx / (ctm.a || 1)); b.x = b2.x; }
    }
    placed.push(b);
  }
}
function svgPt(e) { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); }
const snap = (v, s) => Math.round(v / s) * s;
/* camera: what part of the yard is on screen (in feet) */
function mapPx() { const r = svg.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width || 360, h: r.height || 300 }; }
function maxCamW() { return (N(yard().w, 50) + 6) * 1.6; }
function fitCam() { const V = vb(), m = mapPx(), asp = m.h / m.w; let cw = V[2], ch = cw * asp; if (ch < V[3]) { ch = V[3]; cw = ch / asp; } UI.cam = { x: V[0] + V[2] / 2 - cw / 2, y: V[1] + V[3] / 2 - ch / 2, w: cw }; }
function clampCam() { const c = UI.cam, Y = yard(), W = N(Y.w, 50), D = N(Y.d, 100), m = mapPx(), ch = c.w * m.h / m.w;
  c.w = Math.max(4, Math.min(maxCamW(), c.w));
  const cx = Math.max(-8, Math.min(W + 8, c.x + c.w / 2)), cy = Math.max(-14, Math.min(D + 8, c.y + ch / 2)); c.x = cx - c.w / 2; c.y = cy - c.w * m.h / m.w / 2; }
function setViewBox() { const c = UI.cam, m = mapPx(); K = m.w / c.w; svg.setAttribute('viewBox', [c.x, c.y, c.w, c.w * m.h / m.w].map(v => Math.round(v * 1000) / 1000).join(' ')); }
let rafPending = false;
function redrawSoon() { if (rafPending) return; rafPending = true; requestAnimationFrame(() => { rafPending = false; drawMap(); }); }
function zoomAt(px, py, f) { const c = UI.cam, m = mapPx(), wx = c.x + (px - m.l) / m.w * c.w, wy = c.y + (py - m.t) / m.w * c.w;
  const nw = Math.max(4, Math.min(maxCamW(), c.w * f)); c.w = nw; c.x = wx - (px - m.l) / m.w * nw; c.y = wy - (py - m.t) / m.w * nw; clampCam(); redrawSoon(); }
function camCenter() { const c = UI.cam, m = mapPx(); return [c.x + c.w / 2, c.y + c.w * m.h / m.w / 2]; }
function showItem(it) {
  if (!it || !svg) return; const c = UI.cam || (fitCam(), UI.cam), m = mapPx(), ch = c.w * m.h / m.w;
  const x = N(it.x) + (it.kind === 'tree' || it.kind === 'door' ? 0 : N(it.w) / 2), y = N(it.y) + (it.kind === 'tree' || it.kind === 'door' ? 0 : N(it.h) / 2);
  if (x < c.x + 2 || x > c.x + c.w - 2 || y < c.y + 2 || y > c.y + ch - 2) { c.x = x - c.w / 2; c.y = y - ch / 2; clampCam(); }
}
const ptrs = new Map(); let pinch = null, gestureDirty = false;
function startPinch() {
  const [a, b] = [...ptrs.values()], m = mapPx(), c = UI.cam, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, w0: c.w, wx: c.x + (mx - m.l) / m.w * c.w, wy: c.y + (my - m.t) / m.w * c.w };
  if (drag && drag.moved && (drag.mode === 'm' || drag.mode === 'h')) gestureDirty = true;
  drag = null;
}
function onMapDown(e) {
  if (!svg) return; e.preventDefault();
  try { svg.setPointerCapture(e.pointerId); } catch (x) {}
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2) { startPinch(); return; }
  if (ptrs.size > 2 || pinch) return;
  const hnd = e.target.closest('[data-h]'), g = e.target.closest('.it'), pt = svgPt(e);
  if (UI.edit && hnd && UI.sel) { const it = findItem(UI.sel.t, UI.sel.id); if (it && !it.locked) { drag = { mode: 'h', h: hnd.dataset.h, t: UI.sel.t, id: UI.sel.id, o: clone(it), moved: false }; return; } }
  /* editing: a drag on the selected item, or on empty ground, moves the selected item */
  const P = UI.edit && UI.sel && findItem(UI.sel.t, UI.sel.id);
  if (P && !P.locked && (!g || selIs(g.dataset.t, g.dataset.id))) { drag = { mode: 'm', t: UI.sel.t, id: UI.sel.id, sx: pt.x, sy: pt.y, px: e.clientX, py: e.clientY, o: clone(P), moved: false, onEmpty: !g }; return; }
  drag = { mode: 'pan', t: g && g.dataset.t, id: g && g.dataset.id, px: e.clientX, py: e.clientY, cam0: { ...UI.cam }, moved: false };
}
function applyTo(t, id, fn) {
  if (t === 'bed') { const i = S.beds.findIndex(b => b.id === id); if (i >= 0) { S.beds[i] = { ...S.beds[i] }; fn(S.beds[i]); } }
  else { const Y = clone(yard()); const f = Y.features.find(q => q.id === id); if (f) { fn(f); putYard(Y); } }
}
function moveItem(t, id, o, dx, dy) {
  applyTo(t, id, it => { it.x = Math.round(snap(N(o.x) + dx, .25) * 100) / 100; it.y = Math.round(snap(N(o.y) + dy, .25) * 100) / 100; if (it.kind === 'fence') { it.x2 = N(o.x2) + (it.x - N(o.x)); it.y2 = N(o.y2) + (it.y - N(o.y)); } });
}
function onMapMove(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch) {
    if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()], m = mapPx(), c = UI.cam, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    c.w = Math.max(4, Math.min(maxCamW(), pinch.w0 * pinch.d0 / (Math.hypot(a.x - b.x, a.y - b.y) || 1)));
    c.x = pinch.wx - (mx - m.l) / m.w * c.w; c.y = pinch.wy - (my - m.t) / m.w * c.w; clampCam(); redrawSoon(); return;
  }
  if (!drag) return;
  if (drag.mode === 'pan') {
    const dx = e.clientX - drag.px, dy = e.clientY - drag.py; if (!drag.moved && Math.hypot(dx, dy) < 8) return; drag.moved = true;
    UI.cam.x = drag.cam0.x - dx / K; UI.cam.y = drag.cam0.y - dy / K; clampCam(); setViewBox(); return;
  }
  const pt = svgPt(e), o = drag.o;
  if (drag.mode === 'm') {
    if (!drag.moved && Math.hypot(e.clientX - drag.px, e.clientY - drag.py) < 6) return; if (!drag.moved) pushUndo(); drag.moved = true;
    moveItem(drag.t, drag.id, o, pt.x - drag.sx, pt.y - drag.sy);
  } else {
    if (!drag.moved) pushUndo(); drag.moved = true;
    applyTo(drag.t, drag.id, it => {
      if (drag.t === 'bed' && isRound(it)) {
        const r0 = N(o.w) / 2, cx = N(o.x) + r0, cy = N(o.y) + r0, dPx = (Math.hypot(pt.x - cx, pt.y - cy) - r0) * K;
        let inch;
        if (it.type === 'bag') { let i0 = BAGS.findIndex(q => q[0] === N(o.gal, 5)); if (i0 < 0) i0 = 3; const s = BAGS[Math.max(0, Math.min(BAGS.length - 1, i0 + Math.round(dPx / 18)))]; it.gal = s[0]; inch = s[1]; }
        else inch = Math.max(4, Math.min(48, Math.round(N(o.w) * 12 + dPx / 6)));
        it.w = it.h = inch / 12; it.x = cx - it.w / 2; it.y = cy - it.w / 2;
      } else if (it.kind === 'tree') it.r = Math.max(1, r1(Math.hypot(pt.x - N(o.x), pt.y - N(o.y))));
      else {
        const x0 = N(o.x), y0 = N(o.y), x1 = x0 + N(o.w), y1 = y0 + N(o.h), px = snap(pt.x, 1 / 12), py = snap(pt.y, 1 / 12), m = .5;
        let a = x0, b = y0, c = x1, d = y1;
        if (drag.h.includes('w')) a = Math.min(px, x1 - m); if (drag.h.includes('e')) c = Math.max(px, x0 + m);
        if (drag.h.includes('n')) b = Math.min(py, y1 - m); if (drag.h.includes('s')) d = Math.max(py, y0 + m);
        it.x = a; it.y = b; it.w = Math.round((c - a) * 12) / 12; it.h = Math.round((d - b) * 12) / 12;
      }
    });
  }
  redrawSoon();
}
function onMapUp(e) {
  ptrs.delete(e.pointerId);
  if (pinch) { if (ptrs.size < 2) { pinch = null; drag = null; ptrs.clear(); if (gestureDirty) { gestureDirty = false; commit(); } else drawMap(); } return; }
  if (!drag) return; const d = drag; drag = null; ptrs.clear();
  if (d.mode === 'pan') {
    if (d.moved) { drawMap(); return; }
    if (d.t) { UI.sel = { t: d.t, id: d.id }; UI.more = false; UI.confirm = null; UI.search = ''; render(); }
    else if (UI.sel) { UI.sel = null; render(); }
    return;
  }
  if (d.moved) commit(); else if (d.onEmpty) { UI.sel = null; render(); } else drawMap();
}
function onWheel(e) { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * .0015)); }

/* ---------------- views ---------------- */
const viewTitle = () => ({ back: 'Backyard', front: 'Front yard', all: 'Whole yard' }[UI.view]);
function yearSelect(id) {
  const ys = new Set([THIS_Y - 1, THIS_Y, THIS_Y + 1, +UI.year]); S.plantings.forEach(p => Number.isFinite(+p.year) && ys.add(+p.year));
  const a = [...ys].sort((x, y) => x - y); const out = []; for (let y = a[0]; y <= a[a.length - 1] + 1; y++) out.push(y);
  return `<select class="pill" id="${id}" data-act-change="year" aria-label="Season">${out.map(y => `<option${y === +UI.year ? ' selected' : ''}>${y}</option>`).join('')}</select>`;
}
function plantChip(r, extra = '') { return `<span class="pchip" style="--c:${r.color}"${extra}>${icon(r.c, 26)}${esc(r.label)}</span>`; }
/* plants library */
function cropSub(c) {
  if (c.per) return 'Perennial · comes back every year';
  const y = +UI.year, L = md(y, sett().lastFrost), F = md(y, sett().firstFrost);
  if (c.i != null) return `Start indoors ${fmt(addD(L, c.i * 7))} · out ${fmt(addD(L, N(c.t) * 7))}`;
  if (c.sf != null) return `Plant ${fmt(addD(F, c.sf * 7))} for next year`;
  if (c.s != null) return `Sow outside ${fmt(addD(L, c.s * 7))}`;
  if (c.t != null) return `Plant out ${fmt(addD(L, c.t * 7))}`;
  return '';
}
function customs() { return S.seeds.filter(s => s.custom).map(customCrop); }
function filteredCrops(q, cat) {
  q = q.trim().toLowerCase(); let list = [...CROPS, ...customs()];
  if (cat === 'Mine') list = list.filter(c => c.custom || myVarieties(c.k).length || seedsOf(c.k).length);
  else if (cat !== 'All') list = list.filter(c => c.cat === cat);
  if (q) list = list.filter(c => (c.n + ' ' + c.a + ' ' + c.v.join(' ') + ' ' + myVarieties(c.k).join(' ')).toLowerCase().includes(q));
  return list;
}
function cropRows(list, act) {
  if (!list.length) return '<p class="note" style="padding:0 16px">No plants match. Try another word, or add your own.</p>';
  const byCat = {}; list.forEach(c => (byCat[c.cat] = byCat[c.cat] || []).push(c));
  const cats = [...CAT_ORDER.filter(c => byCat[c]), ...Object.keys(byCat).filter(c => !CAT_ORDER.includes(c))];
  return cats.map(cat => `<div class="cathead">${esc(cat)}</div><div class="list">${byCat[cat].map(c => `<button class="lrow" data-act="${act}" data-k="${esc(c.k)}"><span class="ico" style="width:44px;height:44px;background:${tint(c.c2, 25)}">${icon(c, 36)}</span><span style="flex:1;min-width:0"><span class="nm">${esc(c.n)}</span><span class="ds">${esc(cropSub(c))}</span></span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true" style="color:var(--mute)"><path d="M9 6l6 6-6 6"/></svg></button>`).join('')}</div>`).join('');
}
function catChips(cur, act) { return ['All', ...CAT_ORDER, 'Mine'].map(c => `<button class="chip" aria-pressed="${cur === c}" data-act="${act}" data-c="${esc(c)}">${c === 'Mine' ? 'My plants' : esc(c)}</button>`).join(''); }
/* settings */
function settingsView() {
  const st = sett(), Y = yard(), y = UI.year, t = themePref();
  const L = loc(), n = notifyS(), [nh, nmm] = n.time.split(':').map(Number);
  return `<div class="wrap"><header class="top" style="justify-content:flex-start">${`<button class="back" data-act="settingsback" aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`}<h1>Settings</h1></header><div style="display:flex;flex-direction:column;gap:12px;padding:0 16px">
  <section class="card"><h2 style="font-size:20px;margin-bottom:8px">Appearance</h2><div class="seg" role="radiogroup" aria-label="Theme" style="margin:0">${[['system', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => `<button role="radio" aria-checked="${t === k}" data-act="theme" data-v="${k}">${l}</button>`).join('')}</div></section>
  <section class="card"><h2 style="font-size:20px">Hardiness zone</h2><p class="note" style="margin:2px 0 8px">Used for winter-hardiness notes on perennials, and to fill in typical frost dates.</p>
  <div class="row" style="align-items:center"><select class="input" data-zone style="flex:0 0 110px">${Object.keys(ZONES).map(z => `<option${z === zone() ? ' selected' : ''}>${z}</option>`).join('')}</select>${(ZONES[zone()][0] !== st.lastFrost || ZONES[zone()][1] !== st.firstFrost) ? `<button class="btn small" data-act="zonedates" style="flex:1 1 auto">Use typical ${esc(zone())} dates (${fmt(md(y, ZONES[zone()][0]))} · ${fmt(md(y, ZONES[zone()][1]))})</button>` : '<span class="note">Frost dates match the zone’s typical dates.</span>'}</div></section>
  <section class="card"><h2 style="font-size:20px">Frost dates</h2><p class="note" style="margin:2px 0 8px">Every date in the planner counts from these. Only month and day are used.</p>
  <div class="row"><label class="field">Last spring frost<input type="date" data-s="lastFrost" value="${y}-${esc(st.lastFrost)}"></label><label class="field">First fall frost<input type="date" data-s="firstFrost" value="${y}-${esc(st.firstFrost)}"></label></div></section>
  <section class="card"><h2 style="font-size:20px">Weather</h2><p class="note" style="margin:2px 0 6px">Forecast on the Today screen and frost and heat warnings, from the free Open-Meteo.com service. Only your town’s location is sent.</p>
  <div class="setrow" style="border:0"><span class="tx"><b>${L ? esc(L.name) : 'Weather is off'}</b><span>${L ? `${(+L.lat).toFixed(2)}, ${(+L.lon).toFixed(2)}` : 'Search for your town to turn it on'}</span></span>${L ? '<button class="btn small" data-act="locoff">Turn off</button>' : ''}</div>
  <div style="display:flex;gap:8px"><input id="locq" class="input" placeholder="Town or ZIP code" aria-label="Town or ZIP code" autocomplete="off"><button class="btn small" data-act="locfind" style="flex:none">Find</button></div><div id="locres" class="list" style="padding:0;margin-top:6px"></div></section>
  <section class="card" style="padding:2px 14px"><div class="setrow"><span class="tx"><b>Notifications</b><span>${n.daily ? `Daily jobs at ${(nh % 12) || 12}:${String(nmm).padStart(2, '0')} ${nh < 12 ? 'AM' : 'PM'}` : 'Daily jobs off'}${n.frost ? ' · frost and heat warnings' : ''}</span></span><button class="btn small" data-act="notifyopen">Change</button></div></section>
  <section class="card"><h2 style="font-size:20px;margin-bottom:8px">Yard</h2><div class="row"><label class="field">Width (ft)<input type="number" data-y="w" value="${r1(N(Y.w))}"></label><label class="field">Depth (ft)<input type="number" data-y="d" value="${r1(N(Y.d))}"></label></div>
  <div class="row" style="margin-top:8px"><label class="field">North arrow (°)<input type="number" data-y="north" value="${N(Y.north)}"></label><label class="field">Street<input data-y="street" value="${esc(Y.street || '')}"></label></div></section>
  <section class="card"><h2 style="font-size:20px">Import a seed list</h2><p class="note" style="margin:2px 0 8px">From a CSV or Excel (.xlsx) file. You choose which column goes where.</p><button class="btn" data-act="impopen">Import seeds</button></section>
  <section class="card"><h2 style="font-size:20px">Backup &amp; moving phones</h2><p class="note" style="margin:2px 0 8px">Everything is saved on this phone. Save a backup now and then, or restore one on a new phone.</p>
  <div class="row">${APP ? '<button class="btn primary" data-act="savebk">Save backup file</button>' : ''}<button class="btn" data-act="copybk">Copy backup text</button></div><p class="note" id="bkNote"></p>
  <div class="row" style="margin-top:6px"><label class="btn" style="cursor:pointer">Restore from file<input type="file" id="rsFile" accept=".json,application/json,text/plain" hidden></label></div>
  <label class="field" style="margin-top:8px">…or paste backup text<textarea id="rsText" class="input" style="min-height:70px"></textarea></label>
  <button class="btn" data-act="restore" style="margin-top:8px">${UI.confirm === 'restore' ? 'Tap again to replace everything' : 'Restore'}</button><p class="note" id="rsNote"></p></section>
  <p class="note" style="text-align:center">Weather data by <a href="https://open-meteo.com/" style="color:inherit">Open-Meteo.com</a> (CC BY 4.0)</p>
  ${APP ? `<p class="note" style="text-align:center">Garden Planner ${esc(GP.version())}</p>` : ''}</div></div>`;
}

/* ---------------- overlays ---------------- */
function backBtn(label) { return `<button class="back" data-act="ovback" aria-label="${esc(label)}"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`; }
function plannerOv(b) {
  const phs = phasesOf(b.id, UI.year); if (!phs.includes(N(UI.phase))) phs.push(N(UI.phase));
  const g = gridOf(b), lay = layoutOf(b.id, UI.year, UI.phase), a = acrossOf(b, lay), cells = cellsOf(b, lay, a), ps = inYear(b.id, UI.year).filter(p => !p.perennial && N(p.phase) === N(UI.phase));
  if (UI.tool == null || (UI.tool !== 'erase' && !ps.some(p => p.id === UI.tool))) UI.tool = ps[0] ? ps[0].id : 'erase';
  const side = a <= 2, availH = innerHeight - 330, availW = Math.min(innerWidth, 560);
  const cs = Math.max(42, Math.min(64, side ? Math.min((availH) / g.L - 3, (availW * .42 - 30) / a) : (availW - 60) / a));
  const pad = g.full > a ? (g.full - a) * (cs + 3) / 2 + 7 : 7, endPad = b.round ? cs * .5 + 7 : 7;
  const total = g.L * a;
  let sqs = '', used = 0; const counts = {};
  for (let pos = 0; pos < g.L; pos++) for (let row = 0; row < a; row++) {
    const k = keyOf(g, a, pos, row), pid = cells[k], p = pid && plOf(pid); const sel = UI.sq === k;
    if (p) { used++; counts[pid] = (counts[pid] || 0) + 1; const r = info(p), q = perSq(r.c); sqs += `<button class="sq on${sel ? ' sel' : ''}" style="--c:${r.color};width:${cs}px;height:${cs}px" data-sq="${k}" aria-label="Square ${pos + 1}${a > 1 ? ', row ' + (row + 1) : ''}: ${esc(r.label)}">${icon(r.c, Math.round(cs * .62))}<span>${q.per > 1 ? 'part' : '×' + q.n}</span></button>`; }
    else sqs += `<button class="sq${sel ? ' sel' : ''}" style="width:${cs}px;height:${cs}px" data-sq="${k}" aria-label="Square ${pos + 1}${a > 1 ? ', row ' + (row + 1) : ''}: empty"></button>`;
  }
  const sp = UI.sq && cells[UI.sq] && plOf(cells[UI.sq]);
  let selCard;
  if (sp) { const r = info(sp), kd = keyDates(sp); selCard = `<div style="display:flex;align-items:center;gap:10px">${icon(r.c, 52)}<div><h2 style="font-size:21px">${esc(r.label)}</h2><p class="sub">${perText(r.c)}</p></div></div><p style="margin:8px 0 0;font-size:15px">${kd.slice(0, 3).map(([d, t]) => `${esc(t)} ${fmt(d)}`).join(' · ')}</p>${squareNotes(b, UI.sq)}<button class="btn small" data-act="plant" data-id="${esc(sp.id)}" style="margin-top:8px">Plant details ›</button>`; }
  else selCard = `<h2 style="font-size:19px">${UI.sq ? 'Empty square' : 'Pick a plant below'}</h2><p class="sub">Then tap or drag across squares. Tap a filled square again to clear it.</p>`;
  const tots = ps.filter(p => counts[p.id]).map(p => { const r = info(p), q = perSq(r.c), n = counts[p.id], pl = q.per > 1 ? Math.floor(n / q.per) : n * q.n; return `<div class="tot" style="--c:${r.color}"><span>${esc(r.short)}</span><span class="note">${n} sq · ${pl} plant${pl === 1 ? '' : 's'}</span></div>`; }).join('');
  const gridHTML = `<div style="display:flex;flex-direction:column;align-items:center;gap:4px;flex:none"><span class="endlbl">${g.horiz ? 'West end' : 'Street end'}</span>
    <div class="sqgrid" id="sqgrid" style="grid-template-columns:repeat(${a},${cs}px);padding:${endPad}px ${pad}px;border-radius:${b.round ? (g.full * (cs + 3) / 2 + 7) + 'px' : '12px'}">${sqs}</div>
    <span class="endlbl">${g.horiz ? 'East end' : 'Back end'}</span></div>`;
  const acrossOpts = []; for (let n = g.full; n >= 1; n--) acrossOpts.push(n);
  return `<div class="ov" role="dialog" aria-label="Plan ${esc(b.name)}"><div class="wrap"><div class="ovhead">${backBtn('Back to yard')}<div style="flex:1;min-width:0"><h1>${esc(b.name)}</h1><p class="sub">${sizeText(b)} · ${esc(UI.year)} · ${used} of ${total} squares</p></div><button class="btn small" data-act="copylast">${UI.confirm === 'copylast' ? 'Replace this year?' : UI.confirm === 'nolast' ? 'Nothing in ' + (UI.year - 1) : 'Copy ' + (UI.year - 1)}</button></div>
  ${phaseTabs(b, phs)}
  ${g.full > 1 ? `<div class="seg" role="radiogroup" aria-label="Squares across">${acrossOpts.map(n => `<button role="radio" aria-checked="${a === n}" data-act="across" data-n="${n}">${n === g.full ? `Full grid · ${n} across` : n === 1 ? 'Center row · 1 across' : `Centered · ${n} across`}</button>`).join('')}</div>` : ''}
  <div class="planner${side ? '' : ' stack'}">${gridHTML}<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:10px;${side ? '' : 'width:100%'}"><section class="card">${selCard}</section>
  <section style="display:flex;flex-direction:column;gap:6px"><h3 style="font-size:17px">${phs.length > 1 ? 'In this crop slot' : 'In this bed'}</h3>${tots || '<p class="note">No squares planned yet.</p>'}<p class="note">${total - used} squares free</p></section>${nextPhaseCard(b, phs)}</div></div>
  <div style="padding:0 16px 12px">${bedIdeasHTML(b)}</div>
  <div class="palette"><p class="note" style="margin:0 14px 8px;font-weight:700">Plant to place</p><div class="tools">${ps.map(p => { const r = info(p); return `<button class="tool" aria-pressed="${UI.tool === p.id}" data-act="tool" data-id="${esc(p.id)}">${icon(r.c, 30)}${esc(r.short)}</button>`; }).join('')}
  <button class="tool" data-act="addplant"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add plant</button>
  <button class="tool" aria-pressed="${UI.tool === 'erase'}" data-act="tool" data-id="erase"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20H9L4 15a2 2 0 010-3l8-8a2 2 0 013 0l5 5a2 2 0 010 3l-8 8"/><path d="M8 10l7 7"/></svg>Eraser</button></div></div></div></div>`;
}
function phaseName(b, ph) { const ps = S.plantings.filter(p => p.bedId === b.id && +p.year === +UI.year && !p.perennial && N(p.phase) === ph);
  if (!ps.length) return null; const main = ps.map(p => ({ p, n: plantCount(p) })).sort((x, z) => z.n - x.n)[0].p; return { c: cropOf(main), more: new Set(ps.map(p => cropOf(p).k)).size - 1 }; }
function phaseTabs(b, phs) {
  const real = phs.filter(ph => phaseName(b, ph));
  if (real.length < 2 && !(N(UI.phase) > 0)) return `<div class="phases"><span class="note" style="align-self:center;padding:0 2px">One crop after another?</span><button class="phase add" data-act="phaseadd" aria-label="Plan a crop for after this one" title="Add a crop after this one">${SVG_I('<path d="M12 5v14M5 12h14"/>', 2.6)}</button></div>`;
  const tabs = phs.map(ph => { const pn = phaseName(b, ph), w = phaseWin(b.id, UI.year, ph), col = pn ? pn.c.c2 : 'var(--mute)';
    const when = w.a && w.b ? `${w.a.toLocaleDateString('en-US', { month: 'short' })}–${w.b.toLocaleDateString('en-US', { month: 'short' })}` : 'Not planned';
    return `<button class="phase" style="--c:${col}" aria-pressed="${N(UI.phase) === ph}" data-act="phase" data-n="${ph}"><b>${pn ? esc(nm(pn.c)) + (pn.more ? ` +${pn.more}` : '') : 'Next crop'}</b><span>${when}</span></button>`; }).join('');
  return `<div class="phases" role="group" aria-label="Crops in this bed, in order">${tabs}<button class="phase add" data-act="phaseadd" aria-label="Plan a crop for after the last one">${SVG_I('<path d="M12 5v14M5 12h14"/>', 2.6)}</button></div><p class="note" style="margin:0 16px 8px">Each crop starts when the one before it is pulled.</p>`;
}
function nextPhaseCard(b, phs) {
  const i = phs.indexOf(N(UI.phase)), nx = phs[i + 1], cur = phaseWin(b.id, UI.year, N(UI.phase));
  if (nx != null && phaseName(b, nx)) { const pn = phaseName(b, nx), w = phaseWin(b.id, UI.year, nx); return `<section style="border:1.5px dashed var(--line);border-radius:16px;padding:10px 12px"><span class="note" style="font-weight:800">THEN</span><p style="margin:2px 0 0;font-weight:700">${esc(nm(pn.c))}${w.a ? ' from ' + fmt(w.a) : ''}</p></section>`; }
  if (cur.b && phaseName(b, N(UI.phase))) return `<section style="border:1.5px dashed var(--line);border-radius:16px;padding:10px 12px"><span class="note" style="font-weight:800">THEN</span><p style="margin:2px 0 0;font-weight:700">Free from about ${fmt(cur.b)}</p><button class="btn small" data-act="phaseadd" style="margin-top:6px">Plan the next crop</button></section>`;
  return '';
}
function sizeOv(b) {
  const W = Math.round(N(b.w) * 12), L = Math.round(N(b.h) * 12), vw = Math.min(innerWidth, 560) - 32;
  const s = Math.min(36, (vw - 140) / (W / 12), 240 / (L / 12)), bw = W / 12 * s, bh = L / 12 * s, x = Math.max(140, (vw - bw) / 2 + 30), y = 50, rad = b.round ? Math.min(bw, bh) / 2 : 4;
  let lines = ''; for (let f = 1; f < W / 12; f++) lines += `<span style="position:absolute;left:${x + f * s}px;top:${y + 3}px;height:${bh - 6}px;border-left:1px solid rgba(255,255,255,.3)"></span>`;
  for (let f = 1; f < L / 12; f++) lines += `<span style="position:absolute;top:${y + f * s}px;left:${x + 3}px;width:${bw - 6}px;border-top:1px solid rgba(255,255,255,.3)"></span>`;
  const dim = (nm, key, v) => `<div style="display:grid;grid-template-columns:70px minmax(0,1fr) minmax(0,1fr) 44px 44px;gap:6px;align-items:center"><span style="font-size:17px;font-weight:800">${nm}</span>
    <label class="input" style="display:flex;align-items:center;gap:4px;padding:0 10px"><input type="number" min="0" value="${Math.floor(v / 12)}" data-dim="${key}" data-u="ft" aria-label="${nm} feet" style="width:100%;border:0;background:transparent;font-size:18px;font-weight:800"><span class="note">ft</span></label>
    <label class="input" style="display:flex;align-items:center;gap:4px;padding:0 10px"><input type="number" min="0" max="11" value="${v % 12}" data-dim="${key}" data-u="in" aria-label="${nm} inches" style="width:100%;border:0;background:transparent;font-size:18px;font-weight:800"><span class="note">in</span></label>
    <button class="btn icon" data-act="nudge" data-k="${key}" data-d="-1" aria-label="${nm} one inch shorter">−</button><button class="btn icon" data-act="nudge" data-k="${key}" data-d="1" aria-label="${nm} one inch longer">+</button></div>`;
  return `<div class="ov" role="dialog" aria-label="Size of ${esc(b.name)}"><div class="wrap"><div class="ovhead">${backBtn('Back')}<div style="flex:1"><h1>${esc(b.name)}</h1><p class="sub">${TYPE[b.type] || 'Bed'}</p></div><button class="btn small green" data-act="ovback">Done</button></div>
  <div style="position:relative;margin:0 16px;height:${Math.max(200, bh + 90)}px;border-radius:18px;border:1px solid var(--line);background:var(--lawn);overflow:hidden">
  <span style="position:absolute;left:${x}px;top:${y - 22}px;width:${bw}px;height:8px;border:2px solid var(--ink);border-bottom:0"></span><span style="position:absolute;left:${x + bw / 2 - 60}px;width:120px;top:${y - 44}px;text-align:center;font-weight:800">${ftin(W / 12)}</span>
  <span style="position:absolute;left:${x - 22}px;top:${y}px;width:8px;height:${bh}px;border:2px solid var(--ink);border-right:0"></span><span style="position:absolute;left:${x - 132}px;width:100px;top:${y + bh / 2 - 11}px;text-align:right;font-weight:800">${ftin(L / 12)}</span>
  <span style="position:absolute;left:${x}px;top:${y}px;width:${bw}px;height:${bh}px;background:var(--bed);border:3px solid var(--bedEdge);border-radius:${rad}px"></span>${lines}</div>
  <section class="sheet" style="margin-top:12px;display:flex;flex-direction:column;gap:10px"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2 style="font-size:22px">Size</h2><span class="note">${r1(W * L / 144)} sq ft · ${Math.max(1, Math.round(W / 12))} × ${Math.max(1, Math.round(L / 12))} squares</span></div>
  ${dim('Length', 'h', L)}${dim('Width', 'w', W)}
  <div class="sizes">${MOV.map(([a, c]) => `<button class="vchip" aria-pressed="${(W === a * 12 && L === c * 12) || (W === c * 12 && L === a * 12)}" data-act="preset" data-w="${a}" data-l="${c}">${a} × ${c} ft</button>`).join('')}</div>
  <div class="actions"><button class="btn${b.round ? ' green' : ''}" role="switch" aria-checked="${!!b.round}" data-act="roundtog">Rounded ends</button><button class="btn" data-act="turn">Turn 90°</button></div></section></div></div>`;
}
function plantOv(p) {
  const r = info(p), c = r.c, b = bedOf(p.bedId), kd = keyDates(p), Y = +UI.year;
  const sg = segs(p, Y), F0 = new Date(Y, 0, 1), days = (new Date(Y + 1, 0, 1) - F0) / 864e5, st = sett();
  const lf = (md(Y, st.lastFrost) - F0) / 864e5 / days * 100, ff = (md(Y, st.firstFrost) - F0) / 864e5 / days * 100;
  const vars = uniqV([...myVarieties(c.k), ...c.v]);
  let mini = '';
  if (b && isBed(b)) { const g = gridOf(b), lay = layoutOf(b.id, +p.year, N(p.phase)), a = acrossOf(b, lay), cells = cellsOf(b, lay, a); let n = 0, sq = '';
    for (let row = 0; row < a; row++) for (let pos = 0; pos < g.L; pos++) { const on = cells[keyOf(g, a, pos, row)] === p.id; if (on) n++; sq += `<span style="border-radius:3px;background:${on ? c.c2 : 'var(--sq)'}"></span>`; }
    mini = `<section class="card" style="margin:12px 16px 0"><div style="display:flex;justify-content:space-between;align-items:baseline"><h2 style="font-size:19px">In ${esc(b.name)}</h2><span class="note">${n} square${n === 1 ? '' : 's'}</span></div><div role="img" aria-label="Squares used in ${esc(b.name)}" style="margin-top:8px;display:grid;grid-template-columns:repeat(${g.L},minmax(0,1fr));grid-auto-rows:${Math.max(14, Math.min(26, 300 / g.L))}px;gap:3px;padding:5px 10px;background:var(--bedEdge);border-radius:${b.round ? 22 : 8}px">${sq}</div><button class="btn small" data-act="openplanner" data-id="${esc(b.id)}" style="margin-top:8px">Open bed plan</button></section>`; }
  return `<div class="ov" role="dialog" aria-label="${esc(r.label)}"><div class="wrap"><div class="ovhead">${backBtn('Back')}<span class="mute" style="font-weight:700">${esc(b ? b.name : '')}</span></div>
  <div style="display:flex;align-items:center;gap:14px;padding:0 18px 12px"><div class="ico" style="width:108px;height:108px;border-radius:24px;background:${tint(c.c2, 28)}">${icon(c, 96)}</div><div style="min-width:0;flex:1"><h1 style="font-size:32px">${esc(c.n)}</h1><span class="pchip" style="--c:${c.c2};padding:3px 10px;margin-top:6px">${esc(FAMILY[c.f] || 'Plant')}</span>${p.perennial ? '<p class="note" style="margin:6px 0 0">Every year since ' + esc(p.year) + '</p>' : ''}</div></div>
  <section class="card" style="margin:0 16px"><h2 style="font-size:19px;margin-bottom:8px">Variety</h2><div class="vwrap">${['', ...vars].map(v => `<button class="vchip" aria-pressed="${(p.variety || '') === v}" data-act="setvar" data-v="${esc(v)}">${v ? vlab(c.k, v) : 'Not specific'}</button>`).join('')}</div>
  <div class="row" style="margin-top:8px"><input class="input" id="varIn" placeholder="Or type your own variety" value="${vars.includes(p.variety) || !p.variety ? '' : esc(p.variety)}" style="flex:3 1 160px"><button class="btn green" data-act="savevar" style="flex:1 1 80px">Use</button></div></section>
  <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:12px 16px 0"><div class="stat"><b>${perSq(c).per > 1 ? '1/' + perSq(c).per : perSq(c).n}</b><span>per square</span></div><div class="stat"><b>${c.sp >= 36 ? Math.round(c.sp / 12) + ' ft' : c.sp + ' in'}</b><span>spacing</span></div><div class="stat"><b>${c.per ? '—' : c.d + ' d'}</b><span>to harvest</span></div><div class="stat"><b>${({ 'Leafy greens': 'Part', Herbs: 'Full' })[c.cat] || 'Full'}</b><span>sun</span></div></div>
  <section class="card" style="margin:12px 16px 0"><h2 style="font-size:19px;margin-bottom:8px">${Y} timeline</h2>
  <div style="position:relative;height:18px">${'JFMAMJJASOND'.split('').map((m, i) => `<span style="position:absolute;left:${(i / 12 * 100).toFixed(2)}%;font-size:13px;font-weight:700;color:var(--mute)">${m}</span>`).join('')}</div>
  <div class="tl" style="height:24px;margin-top:4px">${sg.map(s => `<span style="left:${(s[1] * 100).toFixed(2)}%;width:${((s[2] - s[1]) * 100).toFixed(2)}%;background:${SEGC[s[0]]}"></span>`).join('')}<i class="frost" style="left:${lf.toFixed(2)}%"></i><i class="frost" style="left:${ff.toFixed(2)}%"></i></div>
  <div class="legend" style="margin-top:8px"><span><i style="background:var(--lilac)"></i>Indoors</span><span><i style="background:var(--leaf)"></i>Growing</span><span><i style="background:var(--gold)"></i>Picking</span></div>
  ${kd.length ? `<ul class="dates">${kd.map(([d, t]) => `<li><b>${fmt(d)}</b><span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
  ${p.perennial || c.per ? '' : `<div class="row" style="align-items:center;margin-top:8px"><span style="flex:0 0 auto;font-weight:800">Move dates</span><button class="btn small" data-act="shift" data-d="-7">1 week earlier</button><button class="btn small" data-act="shift" data-d="7">1 week later</button></div>${N(p.shift) ? `<p class="note">Shifted ${Math.abs(N(p.shift) / 7)} week${Math.abs(N(p.shift)) === 7 ? '' : 's'} ${N(p.shift) < 0 ? 'earlier' : 'later'} than usual.</p>` : ''}`}</section>
  ${hardyNote(c) ? `<p class="idea-l" style="margin:12px 16px 0">${esc(hardyNote(c))}</p>` : ''}
  ${mini}
  <section class="card" style="margin:12px 16px 0"><label class="field">Notes<textarea class="input" data-pf="notes" style="min-height:60px">${esc(p.notes || '')}</textarea></label><label class="field" style="margin-top:8px">How many plants (optional)<input type="number" min="1" data-pf="qty" value="${esc(p.qty || '')}"></label></section>
  <div class="actions" style="padding:12px 16px"><button class="btn danger" data-act="delplant">${UI.confirm === 'delplant' ? 'Tap again to remove' : 'Remove from ' + esc(b ? b.name : 'plan')}</button></div></div></div>`;
}
function cropOv(k) {
  const c = cropByKey(k); if (!c) return '';
  const L = md(UI.year, sett().lastFrost), F = md(UI.year, sett().firstFrost);
  const mine = myVarieties(c.k), chosen = UI.cropVar || '';
  const dates = [];
  if (c.per) dates.push(['', 'Perennial: plant once, it comes back every year']);
  else { if (c.i != null) dates.push([fmt(addD(L, c.i * 7)), 'Start seeds indoors']); if (c.t != null) dates.push([fmt(addD(L, c.t * 7)), 'Plant out']); if (c.s != null) dates.push([fmt(addD(L, c.s * 7)), 'Sow outside']); if (c.sf != null) dates.push([fmt(addD(F, c.sf * 7)), 'Plant in fall']); dates.push(['', `About ${c.d} days to first harvest`]); }
  return `<div class="ov" role="dialog" aria-label="${esc(c.n)}"><div class="wrap"><div class="ovhead">${backBtn('Back to plants')}<span class="mute" style="font-weight:700">${esc(c.cat)}</span></div>
  <div style="display:flex;align-items:center;gap:14px;padding:0 18px 12px"><div class="ico" style="width:100px;height:100px;border-radius:24px;background:${tint(c.c2, 28)}">${icon(c, 88)}</div><div><h1 style="font-size:32px">${esc(c.n)}</h1><span class="pchip" style="--c:${c.c2};padding:3px 10px;margin-top:6px">${esc(FAMILY[c.f] || 'Plant')}</span></div></div>
  <section class="card" style="margin:0 16px"><h2 style="font-size:19px">${esc(UI.year)} timing</h2><ul class="dates">${dates.map(([d, t]) => `<li><b>${d}</b><span>${esc(t)}</span></li>`).join('')}</ul><p class="note" style="margin:8px 0 0">${perText(c)} · ${c.sp >= 36 ? Math.round(c.sp / 12) + ' ft' : c.sp + ' in'} apart. Follow the seed packet when it differs.</p>${hardyNote(c) ? `<p class="idea-l" style="margin-top:8px">${esc(hardyNote(c))}</p>` : ''}</section>
  ${seedsOf(c.k).length ? `<section class="card" style="margin:12px 16px 0"><h2 style="font-size:19px;margin-bottom:6px">Your seeds</h2>${seedsOf(c.k).map(sd => `<div class="impprev"><div style="flex:1;min-width:0"><b>${isAtom(sd) ? '<span class="atom">☢</span>' : ''}${esc(sd.variety || 'No variety listed')}</b>${badges(sd)}<span class="note" style="display:block">${esc(seedLine(sd) || 'No details')}</span></div><button class="btn small" data-act="delseed" data-id="${esc(sd.id)}" aria-label="Remove ${esc(sd.variety || 'this seed')}">${UI.confirm === 'delseed:' + sd.id ? 'Remove?' : '✕'}</button></div>`).join('')}</section>` : ''}
  <section class="card" style="margin:12px 16px 0"><h2 style="font-size:19px;margin-bottom:8px">Varieties</h2>
  ${mine.length ? `<p class="note" style="margin:0 0 6px;font-weight:700">Yours</p><div class="vwrap" style="margin-bottom:10px">${mine.map(v => `<button class="vchip" aria-pressed="${chosen === v}" data-act="cropvar" data-v="${esc(v)}">${vlab(c.k, v)}</button>`).join('')}</div>` : ''}
  ${c.v.filter(v => !mine.some(m => m.toLowerCase() === v.toLowerCase())).length ? `<p class="note" style="margin:0 0 6px;font-weight:700">Popular</p><div class="vwrap">${c.v.filter(v => !mine.some(m => m.toLowerCase() === v.toLowerCase())).map(v => `<button class="vchip" aria-pressed="${chosen === v}" data-act="cropvar" data-v="${esc(v)}">${esc(v)}</button>`).join('')}</div>` : ''}
  <div class="row" style="margin-top:10px"><input class="input" id="cvIn" placeholder="Add your own variety" style="flex:3 1 160px"><button class="btn green" data-act="addvar" style="flex:1 1 80px">Add</button></div></section>
  <div class="actions" style="padding:12px 16px"><button class="btn primary" data-act="plantin">Plant ${chosen ? '‘' + esc(chosen) + '’' : 'it'} in a bed…</button></div>
  ${c.custom ? `<div class="actions" style="padding:0 16px"><button class="btn danger" data-act="delcrop">${UI.confirm === 'delcrop' ? 'Tap again to delete this plant' : 'Delete this plant'}</button></div>` : ''}</div></div>`;
}

/* ---------------- bottom sheets ---------------- */
function bsWrap(inner, label) { return `<div class="scrim" data-act="bsclose"></div><div class="bs" role="dialog" aria-label="${esc(label)}"><div class="wrap"><div class="grab-h"></div>${inner}</div></div>`; }
function addMenuBS() {
  const big = [['raised', 'Raised bed'], ['ground', 'In-ground bed'], ['movable', 'Movable bed'], ['bag', 'Grow bag'], ['pot', 'Pot']];
  const other = ['trellis', 'paving', 'hedge', 'tree', 'fence', 'building', 'carport', 'pond', 'firepit', 'door', 'landmark', 'zone', 'area'];
  return bsWrap(`<h2 style="font-size:22px;margin-bottom:10px">Add to the map</h2><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${big.map(([k, l]) => `<button class="btn${k === 'raised' ? ' primary' : ''}" data-act="add" data-k="${k}">${l}</button>`).join('')}</div>
  <h3 style="font-size:16px;margin:16px 0 8px" class="mute">Other map items</h3><div class="vwrap">${other.map(k => `<button class="vchip" data-act="add" data-k="${k}">${FKIND[k]}</button>`).join('')}</div>`, 'Add to the map');
}
function pickerBS() {
  const P = UI.pick;
  if (P.step === 'var') {
    const c = cropByKey(P.k), vars = uniqV([...myVarieties(c.k), ...c.v]), b = bedOf(P.bedId);
    return bsWrap(`<div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><button class="back" data-act="pickback" aria-label="Back to plant list"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>${icon(c, 44)}<div><h2 style="font-size:22px">${esc(c.n)}</h2><p class="sub">Which variety? You can change it later.</p></div></div>
    <div class="vwrap">${['', ...vars].map(v => `<button class="vchip" aria-pressed="${(P.v || '') === v}" data-act="pickvar" data-v="${esc(v)}">${v ? vlab(c.k, v) : 'Not specific'}</button>`).join('')}</div>
    <input class="input" id="pvIn" placeholder="Or type a variety" value="${esc(P.custom || '')}" style="margin-top:10px">
    <button class="btn primary" data-act="pickadd" style="width:100%;margin-top:12px">Add to ${esc(b ? b.name : 'bed')}</button>`, 'Choose a variety');
  }
  return bsWrap(`<h2 style="font-size:22px">Add a plant</h2><input class="input" id="pkq" type="search" placeholder="Search plants or varieties" value="${esc(P.q || '')}" style="margin-top:8px" aria-label="Search plants">
  <div class="chips" style="padding:8px 0">${catChips(P.cat || 'All', 'pickcat')}</div>${filterBar('pick')}<div id="pklist" style="margin:0 -16px">${cropListHTML('pick', 'pickcrop')}</div>
  <button class="btn" data-act="newcrop" style="width:100%;margin-top:12px">Not listed? Add your own plant</button>`, 'Add a plant');
}
function bedPickBS() {
  const c = UI.ov && UI.ov.t === 'crop' ? cropByKey(UI.ov.k) : null;
  const rows = S.beds.filter(b => !inYear(b.id, UI.year).some(p => p.perennial && cropOf(p).cat === 'Fruit')).map(b => {
    if (!c) return { b, s: 0, t: sizeText(b) };
    if (inYear(b.id, UI.year).some(p => cropOf(p).k === c.k)) return { b, s: -1, t: 'Already growing here', dim: 1 };
    const f = cropFit(c, bedCtx(b));
    if (!f) return { b, s: 0, t: sizeText(b) };
    if (f.no) return { b, s: -5, t: 'Not ideal: ' + f.no, bad: 1 };
    return { b, s: f.s, t: f.why.join(' · ') || sizeText(b) };
  });
  if (c) rows.sort((a, z) => z.s - a.s);
  const best = c && rows[0] && rows[0].s > 1 ? rows[0].b.id : null;
  return bsWrap(`<h2 style="font-size:22px;margin-bottom:4px">${c ? 'Where should ' + esc(lc(nm(c))) + ' go?' : 'Plant in which bed?'}</h2>${c ? '<p class="note" style="margin:0 0 8px">Best fits first, based on sun, neighbors and what grew there before.</p>' : ''}<div class="list" style="padding:0">${rows.map(r => `<button class="lrow" data-act="intobed" data-id="${esc(r.b.id)}"${r.dim ? ' style="opacity:.6"' : ''}><span class="ico" style="width:36px;height:36px;background:${isRound(r.b) ? 'var(--bag)' : 'var(--bed)'};border-radius:${isRound(r.b) ? '50%' : '8px'}"></span><span style="flex:1;min-width:0"><span class="nm">${esc(r.b.name)}${r.b.id === best ? ' <span class="pchip" style="--c:var(--leaf);padding:1px 8px;font-size:13px">Best fit</span>' : ''}</span><span class="ds"${r.bad ? ' style="color:var(--warn)"' : ''}>${esc(r.t)}</span></span></button>`).join('')}</div>`, 'Choose a bed');
}
function newCropBS() {
  return bsWrap(`<h2 style="font-size:22px;margin-bottom:8px">Add your own plant</h2>
  <label class="field">Name<input id="ncName" placeholder="e.g. Grandma's pole bean"></label>
  <label class="field" style="margin-top:8px">Category<select id="ncCat">${CAT_ORDER.map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
  <label class="field" style="margin-top:8px">Grows like (copies its timing)<select id="ncLike"><option value="">Nothing similar</option>${CROPS.map(c => `<option value="${c.k}">${esc(c.n)}</option>`).join('')}</select></label>
  <div class="row" style="margin-top:8px"><label class="field">Days to harvest<input id="ncD" type="number" min="1" placeholder="—"></label><label class="field">Spacing (in)<input id="ncSp" type="number" min="1" placeholder="—"></label></div>
  <label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" id="ncPer" style="width:22px;height:22px"> Comes back every year</label>
  <button class="btn primary" data-act="savecrop" style="width:100%;margin-top:6px">Save plant</button>`, 'Add your own plant');
}


/* ---------------- suggestions ---------------- */
const SETOF = s => new Set(s.trim().split(/\s+/));
const G_BRASS = 'kale collards broccoli broccoliraab cauliflower cabbage napa brussels kohlrabi', G_SQ = 'zucchini summersquash wsquash pumpkin',
  G_BEAN = 'bushbean polebean drybean runnerbean limabean cowpea edamame', G_ALL = 'onion garlic leek shallot chives scallion', G_TREE = 'apple pear peach cherry plum fig';
const SHADEOK = SETOF('lettuce spinach chard arugula mustardgreens mizuna tatsoi komatsuna bokchoy endive radicchio sorrel orach mache claytonia kale collards broccoliraab radish turnip beet pea parsley cilantro chervil mint lemonbalm chives scallion shiso celery');
const FULLSUN = new Set([...CROPS.filter(c => ['Fruiting veg', 'Squash & melons', 'Fruit'].includes(c.cat)).map(c => c.k),
  ...'sweetpotato peanut yacon sunchoke bushbean polebean drybean runnerbean limabean edamame cowpea chickpea lentil basil rosemary lavender thyme oregano sage lemongrass stevia sunflower zinnia cosmos marigold amaranth'.split(' ')]);
const CLIMB = SETOF('polebean runnerbean limabean cowpea pea sweetpea cucumber cucamelon melon gourd luffa malabar tomato grape blackberry');
const SPRAWL = SETOF('zucchini summersquash wsquash pumpkin watermelon melon gourd luffa sweetpotato cucumber');
const SPREADS = SETOF('chineselantern mint lemonbalm horseradish sunchoke raspberry blackberry catnip oregano');
const BEE = SETOF('milkweed beebalm phacelia wildflower poppy buckwheat clover borage lavender zinnia cosmos sunflower calendula chamomile catnip oregano thyme dill marigold nasturtium');
const GUARD = SETOF('nasturtium marigold calendula basil dill chives garlic borage');
const NEEDBEE = c => c.f === 'cuc' || ['Fruit'].includes(c.cat) || ['eggplant', 'pepper', 'hotpepper', 'tomatillo', 'strawberry'].includes(c.k);
const COMMON = SETOF('tomato pepper basil lettuce cucumber zucchini bushbean polebean pea carrot radish spinach kale onion garlic marigold nasturtium dill parsley cilantro chives beet chard zinnia borage');
const FALLOK = SETOF('kale collards spinach lettuce arugula radish turnip bokchoy tatsoi mizuna mache claytonia broccoliraab kohlrabi beet mustardgreens cilantro chard pea garlic shallot');
const EARLY = SETOF('radish arugula spinach lettuce pea mizuna tatsoi mache scallion mustardgreens bokchoy kohlrabi turnip');
const MINGAL0 = { 'Leafy greens': 2, Herbs: 2, 'Cabbage family': 5, 'Roots & tubers': 5, 'Onion family': 2, 'Beans & peas': 3, 'Fruiting veg': 5, 'Squash & melons': 15, Fruit: 15, Flowers: 2 };
const MINGAL = { lotus: 20, milkweed: 5, wheat: 10, clover: 2, buckwheat: 5, oats: 10, winterrye: 10, tomato: 10, tomatillo: 10, corn: 15, popcorn: 15, cucamelon: 3, okra: 7, pepper: 3, hotpepper: 3, zucchini: 10, summersquash: 10, pumpkin: 25, watermelon: 20, melon: 10,
  radish: 1, lettuce: 1, spinach: 1, arugula: 1, mizuna: 1, tatsoi: 1, mache: 1, claytonia: 1, kale: 3, collards: 5, chard: 3, malabar: 3, amaranth: 3, brussels: 7, horseradish: 7,
  carrot: 3, beet: 3, potato: 10, sweetpotato: 10, ginger: 3, yacon: 15, sunchoke: 15, celeriac: 3, leek: 3, polebean: 5, drybean: 5, runnerbean: 7, fava: 5, basil: 1, parsley: 1,
  cilantro: 1, chives: 1, thyme: 1, rosemary: 5, lavender: 5, sage: 3, lemongrass: 5, fennel: 3, celery: 3, sunflower: 5, strawberry: 2, blueberry: 15, fig: 15, raspberry: 10,
  blackberry: 10, apple: 25, pear: 25, peach: 25, cherry: 25, plum: 25, rhubarb: 15, asparagus: 999, artichoke: 15, sweetpea: 3 };
const minGal = c => MINGAL[c.k] ?? MINGAL0[c.cat] ?? 5;
const PAIRS = (a, b) => a.split(' ').flatMap(x => b.split(' ').map(y => [x, y]));
const GOOD = [
  ...PAIRS('tomato', 'basil carrot parsley marigold borage nasturtium onion garlic chives lettuce celery asparagus'),
  ...PAIRS('pepper hotpepper', 'basil onion carrot marigold oregano'),
  ...PAIRS('eggplant', 'bushbean marigold thyme'), ...PAIRS('okra', 'pepper eggplant'),
  ...PAIRS('cucumber', 'dill nasturtium bushbean polebean pea radish sunflower marigold lettuce corn'),
  ...PAIRS(G_SQ, 'nasturtium borage corn polebean marigold radish'), ...PAIRS('melon watermelon', 'nasturtium marigold radish borage'),
  ...PAIRS('corn popcorn', 'polebean runnerbean wsquash pumpkin zucchini cucumber sunflower pea'),
  ...PAIRS(G_BEAN, 'carrot rosemary marigold savory'), ...PAIRS('bushbean', 'potato strawberry beet'),
  ...PAIRS('pea', 'carrot radish spinach lettuce turnip mint'),
  ...PAIRS('lettuce', 'radish carrot chives strawberry beet scallion'), ...PAIRS('spinach', 'strawberry radish'),
  ...PAIRS(G_BRASS, 'dill onion garlic nasturtium thyme sage rosemary chamomile beet celery mint'),
  ...PAIRS('carrot', 'onion leek chives rosemary sage radish'), ...PAIRS('beet', 'onion garlic'),
  ...PAIRS('onion garlic leek shallot', 'strawberry chamomile'), ...PAIRS('potato', 'marigold horseradish'),
  ...PAIRS('strawberry', 'borage thyme chives'), ...PAIRS('dill', 'lettuce onion'), ...PAIRS('chard', 'onion bushbean'),
  ...PAIRS(G_TREE, 'chives nasturtium calendula garlic'), ...PAIRS('grape', 'chives oregano'), ...PAIRS('asparagus', 'parsley basil'),
];
const BAD = [
  ...PAIRS('tomato', 'potato corn popcorn fennel kohlrabi'), ...PAIRS('potato', 'cucumber zucchini summersquash wsquash pumpkin sunflower raspberry watermelon'),
  ...PAIRS('dill', 'carrot tomato'), ...PAIRS('sunflower', 'polebean'), ...PAIRS('strawberry', G_BRASS), ...PAIRS('asparagus', G_ALL),
  ...PAIRS('polebean runnerbean', 'beet'), ...PAIRS('cucumber', 'sage'),
];
const pairKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
const GOODS = new Set(GOOD.map(p => pairKey(...p))), BADS = new Set(BAD.map(p => pairKey(...p)));
const isGood = (a, b) => GOODS.has(pairKey(a.k, b.k));
const isBad = (a, b) => a.k !== b.k && (BADS.has(pairKey(a.k, b.k)) || (a.f === 'leg' && b.f === 'all') || (a.f === 'all' && b.f === 'leg'));
const AFTER = { leg: ['bra', 'sol', 'cuc'], sol: ['leg', 'all', 'ama', 'ast'], bra: ['api', 'all', 'leg'], cuc: ['leg', 'bra'], api: ['leg'], all: ['leg'], ama: ['leg'], ast: ['leg', 'bra'] };
const ROTFAM = SETOF('sol cuc bra all api');
const SUNTXT = { full: 'Full sun', part: 'Part sun', shade: 'Shade' };
const rectOf = o => ({ x: N(o.x), y: N(o.y), w: N(o.w), h: N(o.h) });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const gapBetween = (a, b) => Math.hypot(Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w)), Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h)));
const potGal = b => b.type === 'bag' ? N(b.gal, 5) : b.type === 'pot' ? Math.max(1, Math.round(.0034 * (N(b.w) * 12) ** 3)) : b.type === 'movable' ? Math.round(N(b.w) * N(b.h) * .75 * 7.48) : 999;
const lc = s => s.charAt(0).toLowerCase() + s.slice(1);
const nm = c => c.n.replace(/\s*\(.*\)$/, '');

/* what a bed's surroundings look like this season */
function bedCtx(b) {
  const Y = yard(), y = +UI.year, R = rectOf(b), cx = R.x + R.w / 2, cy = R.y + R.h / 2;
  const here = inYear(b.id, y).map(p => ({ ...cropOf(p), p }));
  const z = zoneAt(cx, cy), tree = Y.features.find(f => f.kind === 'tree' && Math.hypot(N(f.x) - cx, N(f.y) - cy) < N(f.r, 5));
  const sun = tree ? 'shade' : z ? z.sun : '';
  const trel = Y.features.some(f => f.kind === 'trellis' && overlap(R, rectOf(f)));
  const door = Y.features.find(f => f.kind === 'door' && Math.hypot(N(f.x) - cx, N(f.y) - cy) < 12);
  const cont = !isBed(b) || b.type === 'movable', gal = potGal(b), narrow = isBed(b) && Math.min(R.w, R.h) <= 2.5;
  const past = isRound(b) ? [] : S.plantings.filter(p => p.bedId === b.id && !p.perennial && (y - p.year === 1 || y - p.year === 2));
  const pastFam = new Set(past.map(p => cropOf(p).f).filter(f => ROTFAM.has(f)));
  const lastY = [...new Set(S.plantings.filter(p => p.bedId === b.id && !p.perennial && y - p.year === 1).map(p => cropOf(p).f))];
  const near = S.beds.filter(o => o.id !== b.id && gapBetween(R, rectOf(o)) <= 3);
  const nearP = near.flatMap(o => inYear(o.id, y).map(p => ({ ...cropOf(p), bed: o.name })));
  return { b, R, here, z, tree, sun, trel, door, cont, gal, narrow, past, pastFam, lastY, near, nearP };
}
/* how well a plant suits a bed: score, reasons, or why not */
function cropFit(c, X) {
  let s = 0; const why = [];
  if (X.here.some(r => r.k === c.k)) return null;
  if (c.per) { if (!(isRound(X.b) && (c.cat === 'Herbs' || c.k === 'strawberry'))) return null; s += 1; why.push('comes back every year'); }
  if (X.sun === 'shade') { if (SHADEOK.has(c.k)) { s += 2; why.push('handles shade'); } else if (FULLSUN.has(c.k)) return { no: 'needs more sun' }; else s -= 1; }
  else if (X.sun === 'part') { if (FULLSUN.has(c.k)) { s -= 1; why.push('may yield less in part sun'); } else if (SHADEOK.has(c.k)) { s += 1; why.push('happy in part sun'); } }
  else if (X.sun === 'full' && FULLSUN.has(c.k)) { s += 1; why.push('loves full sun'); }
  if (X.trel && CLIMB.has(c.k)) { s += 2; why.push('climbs the trellis'); }
  if (X.door && ['basil', 'parsley', 'cilantro', 'dill', 'chives', 'thyme', 'mint', 'rosemary', 'scallion'].includes(c.k)) { s += 2; why.push('handy to snip by the door'); }
  if (isRound(X.b)) { if (minGal(c) > X.gal) return { no: `needs ${minGal(c) >= 999 ? 'the ground' : minGal(c) + '+ gal'}` }; s += 1; if (SPREADS.has(c.k)) { s += 1; why.push('a pot keeps it from spreading'); } }
  else if (X.b.type === 'movable' && minGal(c) > X.gal) return { no: 'too big for this bed' };
  if (!isRound(X.b) && SPREADS.has(c.k)) s -= 2;
  if (X.narrow && SPRAWL.has(c.k) && !CLIMB.has(c.k)) s -= 3;
  if (X.narrow && SPRAWL.has(c.k) && CLIMB.has(c.k) && !X.trel) { s -= 1; why.push('needs training up'); }
  if (X.pastFam.has(c.f)) return { no: `${lc(FAMILY[c.f] || 'same family')} grew here recently` };
  for (const lf of X.lastY) if ((AFTER[lf] || []).includes(c.f)) { s += 1; why.push(`good after last year’s ${lc(FAMILY[lf] || '')}`); break; }
  const goodW = new Map(); let clash = null;
  for (const r of X.here) { if (isGood(c, r)) { if (!goodW.has(nm(r))) s += 2; goodW.set(nm(r), ''); } if (isBad(c, r)) clash = clash || nm(r); }
  for (const r of X.nearP) { if (isGood(c, r)) { if (!goodW.has(nm(r))) { s += 1; goodW.set(nm(r), r.bed); } } if (isBad(c, r)) clash = clash || `${nm(r)} in ${r.bed}`; }
  if (c.k === 'fennel' && X.here.length) clash = clash || 'most plants';
  if (clash) return { no: `doesn’t mix with ${lc(clash)}` };
  if (goodW.size) why.push('good with ' + [...goodW].slice(0, 2).map(([n, bd]) => lc(n) + (bd ? ' in ' + bd : '')).join(' and '));
  if (X.here.some(r => r.cat === 'Fruiting veg' || r.f === 'cuc') && (BEE.has(c.k) || GUARD.has(c.k)) && !X.here.some(r => BEE.has(r.k) || GUARD.has(r.k))) { s += 1; why.push(BEE.has(c.k) ? 'brings in bees' : 'helps keep pests off'); }
  const mine = myVarieties(c.k); if (mine.length) { s += 1; why.push(`you have ‘${mine[0]}’`); }
  if (COMMON.has(c.k)) s += .4;
  return { s, why: [...new Set(why)], good: goodW.size > 0 };
}
function bedIdeas(b) {
  const X = bedCtx(b), y = +UI.year, notes = [];
  const per = X.here.find(r => r.per && r.cat === 'Fruit');
  if (per) {
    notes.push({ t: `${nm(per)} lives here every year. Low plants around the base can help: chives and garlic for pests, nasturtium and calendula for bees.` });
    const out = ['chives', 'nasturtium', 'calendula', 'garlic'].filter(k => !X.here.some(r => r.k === k)).map(k => ({ c: CROP[k], s: 1, why: ['good under fruit trees'] }));
    return { X, notes, crops: out };
  }
  if (X.tree) notes.push({ t: `Under the ${X.tree.label || 'tree'}: shade and root competition, so leafy greens do best.` });
  else notes.push({ t: X.z ? `Light here: ${lc(SUNTXT[X.z.sun] || 'full sun')}.` : 'No sun area marked here, so light isn’t factored in.' });
  if (X.trel) notes.push({ t: 'Has a trellis, so climbers make the most of it.' });
  if (isRound(b)) notes.push({ t: `Holds about ${X.gal} gallons of soil.` });
  else if (X.narrow) notes.push({ t: `Only ${ftin(Math.min(X.R.w, X.R.h))} wide, so squash and melons would spill out unless trained up.` });
  if (X.past.length) notes.push({ t: `Recently here: ${[...new Set(X.past.map(p => `${nm(cropOf(p))} (${p.year})`))].join(', ')}. Those families are skipped below.` });
  if (X.near.length) notes.push({ t: `Within 3 ft: ${X.near.map(o => o.name).join(', ')}.` });
  const seen = new Set();
  for (const a of X.here) {
    for (const n of X.here.concat(X.nearP)) { if (a === n) continue; const k = pairKey(a.k, n.k) + (n.bed || ''); if (seen.has(k)) continue; seen.add(k);
      if (isBad(a, n)) notes.push({ bad: 1, t: `${nm(a)} and ${lc(nm(n))}${n.bed ? ` (in ${n.bed})` : ''} don’t grow well together.` });
      else if (isGood(a, n) && !n.bed) notes.push({ good: 1, t: `${nm(a)} and ${lc(nm(n))} are good partners.` }); }
    if (!isRound(b) && SPREADS.has(a.k)) notes.push({ bad: 1, t: `${nm(a)} spreads by its roots and can take over a bed. A pot keeps it in check.` });
    if (X.sun === 'shade' && FULLSUN.has(a.k)) notes.push({ bad: 1, t: `${nm(a)} wants full sun; it will struggle here.` });
    if (isRound(b) && minGal(a) > X.gal && minGal(a) < 999) notes.push({ bad: 1, t: `${nm(a)} does best with ${minGal(a)}+ gallons.` });
  }
  /* timing gaps: room before or after what's planned */
  const ann = inYear(b.id, y).filter(p => !p.perennial && +p.year === y).map(p => ({ p, P: plan(p) }));
  if (ann.length && !isRound(b)) {
    const L = md(y, sett().lastFrost), first = ann.map(o => o.P.out || o.P.sow).filter(Boolean).sort((a, c) => a - c)[0];
    const end = ann.map(o => o.P.he).filter(Boolean).sort((a, c) => c - a)[0];
    if (first && first > addD(L, 14) && first.getMonth() < 8) {
      const ks = [...EARLY].filter(k => { const c = CROP[k]; if (c.s == null) return false; return addD(addD(L, c.s * 7), c.d) <= first && cropFit(c, { ...X, here: [] }) && !cropFit(c, { ...X, here: [] }).no; }).slice(0, 4);
      if (ks.length) notes.push({ t: `Empty until about ${fmt(first)}: time for a quick spring crop first.`, ks });
    }
    if (end && end < new Date(y, 7, 20)) {
      const ks = [...FALLOK].filter(k => { const f = cropFit(CROP[k], { ...X, here: [], lastY: [...new Set([...X.lastY, ...X.here.map(r => r.f)])], pastFam: new Set([...X.pastFam, ...X.here.map(r => r.f).filter(f => ROTFAM.has(f))]) }); return f && !f.no; }).sort((a, c) => COMMON.has(c) - COMMON.has(a)).slice(0, 4);
      if (ks.length) notes.push({ t: `Free from about ${fmt(end)}: room for a fall crop.`, ks });
    }
  }
  if (isBed(b) && !isRound(b)) { const g = gridOf(b), lay = layoutOf(b.id, y), a = acrossOf(b, lay), used = Object.keys(cellsOf(b, lay, a)).length; if (used && used < g.L * a) notes.push({ t: `${g.L * a - used} of ${g.L * a} squares still free.` }); }
  const out = [];
  for (const c of CROPS) { const f = cropFit(c, X); if (f && !f.no && f.s > 0.5) out.push({ c, ...f }); }
  out.sort((a, c) => c.s - a.s);
  return { X, notes, crops: out.slice(0, 6) };
}
/* neighbours of one square in the planner */
function squareNotes(b, k) {
  const g = gridOf(b), lay = layoutOf(b.id, UI.year, UI.phase), a = acrossOf(b, lay), cells = cellsOf(b, lay, a), pid = cells[k], p = pid && plOf(pid);
  if (!p) return '';
  let pos, row; if (k.includes('~')) [pos, row] = k.split('~').map(Number); else { const [cc, rr] = k.split('-').map(Number); pos = g.horiz ? cc : rr; row = g.horiz ? rr : cc; }
  const me = cropOf(p), good = new Set(), bad = new Set();
  for (let dp = -1; dp <= 1; dp++) for (let dr = -1; dr <= 1; dr++) { if (!dp && !dr) continue; const q = cells[keyOf(g, a, pos + dp, row + dr)], o = q && q !== pid && plOf(q); if (!o) continue; const c = cropOf(o); if (isBad(me, c)) bad.add(nm(c)); else if (isGood(me, c)) good.add(nm(c)); }
  return [...bad].map(n => `<p class="idea-l bad">Next to ${esc(lc(n))}: they don’t grow well together.</p>`).join('') + [...good].map(n => `<p class="idea-l good">Next to ${esc(lc(n))}: good partners.</p>`).join('');
}
function suggRow(o, act, bedId) {
  return `<div class="sugg"><span class="ico" style="width:40px;height:40px;background:${tint(o.c.c2, 25)}">${icon(o.c, 32)}</span><span style="flex:1;min-width:0"><b>${esc(o.c.n)}</b><span class="note" style="display:block">${esc(o.why.join(' · ') || 'a good fit')}</span></span><button class="btn small" data-act="${act}" data-k="${o.c.k}"${bedId ? ` data-bed="${esc(bedId)}"` : ''}>Add</button></div>`;
}
function ideaChips(ks, bedId) { return `<div class="pchips" style="margin-top:6px">${ks.map(k => CROP[k]).filter(Boolean).map(c => `<button class="pchip" style="--c:${c.c2}" data-act="${bedId ? 'suggadd' : 'crop'}" data-k="${c.k}"${bedId ? ` data-bed="${esc(bedId)}"` : ''}>${icon(c, 24)}${esc(c.n)}</button>`).join('')}</div>`; }
function bedIdeasHTML(b) {
  const I = bedIdeas(b);
  return `<section class="ideas"><h3>Ideas for this ${isRound(b) ? 'container' : 'bed'}</h3>${I.notes.map(n => `<div class="idea-l${n.bad ? ' bad' : n.good ? ' good' : ''}">${esc(n.t)}${n.ks ? ideaChips(n.ks, b.id) : ''}</div>`).join('')}
  ${I.crops.length ? `<h4>Would fit well</h4>${I.crops.map(o => suggRow(o, 'suggadd', b.id)).join('')}` : '<p class="note">No strong matches here. Marking sun and shade on the map helps.</p>'}</section>`;
}
/* the whole garden: what's missing */
function gardenIdeas() {
  const y = +UI.year, ps = S.plantings.filter(p => +p.year === y || (p.perennial && +p.year <= y)), cs = ps.map(cropOf);
  const hasK = k => cs.some(c => c.k === k), any = f => cs.some(f), out = [];
  if (!ps.length) return [{ t: 'Nothing planned yet', d: 'Start with a few easy, productive crops.', ks: ['tomato', 'bushbean', 'lettuce', 'zucchini'] }];
  const needBee = cs.filter(NEEDBEE);
  if (needBee.length && !any(c => BEE.has(c.k) && c.cat !== 'Herbs')) out.push({ t: 'Bring in pollinators', d: `${[...new Set(needBee.map(nm))].slice(0, 3).join(', ')} need bees to set fruit. A few flowers tucked into beds or pots make a real difference.`, ks: ['borage', 'zinnia', 'calendula', 'cosmos'] });
  const pesty = cs.filter(c => c.f === 'bra' || c.k === 'tomato' || c.f === 'cuc');
  if (pesty.length && !any(c => ['nasturtium', 'marigold', 'calendula'].includes(c.k))) out.push({ t: 'Add pest helpers', d: `Nasturtiums draw aphids away from ${lc(nm(pesty[0]))}, and marigolds help with whiteflies and soil pests.`, ks: ['nasturtium', 'marigold'] });
  if (!any(c => c.cat === 'Herbs')) { const ks = []; if (any(c => c.f === 'sol')) ks.push('basil', 'cilantro'); if (any(c => c.f === 'cuc' || c.f === 'bra')) ks.push('dill'); ks.push('parsley', 'chives'); out.push({ t: 'No herbs yet', d: 'Herbs are easy, fit in small spaces and many help their neighbors.', ks: [...new Set(ks)].slice(0, 4) }); }
  else if (any(c => c.k === 'tomato') && !hasK('basil')) out.push({ t: 'Basil for the tomatoes', d: 'The classic pairing: grows well beside tomatoes and you’ll use them together.', ks: ['basil'] });
  if (!any(c => c.f === 'leg')) out.push({ t: 'Add beans or peas', d: 'They feed nitrogen back into the soil, which sets up next year’s crops in that bed.', ks: ['bushbean', 'polebean', 'pea'] });
  const P = ps.filter(p => !p.perennial && +p.year === y).map(p => plan(p)), firstH = P.map(q => q.hs).filter(Boolean).sort((a, b) => a - b)[0];
  const perEarly = ps.some(p => { const q = plan(p, y); return q.per && q.hs && q.hs < new Date(y, 5, 1); });
  if (firstH && firstH > new Date(y, 5, 10) && !perEarly) out.push({ t: 'Nothing to pick until ' + fmt(firstH), d: 'Cool-season crops sown in early spring are ready in May, before the summer crops get going.', ks: ['pea', 'radish', 'spinach', 'lettuce'] });
  const fallBeds = S.beds.filter(b => isBed(b) && !isRound(b)).filter(b => { const a = inYear(b.id, y).filter(p => !p.perennial && +p.year === y); if (!a.length) return false; const e = a.map(p => plan(p).he).filter(Boolean).sort((x, z) => z - x)[0]; return e && e < new Date(y, 7, 20); });
  if (fallBeds.length && !ps.some(p => { const c = cropOf(p); return c.sf != null || (FALLOK.has(c.k) && plan(p).sow && plan(p).sow.getMonth() >= 6); })) out.push({ t: 'Fall crops', d: `${fallBeds.slice(0, 3).map(b => b.name).join(', ')} ${fallBeds.length > 1 ? 'are' : 'is'} done by late summer. Kale, spinach and radishes grow into fall; garlic goes in for next year.`, ks: ['kale', 'spinach', 'radish', 'garlic'] });
  const GROUPS = [['Roots & tubers', 'root crops', ['carrot', 'beet']], ['Cabbage family', 'the cabbage family', ['kale', 'broccoli']], ['Onion family', 'onions or garlic', ['onion', 'garlic']]];
  const miss = GROUPS.filter(([cat]) => !any(c => c.cat === cat));
  if (miss.length) out.push({ t: 'A few gaps in variety', d: `Nothing from ${miss.map(m => m[1]).join(', ').replace(/, ([^,]*)$/, ' or $1')} this year. A little of each spreads the harvest and makes rotating easier.`, ks: miss.flatMap(m => m[2]).slice(0, 4) });
  if (!any(c => c.cat === 'Leafy greens')) out.push({ t: 'Salad greens', d: 'Lettuce and greens are quick, take little room and fill gaps between bigger crops.', ks: ['lettuce', 'arugula', 'spinach', 'chard'] });
  const fam = {}; S.beds.filter(b => !isRound(b)).forEach(b => { const f = new Set(inYear(b.id, y).filter(p => !p.perennial).map(p => cropOf(p).f).filter(f => ROTFAM.has(f))); f.forEach(x => fam[x] = (fam[x] || 0) + 1); });
  const nb = S.beds.filter(b => isBed(b) && !isRound(b)).length, top = Object.entries(fam).sort((a, b) => b[1] - a[1])[0];
  if (top && nb >= 3 && top[1] >= Math.max(3, nb * .5)) out.push({ t: `Lots of ${lc(FAMILY[top[0]] || '')}`, d: `It’s in ${top[1]} beds this year, so next year there will be few beds left where it can rotate to.` });
  const unused = S.seeds.filter(s => !s.custom && s.crop && CROP[matchCrop(s.crop) || s.crop]).filter(s => { const k = matchCrop(s.crop) || s.crop; return !ps.some(p => cropOf(p).k === k); });
  if (unused.length) out.push({ t: 'Seeds you have but haven’t planted', d: unused.slice(0, 4).map(s => { const n = CROP[matchCrop(s.crop) || s.crop].n; return s.variety && s.variety.toLowerCase() !== n.toLowerCase() && s.variety.toLowerCase() !== String(s.crop).toLowerCase() ? `${n} ‘${s.variety}’` : n; }).join(', '), ks: [...new Set(unused.map(s => matchCrop(s.crop) || s.crop))].slice(0, 4) });
  return out;
}
function gardenIdeasHTML() {
  const I = gardenIdeas();
  if (!I.length) return `<section class="ideas"><h3>Round out the garden</h3><p class="note">The ${UI.year} plan already covers the basics: pollinators, herbs, legumes and a spread of harvests.</p></section>`;
  return `<section class="ideas"><h3>Round out the garden</h3>${I.map(i => `<div class="idea"><h4>${esc(i.t)}</h4><p>${esc(i.d)}</p>${i.ks ? ideaChips(i.ks) : ''}</div>`).join('')}<p class="note">Tap a plant to see where it would fit best.</p></section>`;
}


/* ---------------- zone ---------------- */
const ZONES = { '5a': ['05-15', '09-30'], '5b': ['05-10', '10-05'], '6a': ['05-01', '10-15'], '6b': ['04-25', '10-20'], '7a': ['04-15', '10-30'], '7b': ['04-08', '11-05'],
  '8a': ['03-28', '11-15'], '8b': ['03-20', '11-22'], '9a': ['02-28', '12-01'], '9b': ['02-15', '12-10'] };
const zone = () => sett().zone || '7b';
const zoneN = z => parseInt(z, 10) + (/b$/.test(z) ? .5 : 0);
const HARDY = { chineselantern: 3, milkweed: 3, beebalm: 4, marshmallow: 3, lotus: 6, fig: 8, rosemary: 8, lemongrass: 10, ginger: 8, stevia: 9, yacon: 9, lavender: 5, sage: 5, thyme: 5, oregano: 5, tarragon: 4, mint: 4, lemonbalm: 4, chives: 3,
  catnip: 4, sorrel: 4, horseradish: 3, sunchoke: 3, strawberry: 4, raspberry: 4, blackberry: 5, blueberry: 4, grape: 5, apple: 4, pear: 4, peach: 5, cherry: 5, plum: 4, rhubarb: 3, asparagus: 3 };
function hardyNote(c) {
  const H = HARDY[c.k]; if (!H || zoneN(zone()) >= H) return '';
  return c.per ? `${nm(c)} is only reliably hardy to zone ${H}. In zone ${zone()}, mulch it deeply or wrap it for winter${c.k === 'fig' ? ', or pick a cold-hardy variety like Chicago Hardy' : ''}. In a pot, move it into a garage or shed once it goes dormant.`
    : `${nm(c)} is a perennial in warmer places. In zone ${zone()}, grow it as an annual or bring it indoors for winter.`;
}

/* ---------------- seed list import (CSV / Excel) ---------------- */
const IMPF = [['', 'Skip this column'], ['crop', 'Plant'], ['variety', 'Variety'], ['dtm', 'Days to harvest'], ['sp', 'Spacing (inches)'], ['indoor', 'Weeks indoors before frost'],
  ['out', 'Plant out (wks after frost)'], ['source', 'Source / company'], ['year', 'Year'], ['qty', 'Amount'], ['notes', 'Notes'], ['tag', 'Tag (shown as a badge)']];
const IMPG = [['crop', /^(crop|plant|type|vegetable|veg|kind|species|common|category|family)\b|plant\s*(type|name)/], ['variety', /(variet|cultivar|strain|^name$|seed\s*name)/],
  ['dtm', /(days|dtm|matur|to\s*harvest)/], ['sp', /(spac|apart|distance)/], ['indoor', /(indoor|inside|start\s*seed|weeks\s*before)/], ['out', /(transplant|plant\s*out|outdoor|direct\s*sow|weeks\s*after)/],
  ['source', /(source|company|seller|vendor|brand|supplier|from|store)/], ['year', /(year|packed|bought|purchas|^date|pack\s*date)/], ['qty', /(qty|quantit|amount|count|packet|how\s*many|#)/],
  ['notes', /(note|comment|descr|colou?r|size|taste|flavou?r|height|sun|habit|use|type)/]];
function guessField(h, used) { h = String(h || '').toLowerCase().trim(); if (!h) return ''; for (const [f, re] of IMPG) if (re.test(h) && (f === 'notes' || !used.has(f))) return f; return ''; }
function parseCSV(t) {
  t = t.replace(/^﻿/, ''); const first = t.split(/\r?\n/)[0] || '';
  const del = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === del) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch; }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function unzip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf); let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('zip');
  const n = dv.getUint16(e + 10, true), files = {}; let p = dv.getUint32(e + 16, true);
  for (let i = 0; i < n && dv.getUint32(p, true) === 0x02014b50; i++) {
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    files[new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl))] = { m: dv.getUint16(p + 10, true), cs: dv.getUint32(p + 20, true), lo: dv.getUint32(p + 42, true) };
    p += 46 + nl + el + cl; }
  return async name => { const f = files[name.replace(/^\//, '')]; if (!f) return null;
    const st = f.lo + 30 + dv.getUint16(f.lo + 26, true) + dv.getUint16(f.lo + 28, true), data = u8.subarray(st, st + f.cs);
    if (f.m === 0) return new TextDecoder().decode(data);
    return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text(); };
}
const xml = t => new DOMParser().parseFromString(t, 'application/xml');
const tags = (el, n) => [...el.getElementsByTagNameNS('*', n)];
function colIdx(ref) { let n = 0; for (const ch of ref.replace(/\d+/g, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
async function readXlsx(buf) {
  const get = await unzip(buf), wb = await get('xl/workbook.xml'); if (!wb) throw new Error('xlsx');
  const rels = {}; const rx = await get('xl/_rels/workbook.xml.rels');
  if (rx) for (const r of tags(xml(rx), 'Relationship')) rels[r.getAttribute('Id')] = r.getAttribute('Target');
  const ssx = await get('xl/sharedStrings.xml'), ss = ssx ? tags(xml(ssx), 'si').map(si => tags(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')) : [];
  const out = [];
  for (const sh of tags(xml(wb), 'sheet')) {
    const rid = sh.getAttribute('r:id') || [...sh.attributes].find(a => a.localName === 'id')?.value; let tgt = rels[rid]; if (!tgt) continue;
    tgt = tgt.startsWith('/') ? tgt.slice(1) : 'xl/' + tgt.replace(/^\.\//, '');
    const sx = await get(tgt); if (!sx) continue;
    const rows = [];
    for (const r of tags(xml(sx), 'row')) { const row = []; let k = 0;
      for (const c of tags(r, 'c')) { const ref = c.getAttribute('r'); if (ref) k = colIdx(ref); const t = c.getAttribute('t'), v = tags(c, 'v')[0];
        let val = t === 's' ? (ss[+(v && v.textContent)] ?? '') : t === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : t === 'b' ? (v && v.textContent === '1' ? 'TRUE' : 'FALSE') : (v ? v.textContent : '');
        row[k++] = val; }
      rows.push([...row].map(x => x ?? '')); }
    out.push({ name: sh.getAttribute('name') || 'Sheet', rows });
  }
  return out;
}
async function readImportFile(file) {
  const buf = await file.arrayBuffer(), u8 = new Uint8Array(buf.slice(0, 8));
  if (u8[0] === 0xD0 && u8[1] === 0xCF) throw new Error('This is an older Excel (.xls) file. In Excel or Google Sheets, save it as .xlsx or CSV and try again.');
  if (u8[0] === 0x50 && u8[1] === 0x4B) { try { return await readXlsx(buf); } catch (e) { throw new Error('Couldn’t read that file. Save it from Excel or Google Sheets as .xlsx or CSV.'); } }
  return [{ name: file.name.replace(/\.[^.]+$/, ''), rows: parseCSV(new TextDecoder().decode(buf)) }];
}
const clean = rows => rows.map(r => r.map(x => String(x ?? '').trim())).filter(r => r.some(Boolean));
function findCrop(t) {
  const s = deacc(t).toLowerCase().trim().replace(/\s+/g, ' '); if (!s) return null; if (CROP[s]) return { k: s, a: s, exact: 1 };
  const forms = [s, s.replace(/(es|s)$/, ''), s.replace(/s$/, '')]; if (s.includes(',')) { const [x, y] = s.split(/\s*,\s*/); forms.push(`${y} ${x}`, `${y} ${x}`.replace(/s$/, '')); }
  for (const f of forms) for (const [a, k] of ALIAS) if (f === a || f === a.replace(/s$/, '')) return { k, a, exact: 1 };
  for (const [a, k] of ALIAS) if (a.length > 2 && new RegExp('(^|[^a-z])' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?($|[^a-z])').test(s)) return { k, a };
  return null;
}
function num(s, ft) {
  const t = String(s || '').toLowerCase(), m = t.match(/(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?/); if (!m) return '';
  let v = m[2] ? (+m[1] + +m[2]) / 2 : +m[1]; if (ft && /(ft|feet|foot|')/.test(t) && !/in/.test(t)) v *= 12; return Math.round(v);
}
function yearOf(s) { const t = String(s || ''); const m = t.match(/(19|20)\d\d/); if (m) return m[0]; const n = +t; if (n > 20000 && n < 80000) return String(new Date(Date.UTC(1899, 11, 30) + n * 864e5).getUTCFullYear()); return t; }
const seedKey = s => CROP[s.crop] ? s.crop : (matchCrop(s.crop) || matchCrop(s.cropName));
function impSheet() { const I = UI.imp; return I && I.sheets ? I.sheets[I.si] : null; }
function impBody() { const I = UI.imp, sh = impSheet(); if (!sh) return { head: [], body: [] }; const r = clean(sh.rows); return I.head ? { head: r[0] || [], body: r.slice(1) } : { head: [], body: r }; }
function impSetMap() { const I = UI.imp, { head, body } = impBody(), n = Math.max(head.length, ...body.slice(0, 50).map(r => r.length), 0), used = new Set(); I.map = [];
  for (let i = 0; i < n; i++) { const f = I.head ? guessField(head[i], used) : ''; used.add(f); I.map.push(f); }
  if (!I.map.includes('crop') && !I.map.includes('variety') && n) I.map[0] = 'crop';
  I.fix = {}; }
function impRows() {
  const I = UI.imp, { head, body } = impBody(), out = [];
  for (const r of body) {
    const o = { notes: [] };
    I.map.forEach((f, i) => { const v = (r[i] || '').trim(); if (!f || !v) return; if (f === 'notes') o.notes.push(I.map.filter(x => x === 'notes').length > 1 && head[i] ? `${head[i]}: ${v}` : v); else if (o[f]) o[f] += ' ' + v; else o[f] = v; });
    if (!o.crop && !o.variety) continue;
    let k = null, label = o.crop || o.variety, variety = o.variety || '';
    const fc = findCrop(o.crop); let guess = '';
    if (fc) { if (fc.exact) k = fc.k; else guess = fc.k; }
    if (!k && !o.crop) { const fv = findCrop(o.variety); if (fv) { k = fv.k; variety = o.variety.replace(new RegExp(fv.a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 's?', 'i'), '').replace(/^[\s,:\-–()]+|[\s,:\-–()]+$/g, '').replace(/\(\s*\)/g, '').trim(); } }
    if (!k && o.crop && o.variety) { const fv = findCrop(o.variety); if (fv) k = fv.k; }
    if (!k && !guess && variety) { const vb = deacc(variety.replace(/\s*\(.*?\)\s*/g, ' ')).trim().toLowerCase(), lw = deacc(label).toLowerCase().replace(/s$/, '');
      const cand = CROPS.filter(c => c.v.some(x => deacc(x.replace(/\s*\(.*?\)\s*/g, ' ')).trim().toLowerCase() === vb));
      const pick = cand.find(c => (c.n + ' ' + c.a).toLowerCase().includes(lw)) || (cand.length === 1 && !o.crop ? cand[0] : null); if (pick) k = pick.k; }
    if (k && variety) {
      const ex = findCrop(variety);
      if (ex && ex.exact) { if (ex.k === k) variety = ''; else if (CROP[ex.k].f === CROP[k].f) { const keep = CROP[ex.k].v.some(x => x.toLowerCase() === variety.toLowerCase()); k = ex.k; if (!keep) variety = ''; } }
      else { const vb = deacc(variety.replace(/\s*\(.*?\)\s*/g, ' ')).trim().toLowerCase(), inV = c => c.v.some(x => deacc(x.replace(/\s*\(.*?\)\s*/g, ' ')).trim().toLowerCase() === vb);
        if (!inV(CROP[k])) { const alt = CROPS.find(c => c.f === CROP[k].f && c.k !== k && inV(c)); if (alt) k = alt.k; } }
    }
    let heat = '', tag = o.tag || '', notes = o.notes.join(' · ');
    const rawVariety = variety, raw = r.join(' ');
    if (k === 'pepper' || k === 'hotpepper') { const n = shuOf(raw); if (n !== '') { heat = n; k = n >= 2500 ? 'hotpepper' : 'pepper'; notes = stripShu(notes); } else if (k === 'pepper' && variety && matchCrop(variety) === 'hotpepper') k = 'hotpepper'; }
    if (/^(flowers?|mix|seeds?|plants?)$/i.test(variety)) variety = '';
    if (ATOMIC_RE.test(raw)) { const a = atomize(variety); variety = a.v; if (!tag) tag = a.tag; }
    const fx = k ? null : (I.fix[label.toLowerCase()] || guess || null);
    if (fx && fx !== 'own' && fx !== 'skip') k = fx;
    out.push({ guess: !!guess && !k ? '' : guess, k, label, variety: variety === label && !k ? '' : variety, fix: k ? 'crop' : (fx || 'own'), dtm: num(o.dtm), sp: num(o.sp, true), indoor: num(o.indoor), out: num(o.out),
      source: o.source || '', year: o.year ? yearOf(o.year) : '', qty: o.qty || '', notes, heat, tag, rawVariety });
  }
  return out;
}
function runImport() {
  const rows = impRows(); let added = 0, updated = 0, own = 0, skipped = 0; const ownMade = {};
  for (const r of rows) {
    if (r.fix === 'skip') { skipped++; continue; }
    const extra = { dtm: r.dtm, sp: r.sp, indoor: r.indoor, out: r.out, source: r.source, year: r.year, qty: r.qty, notes: r.notes, heat: r.heat, tag: r.tag };
    if (!r.k) {
      const key = r.label.toLowerCase(); let s = ownMade[key] || S.seeds.find(x => x.custom && (x.cropName || '').toLowerCase() === key);
      if (!s) { s = { id: rid(), custom: true, cropName: r.label, variety: r.label, cat: 'Other', like: '', per: false, notes: '' }; S.seeds.push(s); own++; }
      ownMade[key] = s;
      for (const f of ['dtm', 'sp', 'source', 'year']) if (r[f] !== '' && !has(s[f]) && !s[f]) s[f] = r[f];
      const bits = [r.variety && r.variety !== r.label ? r.variety : '', r.notes].filter(Boolean).join(' · '); if (bits && !(s.notes || '').includes(bits)) s.notes = [s.notes, bits].filter(Boolean).join('\n');
      continue;
    }
    const v = (r.variety || '').trim(), rv = (r.rawVariety || '').trim().toLowerCase();
    const ex = S.seeds.find(s => !s.custom && seedKey(s) === r.k && (s.variety || '').toLowerCase() === v.toLowerCase())
      || (rv && rv !== v.toLowerCase() ? S.seeds.find(s => !s.custom && seedKey(s) === r.k && (s.variety || '').toLowerCase() === rv) : null);
    if (ex) { let ch = false; if (ex.variety !== v) { renameVariety(ex, v); ch = true; } for (const f in extra) if (extra[f] !== '' && (ex[f] === undefined || ex[f] === '')) { ex[f] = extra[f]; ch = true; } if (ch) updated++; else skipped++; }
    else { S.seeds.push({ id: rid(), crop: r.k, cropName: CROP[r.k].n, variety: v, ...extra }); added++; }
  }
  return { added, updated, own, skipped };
}
function importOv() {
  const I = UI.imp || {}, sh = impSheet();
  let h = `<div class="ov" role="dialog" aria-label="Import seed list"><div class="wrap"><div class="ovhead">${backBtn('Back')}<div style="flex:1;min-width:0"><h1>Import seeds</h1><p class="sub">${esc(I.name || 'CSV or Excel file')}</p></div></div><div style="display:flex;flex-direction:column;gap:12px;padding:0 16px 24px">`;
  if (I.done) { const d = I.done;
    return h + `<section class="card"><h2 style="font-size:21px">Imported</h2><ul class="dates"><li><b>${d.added}</b><span>new varieties added</span></li><li><b>${d.updated}</b><span>existing ones filled in</span></li>${d.own ? `<li><b>${d.own}</b><span>added as your own plants</span></li>` : ''}${d.skipped ? `<li><b>${d.skipped}</b><span>skipped (already there or chosen to skip)</span></li>` : ''}</ul></section>
    <button class="btn primary" data-act="impmine">See my plants</button><button class="btn" data-act="impagain">Import another sheet</button></div></div></div>`; }
  h += `<section class="card"><p style="margin:0 0 10px;font-size:16px">Pick a CSV or Excel (.xlsx) file of your seeds. Next you’ll choose which column is the plant, which is the variety, and so on.</p><label class="btn${sh ? '' : ' primary'}" style="cursor:pointer;width:100%">${sh ? 'Choose a different file' : 'Choose file'}<input type="file" id="impFile" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label>${I.err ? `<p class="idea-l bad" style="margin-top:8px">${esc(I.err)}</p>` : ''}</section>`;
  if (!sh) return h + '</div></div></div>';
  const { head, body } = impBody();
  if (I.sheets.length > 1) h += `<section class="card"><h2 style="font-size:19px;margin-bottom:8px">Which sheet?</h2><div class="vwrap">${I.sheets.map((s, i) => `<button class="vchip" aria-pressed="${i === I.si}" data-act="impsheet" data-i="${i}">${esc(s.name)} <span class="note">· ${clean(s.rows).length} rows</span></button>`).join('')}</div></section>`;
  h += `<section class="card"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><h2 style="font-size:19px">Columns</h2><span class="note">${body.length} rows</span></div>
  <label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" id="impHead"${I.head ? ' checked' : ''} style="width:22px;height:22px"> First row is column headings</label>
  ${I.map.map((f, i) => { const sample = body.map(r => r[i]).find(Boolean) || ''; return `<div class="impcol"><div style="min-width:0"><b>${esc(I.head && head[i] ? head[i] : 'Column ' + String.fromCharCode(65 + (i % 26)))}</b><span class="note">${esc(sample.slice(0, 40)) || '(empty)'}</span></div><select data-imp-col="${i}" aria-label="Use column for">${IMPF.map(([k, l]) => `<option value="${k}"${f === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`; }).join('')}</section>`;
  if (!I.map.includes('crop') && !I.map.includes('variety')) return h + `<p class="idea-l bad">Set one column to Plant or Variety.</p></div></div></div>`;
  const rows = impRows(), unk = {}; rows.filter(r => r.guess || (!r.k && !CROP[(I.fix[r.label.toLowerCase()] || '')])).forEach(r => unk[r.label] = { n: ((unk[r.label] || {}).n || 0) + 1, g: r.guess });
  const unkList = Object.entries(unk);
  if (unkList.length) h += `<section class="card"><h2 style="font-size:19px">Check these plants</h2><p class="note" style="margin:2px 0 8px">I wasn’t sure about these. Match each one to a plant, add it as your own, or skip it. My best guess is already picked where I had one.</p>
    ${unkList.map(([l, { n, g }]) => { const v = I.fix[l.toLowerCase()] || g || 'own'; return `<div class="impcol"><div style="min-width:0"><b>${esc(l)}</b><span class="note">${n} row${n > 1 ? 's' : ''}</span></div><select data-imp-fix="${esc(l.toLowerCase())}" aria-label="What is ${esc(l)}"><option value="own"${v === 'own' ? ' selected' : ''}>Add as my own plant</option><option value="skip"${v === 'skip' ? ' selected' : ''}>Skip</option><optgroup label="It’s a kind of…">${CROPS.map(c => `<option value="${c.k}"${v === c.k ? ' selected' : ''}>${esc(c.n)}</option>`).join('')}</optgroup></select></div>`; }).join('')}</section>`;
  const go = rows.filter(r => r.fix !== 'skip'), desc = r => [r.heat !== '' && (+r.heat).toLocaleString('en-US') + ' SHU', r.tag, r.dtm && r.dtm + ' days', r.sp && r.sp + ' in apart', r.indoor && 'start ' + r.indoor + ' wk before', r.source, r.year, r.qty, r.notes].filter(Boolean).join(' · ');
  h += `<section class="card"><h2 style="font-size:19px;margin-bottom:6px">Preview</h2>${go.slice(0, 8).map(r => `<div class="impprev">${r.k ? icon(CROP[r.k], 30) : '<span style="width:30px"></span>'}<div style="min-width:0"><b>${esc(r.k ? CROP[r.k].n : r.label)}${r.variety ? ` ‘${esc(r.variety)}’` : ''}</b>${r.k ? '' : ' <span class="note">(your own plant)</span>'}<span class="note" style="display:block">${esc(desc(r))}</span></div></div>`).join('')}${go.length > 8 ? `<p class="note">…and ${go.length - 8} more</p>` : ''}</section>
  <button class="btn primary" data-act="impgo"${go.length ? '' : ' disabled'}>Import ${go.length} row${go.length === 1 ? '' : 's'}</button><p class="note" style="text-align:center">Varieties you already have are filled in, not doubled.</p>`;
  return h + '</div></div></div>';
}
async function onImpFile(f) {
  UI.imp = { name: f.name, head: true, si: 0, map: [], fix: {} };
  try { const sheets = (await readImportFile(f)).filter(s => clean(s.rows).length); if (!sheets.length) throw new Error('That file looks empty.'); UI.imp.sheets = sheets;
    let best = 0, bs = -1; sheets.forEach((sh, i) => { let n = 0; for (const r of clean(sh.rows).slice(0, 80)) for (const v of r) { const f = findCrop(v); if (f && f.exact) n++; } if (n > bs) { bs = n; best = i; } });
    UI.imp.si = best; impSetMap(); }
  catch (e) { UI.imp.err = e.message && e.message.length > 12 ? e.message : 'Couldn’t read that file.'; }
  renderOv();
}
const rads = s => { const m = String(s.variety || '').match(/([\d,.]+)\s*(k)?\s*rads?/i); return m ? parseFloat(m[1].replace(/,/g, '')) * (m[2] ? 1e3 : 1) : (isCtl(s) ? 0 : -1); };
const byHeat = (a, b) => (N(b.heat, -1) - N(a.heat, -1)) || (rads(a) - rads(b));
function seedsOf(k) { return S.seeds.filter(s => !s.custom && seedKey(s) === k).sort(byHeat); }
const ATOMIC_RE = /(atomic|irradiat|gamma ray|united nuclear|\d[\d,.]*\s*k?\s*rads?\b)/i;
function shuOf(t) { const m = String(t || '').match(/([\d,.]+)\s*(k|m)?\s*SHU/i); if (!m) return ''; const mult = !m[2] ? 1 : /k/i.test(m[2]) ? 1e3 : 1e6; return Math.round(parseFloat(m[1].replace(/,/g, '')) * mult); }
const stripShu = t => String(t || '').replace(/([\d,.]+)\s*(k|m)?\s*SHU/ig, '').replace(/^[\s·,;-]+|[\s·,;-]+$/g, '').replace(/\s*·\s*·\s*/g, ' · ');
function atomize(v) { const ctl = /\bcontrol\b/i.test(v) && !/\d\s*k?\s*rads?/i.test(v); return { v: /^atomic\b/i.test(v) ? v : ('Atomic ' + (v || '')).trim(), tag: ctl ? 'Control, not irradiated' : 'Irradiated' }; }
function renameVariety(sd, v) { const old = (sd.variety || '').toLowerCase(), k = seedKey(sd); S.plantings.forEach(p => { if ((p.crop === k || p.seedId === sd.id) && (p.variety || '').toLowerCase() === old && old) p.variety = v; }); sd.variety = v; }
const seedFor = (k, v) => v ? S.seeds.find(s => !s.custom && seedKey(s) === k && (s.variety || '').toLowerCase() === v.toLowerCase()) : null;
const heatCol = n => n < 2500 ? 'var(--leaf)' : n < 30000 ? '#D9A21B' : n < 100000 ? '#E0751F' : n < 500000 ? '#C8322A' : '#8A1F5A';
const shortShu = n => n >= 1e6 ? (Math.round(n / 1e5) / 10) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n);
const isAtom = s => !!(s && s.tag && /irradiat/i.test(s.tag) && !/not irradiat/i.test(s.tag));
const isCtl = s => !!(s && s.tag && /not irradiat/i.test(s.tag));
function badges(s) { if (!s) return ''; let h = ''; if (has(s.heat)) h += `<span class="badge" style="--b:${heatCol(+s.heat)}">${(+s.heat).toLocaleString('en-US')} SHU</span>`;
  if (s.tag) h += `<span class="badge${isAtom(s) ? ' atomic' : isCtl(s) ? ' ctl' : ''}">${isAtom(s) ? '☢ ' : ''}${esc(s.tag)}</span>`; return h; }
function vlab(k, v) { const s = seedFor(k, v); return `${isAtom(s) ? '<span class="atom" aria-label="Irradiated">☢</span>' : ''}${esc(v)}${s && has(s.heat) ? `<span class="vh" style="color:${heatCol(+s.heat)}">${shortShu(+s.heat)}</span>` : ''}`; }
function migrateSeeds() { let ch = false;
  for (const sd of S.seeds) { if (sd.custom) continue; const k = seedKey(sd);
    if ((k === 'pepper' || k === 'hotpepper') && !has(sd.heat)) { const n = shuOf(sd.notes); if (n !== '') { sd.heat = n; sd.notes = stripShu(sd.notes); ch = true; } }
    if (!sd.tag && ATOMIC_RE.test([sd.variety, sd.source, sd.notes].join(' '))) { const a = atomize(sd.variety || ''); renameVariety(sd, a.v); sd.tag = a.tag; ch = true; } }
  return ch; }
function seedLine(s) { return [has(s.dtm) && s.dtm + ' days', has(s.sp) && s.sp + ' in apart', has(s.indoor) && 'start ' + s.indoor + ' wk early', s.source, s.year, s.qty, s.notes].filter(Boolean).join(' · '); }
function linkSeed(p) { const c = cropByKey(p.crop); if (!c || !p.crop) return; const v = (p.variety || '').toLowerCase(); const s = v && S.seeds.find(x => !x.custom && seedKey(x) === p.crop && (x.variety || '').toLowerCase() === v); if (s) p.seedId = s.id; else if (p.seedId && !S.seeds.find(x => x.id === p.seedId && x.custom)) delete p.seedId; }


/* ---------------- plant list filters & sorting ---------------- */
const CHEV = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true" style="color:var(--mute);flex:none"><path d="M9 6l6 6-6 6"/></svg>';
const habitOf = c => CLIMB.has(c.k) ? 'climb' : SPRAWL.has(c.k) ? 'sprawl' : 'upright';
const seasonOf = c => c.per ? 'per' : (c.sf != null || (c.t ?? c.s ?? 99) <= 0) ? 'cool' : 'warm';
const FGROUPS = [['habit', 'Growth', [['climb', 'Vining / climbing'], ['sprawl', 'Sprawling'], ['upright', 'Upright / bushy']]],
  ['life', 'Life cycle', [['annual', 'Annual'], ['per', 'Perennial']]], ['season', 'Season', [['cool', 'Cool season'], ['warm', 'Warm season']]],
  ['light', 'Light', [['shade', 'Handles shade'], ['sun', 'Needs full sun']]]];
const FFLAGS = [['fit', 'Fits here'], ['good', 'Good with neighbors'], ['mine', 'I have seeds'], ['bee', 'Good for bees']];
const SORTS = { fit: 'Best fit', az: 'A–Z by group', fast: 'Fastest harvest', small: 'Least space' };
function listSt(w) { if (w === 'pick') return UI.pick; UI.pl = UI.pl || { f: {}, sort: 'az', open: false }; return UI.pl; }
function cropItems(w) {
  const st = listSt(w), q = w === 'pick' ? (st.q || '') : UI.q, cat = w === 'pick' ? (st.cat || 'All') : UI.cat;
  const b = w === 'pick' && st.bedId ? bedOf(st.bedId) : null, X = b ? bedCtx(b) : null, F = st.f || {};
  const fitOf = c => { if (!X || c.custom) return null; let f = cropFit(c, X); if (!f) { f = { s: 0, why: [] }; if (isRound(X.b) && minGal(c) > X.gal) f.no = minGal(c) >= 999 ? 'needs the ground' : `needs ${minGal(c)}+ gal`; } return f; };
  const qq = deacc(q).trim().toLowerCase(), re = qq ? new RegExp('(^|[^a-z])' + qq.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : null;
  const rel = c => !re ? 1 : re.test(deacc(c.n).toLowerCase()) ? 3 : re.test(deacc(c.a).toLowerCase()) ? 2 : [...c.v, ...myVarieties(c.k)].some(v => re.test(deacc(v).toLowerCase())) ? 1 : 0;
  let items = filteredCrops(q, cat).map(c => ({ c, r: rel(c), fit: fitOf(c) })).filter(it => it.r > 0);
  items = items.filter(({ c, fit }) => (!F.habit || habitOf(c) === F.habit) && (!F.life || (F.life === 'per' ? c.per : !c.per))
    && (!F.season || seasonOf(c) === F.season) && (!F.light || (F.light === 'shade' ? SHADEOK.has(c.k) : FULLSUN.has(c.k)))
    && (!F.fit || !fit || !fit.no) && (!F.good || (fit && fit.good)) && (!F.mine || c.custom || myVarieties(c.k).length || seedsOf(c.k).length) && (!F.bee || BEE.has(c.k)));
  const sort = st.sort || (X ? 'fit' : 'az');
  if (sort === 'fit' && X) items.sort((a, z) => ((a.fit && a.fit.no ? 1 : 0) - (z.fit && z.fit.no ? 1 : 0)) || ((z.fit ? z.fit.s : 0) - (a.fit ? a.fit.s : 0)) || a.c.n.localeCompare(z.c.n));
  else if (sort === 'fast') items.sort((a, z) => (a.c.per ? 9999 : N(a.c.d, 999)) - (z.c.per ? 9999 : N(z.c.d, 999)));
  else if (sort === 'small') items.sort((a, z) => (N(a.c.sp, 12) - N(z.c.sp, 12)) || (minGal(a.c) - minGal(z.c)));
  if (re) items.sort((a, z) => z.r - a.r);
  return { items, X, sort, grouped: !re && (sort === 'az' || (sort === 'fit' && !X)) };
}
function traitTags(c, X) { const t = [], h = habitOf(c); if (h === 'climb') t.push('Climbs'); else if (h === 'sprawl') t.push('Sprawls');
  t.push(c.per ? 'Perennial' : 'Annual'); if (!c.per) t.push(seasonOf(c) === 'cool' ? 'Cool season' : 'Warm season');
  if (SHADEOK.has(c.k)) t.push('Shade OK'); if (X && isRound(X.b) && minGal(c) < 999) t.push(minGal(c) + ' gal+'); if (BEE.has(c.k)) t.push('Bees'); return t; }
function itemRow(it, act, X, sort) {
  const { c, fit } = it; let sub = cropSub(c), warn = false;
  if (sort === 'fast' && !c.per) sub = `About ${c.d} days to harvest`;
  else if (sort === 'small') sub = `${c.sp >= 36 ? Math.round(c.sp / 12) + ' ft' : c.sp + ' in'} apart${X && isRound(X.b) ? ` · needs ${minGal(c) >= 999 ? 'the ground' : minGal(c) + '+ gal'}` : ''}`;
  else if (X && fit) { if (fit.no) { sub = 'Not ideal: ' + fit.no; warn = true; } else if (fit.why.length) sub = fit.why.slice(0, 2).join(' · '); }
  return `<button class="lrow" data-act="${act}" data-k="${esc(c.k)}"><span class="ico" style="width:44px;height:44px;background:${tint(c.c2, 25)}">${icon(c, 36)}</span><span style="flex:1;min-width:0"><span class="nm">${esc(c.n)}</span><span class="ds"${warn ? ' style="color:var(--warn)"' : ''}>${esc(sub)}</span><span class="tags">${traitTags(c, X).map(t => `<i>${esc(t)}</i>`).join('')}</span></span>${CHEV}</button>`;
}
function cropListHTML(w, act) {
  const { items, X, sort, grouped } = cropItems(w);
  if (!items.length) return '<p class="note" style="padding:0 16px">No plants match. Try fewer filters, another word, or add your own.</p>';
  const head = `<p class="note" style="padding:0 16px;margin:4px 0">${items.length} plant${items.length === 1 ? '' : 's'}</p>`;
  if (!grouped) return head + `<div class="list">${items.map(it => itemRow(it, act, X, sort)).join('')}</div>`;
  const byCat = {}; items.forEach(it => (byCat[it.c.cat] = byCat[it.c.cat] || []).push(it));
  const cats = [...CAT_ORDER.filter(c => byCat[c]), ...Object.keys(byCat).filter(c => !CAT_ORDER.includes(c))];
  return head + cats.map(cat => `<div class="cathead">${esc(cat)}</div><div class="list">${byCat[cat].map(it => itemRow(it, act, X, sort)).join('')}</div>`).join('');
}
function filterBar(w) {
  const st = listSt(w), F = st.f || {}, X = w === 'pick' && st.bedId, n = Object.values(F).filter(Boolean).length, sort = st.sort || (X ? 'fit' : 'az');
  const sorts = Object.entries(SORTS).filter(([k]) => k !== 'fit' || X);
  let h = `<div class="fbar"><label class="sortsel"><span>Sort</span><select data-fsort="${w}" aria-label="Sort plants">${sorts.map(([k, l]) => `<option value="${k}"${sort === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <button class="chip" aria-pressed="${!!st.open}" aria-expanded="${!!st.open}" data-act="fopen" data-w="${w}">Filters${n ? ` · ${n}` : ''}</button>${n ? `<button class="chip" data-act="fclear" data-w="${w}">Clear</button>` : ''}</div>`;
  if (st.open) h += `<div class="fpanel">${FGROUPS.map(([g, l, opts]) => `<div class="fgroup"><span>${l}</span><div class="vwrap">${opts.map(([v, t]) => `<button class="vchip" aria-pressed="${F[g] === v}" data-act="fset" data-w="${w}" data-g="${g}" data-v="${v}">${t}</button>`).join('')}</div></div>`).join('')}
    <div class="fgroup"><span>Only show</span><div class="vwrap">${FFLAGS.filter(([k]) => X || (k !== 'fit' && k !== 'good')).map(([k, t]) => `<button class="vchip" aria-pressed="${!!F[k]}" data-act="fset" data-w="${w}" data-g="${k}" data-v="1">${k === 'fit' && isRound(bedOf(st.bedId) || {}) ? 'Fits this container' : t}</button>`).join('')}</div></div></div>`;
  return h;
}


/* one-time yard fix (Dec 2026): back line 5 ft behind the garage, 7 ft pond, brush along the fence behind it */
function migrateYard() {
  const Y = S.yard; if (!Y || !Array.isArray(Y.features) || N(Y.rev) >= 2) return false;
  const g = Y.features.find(f => f.kind === 'building' && /garage/i.test(f.label || ''));
  if (!g) return false;
  const D = Math.round((N(g.y) + N(g.h) + 5) * 100) / 100, dia = 7;
  Y.rev = 2; if (N(Y.d) <= D) return true;
  Y.d = D;
  for (const f of Y.features) if ((f.kind === 'area' || f.kind === 'zone') && N(f.y) + N(f.h) > D) f.h = Math.max(.5, D - N(f.y));
  const pond = Y.features.find(f => f.kind === 'pond'), top = D - 3 - dia, cx = pond ? Math.min(N(pond.x) + N(pond.w) / 2 - 1, 11.5) : 11.5;
  if (pond && N(pond.y) + N(pond.h) > D - 2) { pond.x = cx - dia / 2; pond.y = top; pond.w = pond.h = dia; }
  const brush = Y.features.find(f => f.kind === 'hedge' && /brush/i.test(f.label || '') && Array.isArray(f.pts));
  if (brush) {
    const bot = top + dia, band = bot - 1.3, l = cx - dia / 2, r = cx + dia / 2, x0 = N(brush.x), y0 = N(brush.y);
    const P = [[0.5, 56.5], [3, 57], [4, 61.5], [3, 70], [3.5, 76], [4.5, band + 0.4], [l + 1, band], [cx, band - 0.2], [r - 0.5, band + 0.1], [r + 2, bot + 0.1], [r + 6, bot + 0.4], [26, bot + 0.2], [31, bot + 0.6], [35, D - 2.4], [37.6, D - 1.4], [37.8, D], [0, D], [0, 60]];
    if (y0 < 70 && y0 + N(brush.h) > D) { brush.pts = P.map(([x, y]) => [x - x0, y - y0]); brush.h = D - y0; brush.lx = 31.5 - x0; brush.ly = (bot + D) / 2 - y0 - 0.3; }
  }
  return true;
}

/* ---------------- jobs (the Today screen) ---------------- */
const day0 = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lcFirst = t => t ? t.charAt(0).toLowerCase() + t.slice(1) : t;
const WEEKDAY = d => d.toLocaleDateString('en-US', { weekday: 'short' });
function plantCount(p) {
  if (has(p.qty) && +p.qty > 0) return +p.qty;
  const b = bedOf(p.bedId); if (!b) return 0;
  if (isRound(b)) return 1;
  const lay = layoutOf(p.bedId, +p.year, N(p.phase)); if (!lay) return 0;
  const g = gridOf(b), a = acrossOf(b, lay), cells = cellsOf(b, lay, a), n = Object.values(cells).filter(v => v === p.id).length;
  if (!n) return 0; const q = perSq(cropOf(p)); return q.per > 1 ? Math.max(1, Math.floor(n / q.per)) : n * q.n;
}
const GROUP = { start: 'Start seeds indoors', harden: 'Harden off', out: 'Plant out', sow: 'Sow or plant outside', pick: 'Harvest' };
const GCOL = { start: 'var(--lilac)', harden: 'var(--gold)', out: 'var(--leaf)', sow: 'var(--leaf)', pick: 'var(--soil)' };
/* every job the plan implies, with a date */
function allJobs() {
  const out = [], yMin = THIS_Y - 1, yMax = THIS_Y + 1;
  for (const p of S.plantings) {
    const b = bedOf(p.bedId); if (!b) continue; const r = info(p), c = r.c;
    if (p.perennial || c.per) {
      const hv = PERHV[c.k]; if (!hv) continue;
      for (const y of [THIS_Y, THIS_Y + 1]) if (+p.year <= y) out.push({ id: `${p.id}:pick:${y}`, d: md(y, hv[0]), type: 'pick', name: r.label, title: `${r.label} picking season starts`, detail: b.name, p, b });
      continue;
    }
    const y = +p.year; if (y < yMin || y > yMax) continue;
    const P = plan(p), n = plantCount(p), lab = r.label, later = N(p.phase) > 0;
    const add = (d, type, title, detail) => { if (d) out.push({ id: `${p.id}:${type}`, d: day0(d), type, name: lab, title, detail, p, b }); };
    add(P.start, 'start', `Start ${lcFirst(lab)} indoors`, `${n ? `${Math.ceil(n * 1.5)} cells for ${n} plant${n === 1 ? '' : 's'} · ` : ''}${b.name}`);
    if (P.start && P.out) add(addD(P.out, -14), 'harden', `Start hardening off ${lcFirst(lab)}`, `${b.name} · a few hours outside each day · plant out ${fmt(P.out)}`);
    if (P.out) add(P.out, 'out', `Plant out ${lcFirst(lab)}`, `${b.name}${later ? ' · after the crop before it comes out' : ''}${n ? ` · ${n} plant${n === 1 ? '' : 's'}` : ''}`);
    if (P.sow) add(P.sow, 'sow', c.sf != null ? `Plant ${lcFirst(lab)}` : `Sow ${lcFirst(lab)} outside`, `${b.name}${later ? ' · after the crop before it comes out' : ''}`);
    if (P.hs) add(P.hs, 'pick', `${lab} ready to pick, roughly`, b.name);
  }
  return out.sort((a, z) => a.d - z.d || a.type.localeCompare(z.type));
}
function jobBuckets() {
  const t = day0(new Date()), jobs = allJobs(), due = [], soon = [], week = [];
  for (const j of jobs) {
    const dd = Math.round((j.d - t) / 864e5);
    if (j.type === 'harden') { if (dd <= 0 && dd > -14 && (dd === 0 || !S.done[j.id])) due.push({ ...j, prog: 1 - dd }); else if (dd >= 1 && dd <= 3) soon.push(j); else if (dd >= 4 && dd <= 10) week.push(j); continue; }
    if (dd <= 0 && dd >= -14 && (dd === 0 || !S.done[j.id])) due.push({ ...j, late: j.type === 'pick' ? 0 : -dd });
    else if (dd >= 1 && dd <= 3) soon.push(j);
    else if (dd >= 4 && dd <= 10) week.push(j);
  }
  const next = jobs.find(j => j.d > addD(t, 10));
  return { t, due, soon, week, next };
}
/* ---------------- weather (Open-Meteo, free, no key) ---------------- */
const WKEY = 'gp-weather';
const wxCache = () => { try { return JSON.parse(localStorage.getItem(WKEY) || 'null'); } catch (e) { return null; } };
let wxBusy = false;
async function wxRefresh(force) {
  const L = loc(); if (!L || wxBusy) return; const c = wxCache();
  if (!force && c && Math.abs(c.lat - L.lat) < .01 && Math.abs(c.lon - L.lon) < .01 && Date.now() - c.at < 3 * 3600e3) return;
  wxBusy = true;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${L.lat}&longitude=${L.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&temperature_unit=fahrenheit&precipitation_unit=inch&timezone=auto&forecast_days=7`;
    const r = await fetch(u); if (!r.ok) throw new Error('wx');
    const j = await r.json(), d = j.daily;
    const days = d.time.map((tm, i) => ({ date: tm, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), rain: +d.precipitation_sum[i] || 0, code: d.weather_code[i] }));
    localStorage.setItem(WKEY, JSON.stringify({ at: Date.now(), lat: L.lat, lon: L.lon, days }));
    if (UI.tab === 'today' && !UI.ov && !UI.bs) render();
  } catch (e) {} finally { wxBusy = false; }
}
function wxDays() { const c = wxCache(), L = loc(); if (!c || !L || Math.abs(c.lat - L.lat) > .01 || Math.abs(c.lon - L.lon) > .01) return [];
  const t = ymd(new Date()); return (c.days || []).filter(d => d.date >= t); }
const SKY = c => c === 0 ? 'Clear' : c <= 2 ? 'Some sun' : c === 3 ? 'Clouds' : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow' : 'Storms';
const dOf = s => { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd); };
/* tender plants outside on a given day: planted out (or hardening off) and not finished */
const TENDER = c => (c.t != null && c.t > 0) || (c.s != null && c.s > 0) || ['Fruiting veg', 'Squash & melons'].includes(c.cat) || c.k === 'basil';
const HEATY = c => c.cat === 'Leafy greens' || ['pea', 'cilantro', 'spinach', 'radish', 'broccoli', 'cauliflower', 'cabbage'].includes(c.k);
function outsideOn(date, test) {
  const res = [];
  for (const p of S.plantings) {
    if (p.perennial) continue; const c = cropOf(p); if (!test(c)) continue; const P = plan(p), go = P.out || P.sow; if (!go || !P.he) continue;
    const hard = P.start && P.out ? addD(P.out, -14) : null, b = bedOf(p.bedId);
    if (date >= day0(go) && date <= P.he) res.push(`${lcFirst(nm(c))}${b ? ' in ' + b.name : ''}`);
    else if (hard && date >= day0(hard) && date < day0(P.out)) res.push(`${lcFirst(nm(c))} (hardening off)`);
  }
  return [...new Set(res)];
}
const listText = a => a.length <= 2 ? a.join(' and ') : `${a.slice(0, 2).join(', ')} and ${a.length - 2} more`;
function wxNotes(B) {
  const days = wxDays().slice(0, 5), notes = []; if (!days.length) return notes;
  const fi = days.findIndex((d, i) => i >= 1 && i <= 3 && d.lo <= 33);
  if (fi > 0) { const eve = dOf(days[fi - 1].date), who = outsideOn(eve, TENDER); if (who.length) notes.push({ k: 'frost', t: `Frost risk ${fi === 1 ? 'tonight' : WEEKDAY(eve) + ' night'}: low of ${days[fi].lo}°F. Cover or bring in ${listText(who)}.` }); }
  const outs = [...B.due, ...B.soon, ...B.week].filter(j => j.type === 'out' && TENDER(cropOf(j.p)) && j.d <= addD(B.t, 7));
  const cold = Math.min(...days.map(d => d.lo));
  if (outs.length && cold < 50) notes.push({ k: 'frost', t: `Nights still drop to ${cold}°F this week. Tender plants like ${listText([...new Set(outs.map(j => lcFirst(nm(cropOf(j.p)))))])} do best once nights stay above 50°F.` });
  const hot = days.slice(0, 3).find(d => d.hi >= 90);
  if (hot) { const who = outsideOn(dOf(hot.date), HEATY); if (who.length) notes.push({ k: 'heat', t: `Hot ${WEEKDAY(dOf(hot.date))}: ${hot.hi}°F. Shade and water ${listText(who)}.` }); }
  const wet = days.slice(0, 2).find(d => d.rain >= .5);
  if (wet && outsideOn(dOf(wet.date), () => true).length) notes.push({ k: 'rain', t: `About ${wet.rain.toFixed(1)} in of rain ${dOf(wet.date).getTime() === day0(new Date()).getTime() ? 'today' : WEEKDAY(dOf(wet.date))}, so you can skip watering.` });
  return notes;
}
const ICO = {
  frost: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--sky)" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M4.9 6l14.2 12M4.9 18L19.1 6M9 3.5l3 2.5 3-2.5M9 20.5l3-2.5 3 2.5"/></svg>',
  heat: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--warn)" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  rain: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--sky)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15a4 4 0 0 0-4-6 6 6 0 0 0-11.7 2A3.5 3.5 0 0 0 5 18h11"/><path d="M8 21l1-2M12 21l1-2M16 21l1-2"/></svg>',
  bell: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  tick: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};
function hdrBtns() { return `<div class="hbtns"><button class="hbtn" data-act="notifyopen" aria-label="Notifications">${ICO.bell}</button><button class="hbtn" data-act="settingsopen" aria-label="Settings">${ICO.gear}</button></div>`; }
function frostStat(t) {
  const st = sett(); let d = md(t.getFullYear(), st.lastFrost), lab = 'LAST FROST';
  if (t > d) { d = md(t.getFullYear(), st.firstFrost); lab = 'FIRST FROST'; if (t > d) { d = md(t.getFullYear() + 1, st.lastFrost); lab = 'LAST FROST'; } }
  const n = Math.round((d - t) / 864e5), txt = n === 0 ? 'Today' : n < 14 ? `${n} day${n === 1 ? '' : 's'}` : `${Math.round(n / 7)} weeks`;
  return `<div class="stat2"><small>${lab}</small><b>${txt}</b><span>${fmt(d)} · zone ${esc(zone())}</span></div>`;
}
function jobRow(j, showDate) {
  const done = !!S.done[j.id], c = cropOf(j.p);
  const when = showDate ? `${WEEKDAY(j.d)}, ${fmt(j.d)} · ` : (j.prog > 1 ? `Day ${j.prog} of 14 · ` : j.late ? `<span class="late">${j.late} day${j.late === 1 ? '' : 's'} late</span> · ` : '');
  return `<div class="task${done ? ' done' : ''}"><button class="check" role="checkbox" aria-checked="${done}" aria-label="Done: ${esc(j.title)}" data-act="jobdone" data-id="${esc(j.id)}">${done ? ICO.tick : ''}</button>
  <span class="tico" style="background:${tint(c.c2, 24)}">${icon(c, 28)}</span><span class="tx"><b>${esc(showDate === 'title' ? j.title : (showDate ? j.title : j.name))}</b><span>${when}${esc(j.detail)}</span></span></div>`;
}
function todayView() {
  const B = jobBuckets(), t = B.t, days = wxDays().slice(0, 5), L = loc();
  const dueOpen = B.due.filter(j => !S.done[j.id]).length;
  let h = `<div class="wrap"><header class="top" style="align-items:flex-start"><div><span class="eyebrow">${t.toLocaleDateString('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })}</span><h1>Today</h1></div>${hdrBtns()}</header>
  <div class="stats">${frostStat(t)}<div class="stat2"><small>TODAY</small><b>${B.due.length ? `${B.due.length - dueOpen} of ${B.due.length} done` : 'Nothing due'}</b><span>${B.soon.length + B.week.length} more coming up</span></div></div>`;
  if (days.length) h += `<section class="wx" aria-label="Forecast">${days.map(d => { const dt = dOf(d.date), fz = d.lo <= 32; return `<div class="wxd${fz ? ' cold' : ''}"><small>${dt.getTime() === t.getTime() ? 'Today' : WEEKDAY(dt)}</small><b>${d.hi}°</b><span class="lo">${d.lo}°${fz ? ' frost' : ''}</span><span class="sky2">${SKY(d.code)}</span></div>`; }).join('')}</section>`;
  else if (!L) h += `<button class="empty" data-act="settingsopen" style="display:block;width:calc(100% - 32px);text-align:left;border:1px solid var(--line)"><b>Add your location for the forecast</b><span class="note" style="display:block">Settings › Weather</span></button>`;
  for (const n of wxNotes(B)) h += `<div class="wxnote${n.k === 'heat' ? ' heat' : ''}" role="note">${ICO[n.k] || ICO.frost}<span>${esc(n.t)}</span></div>`;
  h += `<h2 class="sech">Due today</h2>`;
  if (B.due.length) {
    const groups = {}; B.due.forEach(j => (groups[j.type] = groups[j.type] || []).push(j));
    h += `<section class="tcard">${['start', 'harden', 'out', 'sow', 'pick'].filter(k => groups[k]).map(k => `<h3 style="color:${GCOL[k]}">${GROUP[k]}</h3>${groups[k].map(j => jobRow(j, false)).join('')}`).join('')}</section>`;
  } else h += `<div class="empty"><b>Nothing to do today.</b><span class="note" style="display:block">${B.next ? `Next up: ${esc(B.next.title)} on ${fmt(B.next.d)}.` : 'Plan some beds and the jobs show up here.'}</span></div>`;
  if (B.soon.length) h += `<h2 class="sech">Next few days</h2><section class="tcard">${B.soon.map(j => jobRow(j, true)).join('')}</section>`;
  if (B.week.length) h += `<h2 class="sech">Next week</h2><div class="later">${B.week.slice(0, 6).map(j => `<button class="lcard" data-act="jobopen" data-id="${esc(j.p.id)}"><small>${WEEKDAY(j.d).toUpperCase()}, ${fmt(j.d).toUpperCase()}</small><b>${esc(j.title)}</b><span>${esc(j.b.name)}</span></button>`).join('')}</div>${B.week.length > 6 ? `<p class="note" style="margin:0 16px 10px">…and ${B.week.length - 6} more in the Season tab.</p>` : ''}`;
  if (days.length) h += `<p class="note" style="margin:6px 16px 16px">Forecast for ${esc(L ? L.name : '')} from <a href="https://open-meteo.com/" style="color:inherit">Open-Meteo.com</a></p>`;
  return h + '</div>';
}
/* ---------------- notification schedule handed to Android ---------------- */
function pushSchedule() {
  if (!APP || !window.GP || typeof GP.setSchedule !== 'function') return;
  const t = day0(new Date()), jobs = allJobs(), days = {};
  for (let i = 0; i < 15; i++) {
    const d = addD(t, i), k = ymd(d);
    const js = jobs.filter(j => j.d.getTime() === d.getTime() && !S.done[j.id]).map(j => ({ id: j.id, text: j.title + (j.type === 'start' || j.type === 'out' ? ' · ' + j.b.name : '') }));
    days[k] = { jobs: js, tender: outsideOn(d, TENDER), heat: outsideOn(addD(d, 1), HEATY) };
  }
  const L = loc(), n = notifyS();
  try { GP.setSchedule(JSON.stringify({ ...n, lat: L ? L.lat : null, lon: L ? L.lon : null, days })); } catch (e) {}
}
function takeNotifDone() {
  if (!APP || !window.GP || typeof GP.takeDone !== 'function') return false;
  try { const ids = JSON.parse(GP.takeDone() || '[]'); if (!ids.length) return false; ids.forEach(id => { S.done[id] = 1; }); return true; } catch (e) { return false; }
}
window.gpResume = () => { let ch = takeNotifDone(); if (ch) save(); wxRefresh(false); if (UI.tab === 'today' && !UI.ov && !UI.bs) render(); };
window.__gpNotify = ok => { UI.notifyPerm = ok ? 'granted' : 'denied'; if (UI.ov && UI.ov.t === 'notify') renderOv(); };
function notifyOv() {
  const n = notifyS(), perm = APP && window.GP && GP.notifyStatus ? (UI.notifyPerm || GP.notifyStatus()) : 'web';
  const row = (k, name, detail) => `<div class="setrow"><span class="tx"><b>${name}</b><span>${detail}</span></span><button class="sw" role="switch" aria-checked="${!!n[k]}" aria-label="${name}" data-act="ntoggle" data-k="${k}"></button></div>`;
  return `<div class="ov" role="dialog" aria-label="Notifications"><div class="wrap"><div class="ovhead">${backBtn('Back')}<h1>Notifications</h1></div>
  ${perm === 'denied' ? `<div class="wxnote heat" style="margin-top:0">${ICO.bell}<span>Notifications are turned off for Garden Planner in Android settings. <button class="btn small" data-act="nsettings" style="margin-top:6px">Open Android settings</button></span></div>` : ''}
  ${perm === 'web' ? '<p class="note" style="margin:0 16px 8px">Notifications work in the phone app.</p>' : ''}
  ${perm === 'ask' ? `<div class="wxnote" style="margin:0 16px 10px">${ICO.bell}<span>Android needs your OK before the app can send notifications. <button class="btn small" data-act="nask" style="margin-top:6px">Allow notifications</button></span></div>` : ''}
  <section class="card" style="margin:0 16px;padding:2px 14px">${row('daily', 'Daily jobs list', 'One notification with that day’s jobs')}${row('skip', 'Skip days with nothing to do', 'No notification on empty days')}${row('frost', 'Frost and heat warnings', 'From the forecast, only when plants are out')}${row('weekly', 'Sunday preview', 'The week ahead, every Sunday')}
  <div class="setrow"><span class="tx"><b>Time</b><span>When the daily list arrives</span></span><input type="time" class="input" data-ntime value="${esc(n.time)}" style="width:156px;flex:none;padding-right:8px"></div></section>
  <p class="note" style="margin:10px 18px 0">Jobs come from your frost dates and bed plans. Frost and heat warnings check the free Open-Meteo forecast for ${esc(loc() ? loc().name : 'your yard')} each evening; with no connection there are no warnings.</p></div></div>`;
}

/* ---------------- seed box ---------------- */
const SEEDCATS = [['All', 'All'], ['pep', 'Peppers'], ['tom', 'Tomatoes'], ['Flowers', 'Flowers'], ['un', 'Unplanned']];
function seedPlanned(k, v) { v = (v || '').toLowerCase(); return S.plantings.some(p => (+p.year === +UI.year || (p.perennial && +p.year <= +UI.year)) && cropOf(p).k === k && (!v || (info(p).v || '').toLowerCase() === v)); }
function seedGroups() {
  const q = deacc(UI.seedQ).trim().toLowerCase(), cat = UI.seedCat, groups = {};
  for (const sd of S.seeds) {
    if (sd.custom) continue; const k = seedKey(sd), c = k && CROP[k]; if (!c) continue;
    if (cat === 'pep' && k !== 'pepper' && k !== 'hotpepper') continue;
    if (cat === 'tom' && k !== 'tomato') continue;
    if (cat === 'Flowers' && c.cat !== 'Flowers') continue;
    if (cat === 'un' && seedPlanned(k, sd.variety)) continue;
    if (q && !deacc([c.n, c.a, sd.variety, sd.source, sd.notes].join(' ')).toLowerCase().includes(q)) continue;
    (groups[k] = groups[k] || []).push(sd);
  }
  return Object.entries(groups).map(([k, list]) => ({ c: CROP[k], list: list.sort(byHeat) })).sort((a, z) => a.c.n.localeCompare(z.c.n));
}
function seedsView() {
  const total = S.seeds.filter(s => !s.custom).length, mine = UI.seedMode !== 'all';
  let h = `<div class="wrap"><header class="top"><div><h1>Seed box</h1><p class="sub">${total} varieties · ${new Set(S.seeds.filter(s => !s.custom).map(seedKey).filter(Boolean)).size} plants</p></div><button class="btn small" data-act="impopen">Import</button></header>
  <div class="seg" role="radiogroup" aria-label="Show" style="margin:4px 16px 10px"><button role="radio" aria-checked="${mine}" data-act="seedmode" data-v="mine">My seeds</button><button role="radio" aria-checked="${!mine}" data-act="seedmode" data-v="all">All plants</button></div>`;
  if (!mine) return h + `<div style="padding:0 16px 6px;display:flex;gap:8px"><input class="input" id="psearch" type="search" placeholder="Search: tomato, garlic, ‘Sungold’…" value="${esc(UI.q)}" aria-label="Search plants"><button class="btn small green" data-act="newcrop" style="flex:none">＋ Your own</button></div>
  <div class="chips">${catChips(UI.cat, 'cat')}</div><div style="padding:0 16px">${filterBar('pl')}</div><div id="plist">${cropListHTML('pl', 'crop')}</div></div>`;
  h += `<div style="padding:0 16px 6px"><input class="input" id="ssearch" type="search" placeholder="Search seeds, e.g. Sungold" value="${esc(UI.seedQ)}" aria-label="Search seeds"></div>
  <div class="chips">${SEEDCATS.map(([k, l]) => `<button class="chip" aria-pressed="${UI.seedCat === k}" data-act="seedcat" data-c="${k}">${l}</button>`).join('')}</div><div id="slist">${seedListHTML()}</div></div>`;
  return h;
}
function seedListHTML() {
  const G = seedGroups(), old = S.seeds.filter(s => !s.custom && /^\d{4}$/.test(String(s.year || '')) && +s.year <= THIS_Y - 4);
  let h = '';
  if (old.length && UI.seedCat === 'All' && !UI.seedQ) h += `<div class="warncard"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--goldInk)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg><div><b style="font-size:16px">${old.length} packet${old.length === 1 ? ' is' : 's are'} 4+ years old</b><span class="note" style="display:block">Try 10 seeds on a damp paper towel before you count on them.</span></div></div>`;
  const own = S.seeds.filter(s => s.custom);
  if (!G.length && !own.length) return h + `<div class="empty"><b>${S.seeds.length ? 'No seeds match.' : 'No seeds yet.'}</b><span class="note" style="display:block">${S.seeds.length ? 'Try another word or filter.' : 'Import your seed list, or add varieties from a plant in All plants.'}</span></div>`;
  for (const g of G) {
    const open = UI.expanded[g.c.k] || UI.seedQ, show = open ? g.list : g.list.slice(0, 3), hot = g.list.some(s => has(s.heat));
    h += `<section class="sgroup"><div class="sgh"><button data-act="crop" data-k="${g.c.k}">${esc(g.c.n)}</button><span class="note">${g.list.length}${hot ? ' · hottest first' : ''}</span></div>
    ${show.map(sd => { const pl = seedPlanned(g.c.k, sd.variety), line = seedLine(sd);
      return `<div class="srow"><span class="sx"><button data-act="crop" data-k="${g.c.k}">${isAtom(sd) ? '<span class="atom">☢</span>' : ''}${esc(sd.variety || 'No variety listed')}${badges(sd)}</button><span>${esc(line || (pl ? 'In the ' + UI.year + ' plan' : 'Not planned yet'))}</span></span>${pl ? '<span class="planned">Planned</span>' : `<button class="btn small" data-act="seedplant" data-k="${g.c.k}" data-v="${esc(sd.variety || '')}">Plant</button>`}</div>`; }).join('')}
    ${g.list.length > 3 && !UI.seedQ ? `<button class="morebtn" data-act="seedmore" data-k="${g.c.k}">${open ? 'Show fewer' : `Show all ${g.list.length}`}</button>` : ''}</section>`;
  }
  if (own.length && (UI.seedCat === 'All' || UI.seedCat === 'un')) h += `<section class="sgroup"><div class="sgh"><b style="font-size:18px">Your own plants</b><span class="note">${own.length}</span></div>${own.map(sd => `<div class="srow"><span class="sx"><button data-act="crop" data-k="my:${esc(sd.id)}">${esc(sd.cropName || sd.variety)}</button><span>${esc(sd.notes || 'Added by you')}</span></span></div>`).join('')}</section>`;
  return h;
}
/* ---------------- season calendar ---------------- */
function phaseSegs(b, Y) {
  /* one bar per crop slot: dashed while indoors, solid growing, gold edge while picking */
  const out = [], y0 = new Date(Y, 0, 1), span = (new Date(Y + 1, 0, 1) - y0) / 864e5, pct = d => Math.max(0, Math.min(100, (d - y0) / 864e5 / span * 100));
  const push = (a, z, col, kind, title) => { if (!a || !z || z <= y0 || a >= new Date(Y + 1, 0, 1)) return; const l = pct(a), r = pct(z); if (r - l < .4) return; out.push({ l, w: r - l, col, kind, title }); };
  const carry = S.plantings.filter(p => p.bedId === b.id && +p.year === Y - 1 && !p.perennial);
  for (const p of carry) { const P = plan(p); if (P.he && P.he > y0) { const c = cropOf(p); push(y0, P.hs && P.hs > y0 ? P.hs : y0, c.c2, 'g', nm(c)); if (P.hs) push(P.hs > y0 ? P.hs : y0, P.he, c.c2, 'p', nm(c) + ' harvest'); } }
  const per = inYear(b.id, Y).filter(p => p.perennial || cropOf(p).per);
  for (const p of per) { const c = cropOf(p), P = plan(p, Y); push(y0, new Date(Y, 11, 31), c.c1, 'per', nm(c)); if (P.hs) push(P.hs, P.he, c.c2, 'p', nm(c) + ' picking'); }
  for (const ph of phasesOf(b.id, Y)) {
    const ps = S.plantings.filter(p => p.bedId === b.id && +p.year === Y && !p.perennial && !cropOf(p).per && N(p.phase) === ph); if (!ps.length) continue;
    const main = ps.map(p => ({ p, n: plantCount(p) })).sort((a, z) => z.n - a.n)[0].p, c = cropOf(main), w = phaseWin(b.id, Y, ph);
    let hs = null; ps.forEach(p => { const P = plan(p); if (P.hs && (!hs || P.hs < hs)) hs = P.hs; });
    if (w.ind && w.a) push(w.ind, w.a, c.c2, 'i', nm(c) + ' indoors');
    if (w.a) push(w.a, hs || w.b, c.c2, 'g', nm(c)); if (hs) push(hs, w.b, c.c2, 'p', nm(c) + ' picking');
  }
  return out;
}
function segStyle(s) { return s.kind === 'i' ? `top:auto;bottom:0;height:0;border-radius:0;background:transparent;border-top:3px dashed ${s.col}` : s.kind === 'per' ? `background:color-mix(in srgb,${s.col} 35%,transparent)` : `background:${s.col}${s.kind === 'p' ? ';box-shadow:inset 0 -5px 0 #E2B13C' : ''}`; }
function bedSub(b, Y) { const names = []; for (const ph of phasesOf(b.id, Y)) { const ps = S.plantings.filter(p => p.bedId === b.id && +p.year === Y && !p.perennial && N(p.phase) === ph); if (ps.length) names.push([...new Set(ps.map(p => nm(cropOf(p))))].slice(0, 2).join(' + ')); }
  const per = inYear(b.id, Y).filter(p => p.perennial).map(p => nm(cropOf(p))); return [...per, ...names].join(' → '); }
function calendarView() {
  const Y = +UI.year, st = sett(), y0 = new Date(Y, 0, 1), span = (new Date(Y + 1, 0, 1) - y0) / 864e5, pc = d => ((d - y0) / 864e5 / span * 100).toFixed(2);
  const byBed = UI.calMode !== 'task';
  let h = `<div class="wrap"><header class="top"><div><h1>${Y} season</h1><p class="sub">Frost ${fmt(md(Y, st.lastFrost))} and ${fmt(md(Y, st.firstFrost))} · zone ${esc(zone())}</p></div>${yearSelect('yearC')}</header>
  <div class="seg" role="radiogroup" aria-label="Group by" style="margin:2px 16px 10px"><button role="radio" aria-checked="${byBed}" data-act="calmode" data-v="bed">By bed</button><button role="radio" aria-checked="${!byBed}" data-act="calmode" data-v="task">By job</button></div>`;
  if (byBed) {
    const rows = S.beds.map(b => ({ b, segs: phaseSegs(b, Y) })).filter(r => r.segs.length);
    const today = new Date(), showT = today >= y0 && today < new Date(Y + 1, 0, 1);
    h += `<section class="cal"><div style="display:grid;grid-template-columns:90px minmax(0,1fr);column-gap:8px"><span></span><div class="months" style="margin:0 0 4px">${'JFMAMJJASOND'.split('').map(m => `<span>${m}</span>`).join('')}</div></div>
    ${rows.length ? rows.map(r => `<button class="calrow" data-act="openplanner" data-id="${esc(r.b.id)}" aria-label="${esc(r.b.name)}: ${esc(bedSub(r.b, Y))}"><span class="nmc"><b>${esc(r.b.name)}</b><span>${esc(bedSub(r.b, Y) || ' ')}</span></span><span class="track">${r.segs.map(s => `<span class="sg" title="${esc(s.title)}" style="left:${s.l.toFixed(2)}%;width:${s.w.toFixed(2)}%;${segStyle(s)}"></span>`).join('')}<i class="fl" style="left:${pc(md(Y, st.lastFrost))}%"></i><i class="fl" style="left:${pc(md(Y, st.firstFrost))}%"></i>${showT ? `<i class="td" style="left:${pc(today)}%"></i>` : ''}</span></button>`).join('') : '<p class="note" style="margin:8px 4px">Nothing planned for this season yet. Open a bed on the Yard tab to plan it.</p>'}
    <div class="legend" style="margin-top:10px"><span><i style="height:0;border-top:3px dashed var(--mute);border-radius:0;background:transparent"></i>Indoors</span><span><i style="background:var(--mute)"></i>Growing</span><span><i style="background:var(--mute);box-shadow:inset 0 -4px 0 #E2B13C"></i>Picking</span><span><i style="border-left:2px dashed var(--sky);border-radius:0;width:2px"></i>Frost</span>${showT ? '<span><i style="border-left:2px solid var(--ink);border-radius:0;width:2px"></i>Today</span>' : ''}</div></section>`;
    const gaps = []; for (const b of S.beds) { if (isRound(b)) continue; const notes = bedIdeas(b).notes.filter(n => n.ks && /^Free from/.test(n.t)); if (notes.length) gaps.push({ b, n: notes[0] }); }
    if (gaps.length && Y >= THIS_Y) h += `<h2 class="sech" style="margin-top:14px">Gaps to fill</h2>${gaps.map(g => `<div class="gap"><b>${esc(g.b.name)}: ${esc(lcFirst(g.n.t))}</b>${ideaChips(g.n.ks, g.b.id)}</div>`).join('')}`;
    return h + '</div>';
  }
  const jobs = allJobs().filter(j => j.d.getFullYear() === Y), months = {};
  jobs.forEach(j => { const k = j.d.getMonth(); (months[k] = months[k] || []).push(j); });
  h += Object.keys(months).length ? Object.entries(months).map(([m, js]) => `<h2 class="sech">${new Date(Y, +m, 1).toLocaleDateString('en-US', { month: 'long' })}</h2><section class="tcard">${js.map(j => jobRow(j, true)).join('')}</section>`).join('') : '<div class="empty"><b>No jobs this season yet.</b></div>';
  return h + '</div>';
}

/* ---------------- yard: full-screen map, view and edit modes ---------------- */
const SVG_I = (d, w = 2.2) => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
function seasonStrip(b, Y) {
  const segs = phaseSegs(b, Y).filter(s => s.kind !== 'per'), t = new Date(), y0 = new Date(Y, 0, 1), span = (new Date(Y + 1, 0, 1) - y0) / 864e5;
  if (!segs.length) return '';
  const showT = t >= y0 && t < new Date(Y + 1, 0, 1);
  /* label each crop once, on its growing bar */
  return `<div class="strip" role="img" aria-label="${esc(b.name)} through ${Y}: ${esc(bedSub(b, Y))}">${segs.map(s => `<span class="${s.kind === 'i' ? 'ind' : ''}" style="--c:${s.col};left:${s.l.toFixed(2)}%;width:${s.w.toFixed(2)}%;${s.kind === 'i' ? '' : `background:${s.col};`}${s.kind === 'p' ? 'box-shadow:inset 0 -5px 0 #E2B13C;' : ''}"></span>`).join('')}${showT ? `<i style="left:${((t - y0) / 864e5 / span * 100).toFixed(2)}%"></i>` : ''}</div>
  <div class="months">${'JFMAMJJASOND'.split('').map(m => `<span>${m}</span>`).join('')}</div>`;
}
function editBar() {
  return `<div class="editbar"><div style="flex:1;min-width:0;display:flex;flex-direction:column"><h1>Editing layout</h1><span>${UI.sel ? 'Drag to move · pinch to zoom' : 'Tap something to move or resize it'}</span></div>
  <button class="ebtn" data-act="undo" aria-label="Undo"${UNDO.length ? '' : ' disabled'}>${SVG_I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', 2.4)}</button><button class="ebtn solid" data-act="editdone">Done</button></div>`;
}
function yardTop() {
  if (UI.edit) return editBar();
  return `<div class="ytop"><label class="ysearch">${SVG_I('<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>')}<input id="ysearch" type="search" placeholder="Search beds and plants" value="${esc(UI.search)}" aria-label="Search beds and plants" autocomplete="off"></label>
  <button class="fbtn" data-act="layers" aria-label="Map options" aria-expanded="${!!UI.layers}">${SVG_I('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>', 2)}</button></div>
  <div id="yresults">${searchResults()}</div>
  ${UI.layers ? `<div class="layers" role="dialog" aria-label="Map options"><div class="vwrap" role="radiogroup" aria-label="Map view">${[['back', 'Backyard'], ['front', 'Front yard'], ['all', 'Whole yard']].map(([k, l]) => `<button class="vchip" role="radio" aria-pressed="${UI.view === k}" aria-checked="${UI.view === k}" data-act="view" data-v="${k}">${l}</button>`).join('')}</div>
  <div class="setrow" style="padding:4px 0"><span class="tx"><b>Sun &amp; shade</b></span><button class="sw" role="switch" aria-checked="${UI.sun}" aria-label="Show sun and shade" data-act="sun"></button></div>
  <div class="setrow" style="padding:4px 0"><span class="tx"><b>Season</b></span>${yearSelect('yearY')}</div></div>` : ''}`;
}
function searchResults() {
  const q = deacc(UI.search).trim().toLowerCase(); if (!q || UI.edit) return '';
  const res = [];
  for (const b of S.beds) { const plants = inYear(b.id, UI.year).map(p => info(p).label); const hit = deacc(b.name).toLowerCase().includes(q) ? '' : plants.find(l => deacc(l).toLowerCase().includes(q));
    if (hit !== undefined) res.push({ t: 'bed', id: b.id, nm: b.name, ds: hit ? `Has ${hit}` : (plants.join(', ') || sizeText(b)) }); }
  for (const f of yard().features) if (f.label && deacc(f.label).toLowerCase().includes(q)) res.push({ t: 'feat', id: f.id, nm: f.label, ds: FKIND[f.kind] || '' });
  return `<div class="results" role="listbox" aria-label="Search results">${res.length ? res.slice(0, 8).map(r => `<button role="option" data-act="sresult" data-t="${r.t}" data-id="${esc(r.id)}"><b>${esc(r.nm)}</b><span>${esc(r.ds)}</span></button>`).join('') : '<p class="note" style="margin:10px 12px">Nothing matches.</p>'}</div>`;
}
function yardView() {
  const arrow = (dx, dy, lab, d) => `<button data-act="nudgeit" data-dx="${dx}" data-dy="${dy}" aria-label="Nudge ${lab} 3 inches">${SVG_I(`<path d="${d}"/>`, 2.6)}</button>`;
  const sel = UI.sel && findItem(UI.sel.t, UI.sel.id), canMove = UI.edit && sel && !sel.locked;
  return `<div class="yardwrap${UI.edit ? ' editing' : ''}${UI.layers || (UI.search || '').trim() ? ' popped' : ''}" id="yardwrap"><div class="mapbox${UI.edit ? ' placing' : ''}" id="mapbox"><svg id="map" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Map of the yard. Drag to move around, pinch to zoom."></svg></div>
  ${yardTop()}
  <div class="mapctl"><button data-act="zin" aria-label="Zoom in">+</button><button data-act="zout" aria-label="Zoom out">−</button><button data-act="zfit" aria-label="Show the whole view" style="font-size:18px">⤢</button></div>
  ${canMove ? `<div class="npad">${arrow(0, -1, 'up', 'M6 15l6-6 6 6')}${arrow(-1, 0, 'left', 'M15 6l-6 6 6 6')}${arrow(1, 0, 'right', 'M9 6l6 6-6 6')}${arrow(0, 1, 'down', 'M6 9l6 6 6-6')}</div>` : ''}
  ${UI.edit ? `<button class="pillbtn" data-act="addmenu">${SVG_I('<path d="M12 5v14M5 12h14"/>', 2.6)}Add to map</button>` : `<button class="pillbtn" data-act="editlayout">${SVG_I('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>')}Edit layout</button>`}
  <section class="ysheet${UI.sheetBig ? ' big' : ''}" id="ysheet" aria-label="Details"><button class="grabbtn" data-act="sheetsize" aria-label="${UI.sheetBig ? 'Make the panel smaller' : 'Make the panel bigger'}"><span class="grab-h" style="margin:8px auto 0"></span></button>${sheetBody()}</section></div>`;
}
function sizeYard() {
  const w = $('#yardwrap'), sh = $('#ysheet'); if (!w || !sh) return;
  w.style.setProperty('--sheetH', sh.offsetHeight + 'px');
}
function viewSheet(b) {
  const ps = inYear(b.id, UI.year), z = zoneAt(N(b.x) + N(b.w) / 2, N(b.y) + N(b.h) / 2), phs = phasesOf(b.id, UI.year).filter(ph => ps.some(p => N(p.phase) === ph));
  let h = `<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px"><div style="min-width:0"><h2>${esc(b.name)}</h2><p class="sub">${TYPE[b.type] || 'Bed'} · ${sizeText(b)}${z ? ' · ' + esc((z.label || '').replace(/\s*\(guess\)/i, '').toLowerCase()) : ''}</p></div>${phs.length > 1 ? `<span class="planned">${phs.length} crops in a row</span>` : b.locked ? '<span class="note">Locked</span>' : ''}</div>`;
  const strip = seasonStrip(b, UI.year); if (strip) h += `<div style="margin-top:10px">${strip}</div>`;
  h += `<div class="pchips">${ps.map(p => `<button class="pchip" style="--c:${info(p).color}" data-act="plant" data-id="${esc(p.id)}">${icon(info(p).c, 26)}${esc(info(p).label)}</button>`).join('') || '<span class="note">Nothing planned yet</span>'}</div>`;
  h += `<div class="actions">${isBed(b) ? '<button class="btn green" data-act="planner">Open bed</button>' : ''}<button class="btn" data-act="addplant">Add plant</button>${b.locked ? '' : '<button class="btn" data-act="place">Move</button>'}</div>`;
  if (isRound(b)) h += bedIdeasHTML(b);
  else h += `<p class="note" style="margin-top:10px">Ideas for this bed are inside Open bed.</p>`;
  return h;
}
function editSheet(b) {
  let h = `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px"><h2>${esc(b.name)}</h2><span class="note">${b.type === 'bag' ? 'Size in gallons' : b.locked ? 'Locked' : 'Drag a handle to resize'}</span></div>`;
  if (b.type === 'bag') h += `<div class="sizes" role="radiogroup" aria-label="Bag size in gallons" style="margin-top:8px">${BAGS.map(([g]) => `<button class="vchip" role="radio" aria-pressed="${N(b.gal, 5) === g}" aria-checked="${N(b.gal, 5) === g}" data-act="gal" data-g="${g}" aria-label="${g} gallons">${g}</button>`).join('')}</div>`;
  else if (b.type === 'pot') h += `<div class="row" style="align-items:center;margin-top:8px"><span style="flex:0 0 auto;font-weight:800">Pot size</span><button class="btn icon" data-act="potsz" data-d="-1" aria-label="Smaller">−</button><b style="flex:0 0 auto;font-size:20px">${Math.round(N(b.w) * 12)} in</b><button class="btn icon" data-act="potsz" data-d="1" aria-label="Bigger">+</button></div>`;
  else h += `<p class="sub" style="margin-top:2px">${sizeText(b)}</p>`;
  h += `<div class="actions">${isBed(b) ? '<button class="btn" data-act="size">Size</button>' : ''}<button class="btn" data-act="dup">Duplicate</button><button class="btn" data-act="locktog">${b.locked ? 'Unlock' : 'Lock'}</button><button class="btn danger" data-act="delbed">Delete</button></div>
  <details class="more"${UI.more ? ' open' : ''}><summary data-act="moretoggle">Name and type</summary>
  <label class="field">Name<input data-f="name" value="${esc(b.name)}"></label>
  <label class="field" style="margin-top:8px">Type<select data-f="type">${Object.entries(TYPE).map(([k, v]) => `<option value="${k}"${b.type === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
  ${isBed(b) ? `<label style="display:flex;align-items:center;gap:10px;min-height:44px"><input type="checkbox" data-f="round"${b.round ? ' checked' : ''} style="width:22px;height:22px"> Rounded ends</label>` : ''}</details>`;
  return h;
}
function sheetBody() {
  if (!UI.sel) {
    if (UI.edit) {
      const big = [['raised', 'Raised bed'], ['ground', 'In-ground bed'], ['movable', 'Movable bed'], ['bag', 'Grow bag'], ['pot', 'Pot']];
      return `<h2 style="font-size:22px">Add to the map</h2><p class="sub" style="margin-bottom:8px">New things appear in the middle of the map. Then drag them into place.</p><div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px">${big.map(([k, l]) => `<button class="btn${k === 'raised' ? ' green' : ''}" data-act="add" data-k="${k}">${l}</button>`).join('')}<button class="btn" data-act="addmenu">More items…</button></div>`;
    }
    const beds = S.beds.filter(b => inYear(b.id, UI.year).length);
    return `<h2>${viewTitle()} · ${esc(UI.year)}</h2><p class="sub">${S.beds.length} beds &amp; containers · ${beds.length} planted</p>
    ${gardenIdeasHTML()}<h3 style="font-size:17px;margin-top:16px">Beds &amp; containers</h3>
    <div class="list" style="padding:0;margin-top:10px">${S.beds.map(b => `<button class="lrow" data-act="select" data-id="${esc(b.id)}"><span class="ico" style="width:36px;height:36px;background:${isRound(b) ? 'var(--bag)' : 'var(--bed)'};border-radius:${isRound(b) ? '50%' : '8px'}"></span><span><span class="nm">${esc(b.name)}</span><span class="ds">${esc(bedSub(b, UI.year) || 'Nothing planned')}</span></span></button>`).join('')}</div>`;
  }
  const it = findItem(UI.sel.t, UI.sel.id); if (!it) { UI.sel = null; return sheetBody(); }
  if (UI.sel.t === 'feat') return featSheet(it);
  return UI.edit ? editSheet(it) : viewSheet(it);
}
function featSheet(f) {
  const k = f.kind; let size = '';
  if (!UI.edit) return `<h2>${esc(f.label || FKIND[k] || 'Item')}</h2><p class="sub">${FKIND[k] || 'Map item'}${f.locked ? ' · locked' : ''}</p><div class="actions">${f.locked ? '' : '<button class="btn" data-act="place">Move or change</button>'}<button class="btn" data-act="deselect">Close</button></div>`;
  if (k === 'tree') size = `<label class="field">Canopy across (ft)<input type="number" min="2" step="1" data-ff="canopy" value="${N(f.r, 5) * 2}"></label>`;
  else if (k === 'fence') { const dx = N(f.x2) - N(f.x), dy = N(f.y2) - N(f.y); size = `<label class="field">Length (ft)<input type="number" min="1" step=".5" data-ff="len" value="${r1(Math.hypot(dx, dy))}"></label><label class="field">Angle (°)<input type="number" step="5" data-ff="ang" value="${Math.round(Math.atan2(dy, dx) * 180 / Math.PI)}"></label>`; }
  else if (k !== 'door' && !f.pts) size = `<label class="field">Width (ft)<input type="number" min=".5" step=".5" data-ff="w" value="${r1(N(f.w))}"></label><label class="field">Length (ft)<input type="number" min=".5" step=".5" data-ff="h" value="${r1(N(f.h))}"></label>`;
  return `<h2>${esc(f.label || FKIND[k] || 'Item')}</h2><p class="sub">${FKIND[k] || 'Map item'}${f.locked ? ' · locked' : ''}</p>
  <label class="field" style="margin-top:10px">Label<input data-ff="label" value="${esc(f.label || '')}"></label>
  ${k === 'zone' ? `<label class="field" style="margin-top:8px">Light<select data-ff="sun">${[['full', 'Full sun'], ['part', 'Part sun'], ['shade', 'Shade']].map(([a, b]) => `<option value="${a}"${f.sun === a ? ' selected' : ''}>${b}</option>`).join('')}</select></label>` : ''}
  ${size ? `<div class="row" style="margin-top:8px">${size}</div>` : ''}
  <label style="display:flex;align-items:center;gap:10px;min-height:44px;margin-top:4px"><input type="checkbox" data-ff="locked"${f.locked ? ' checked' : ''} style="width:22px;height:22px"> Lock in place (taps go through to what's underneath)</label>
  <div class="actions"><button class="btn danger" data-act="delfeat">Delete</button><button class="btn" data-act="deselect">Done</button></div>`;
}

/* ---------------- render ---------------- */
function render() {
  const app = $('#app');
  const view = UI.tab === 'today' ? todayView() : UI.tab === 'yard' ? yardView() : UI.tab === 'calendar' ? calendarView() : UI.tab === 'seeds' ? seedsView() : settingsView();
  app.innerHTML = view;
  document.body.classList.toggle('yardmode', UI.tab === 'yard');
  document.querySelectorAll('.tabs button').forEach(b => { if (b.dataset.tab === UI.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  if (UI.tab === 'yard') { sizeYard(); drawMap(); const mb = $('#mapbox'); if (mb && !mb.__bound) { svg.addEventListener('pointerdown', onMapDown); svg.addEventListener('pointermove', onMapMove); svg.addEventListener('pointerup', onMapUp); svg.addEventListener('pointercancel', e => { ptrs.delete(e.pointerId); pinch = null; if (drag && drag.moved && drag.mode !== 'pan') { drag = null; commit(); } else { drag = null; drawMap(); } }); svg.addEventListener('wheel', onWheel, { passive: false }); mb.__bound = true; } }
  renderOv(); renderBS(); renderToast();
}
function renderOv() {
  const o = UI.ov, el = $('#ov'), y = el.firstElementChild ? el.firstElementChild.scrollTop : 0;
  if (!o) { el.innerHTML = ''; document.body.style.overflow = ''; return; }
  let h = '';
  if (o.t === 'planner') { const b = bedOf(o.id); h = b ? plannerOv(b) : ''; }
  else if (o.t === 'size') { const b = bedOf(o.id); h = b ? sizeOv(b) : ''; }
  else if (o.t === 'plant') { const p = plOf(o.id); h = p ? plantOv(p) : ''; }
  else if (o.t === 'crop') h = cropOv(o.k);
  else if (o.t === 'import') h = importOv();
  else if (o.t === 'notify') h = notifyOv();
  if (!h) { UI.ov = null; el.innerHTML = ''; return; }
  const same = el.dataset.key === o.t + ':' + (o.id || o.k);
  el.innerHTML = h; el.dataset.key = o.t + ':' + (o.id || o.k); document.body.style.overflow = 'hidden';
  if (same && el.firstElementChild) el.firstElementChild.scrollTop = y;
}
function renderBS() {
  const el = $('#bs'), k = UI.bs, old = el.querySelector('.bs'), sc = old && el.dataset.k === k + (UI.pick ? UI.pick.step : '') ? old.scrollTop : 0;
  const same = !!old && el.dataset.k === k + (UI.pick ? UI.pick.step : ''); el.dataset.k = k + (UI.pick ? UI.pick.step : '');
  el.innerHTML = !k ? '' : k === 'add' ? addMenuBS() : k === 'pick' ? pickerBS() : k === 'bed' ? bedPickBS() : k === 'newcrop' ? newCropBS() : '';
  const nw = el.querySelector('.bs'); if (nw && same) { nw.classList.add('still'); nw.scrollTop = sc; }
}
function updateList(id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; }

/* ---------------- actions ---------------- */
function newBed(k) {
  const [cx, cy] = UI.cam && svg ? camCenter().map(v => Math.round(v * 4) / 4) : [r1(vb()[0] + vb()[2] / 2), r1(vb()[1] + vb()[3] / 2)];
  const map = { raised: [8, 2, true], ground: [3, 6, false], movable: [2, 4, false] };
  if (k === 'bag') return { id: rid(), name: 'Grow bag', type: 'bag', gal: 5, x: cx - .5, y: cy - .5, w: 1, h: 1, notes: '' };
  if (k === 'pot') return { id: rid(), name: 'Pot', type: 'pot', x: cx - .6, y: cy - .6, w: 1.25, h: 1.25, notes: '' };
  const [w, h, round] = map[k]; return { id: rid(), name: TYPE[k], type: k, x: cx - w / 2, y: cy - h / 2, w, h, round, notes: '' };
}
function addFeature(k) {
  const [cx, cy] = UI.cam && svg ? camCenter().map(v => Math.round(v * 4) / 4) : [r1(vb()[0] + vb()[2] / 2), r1(vb()[1] + vb()[3] / 2)], Y = clone(yard());
  const f = { id: rid(), kind: k, label: { trellis: 'Trellis', zone: 'Full sun', tree: 'Tree', landmark: 'Water spigot', area: 'Yard section', paving: 'Path', building: 'Shed', carport: 'Carport', hedge: 'Bushes', fence: 'Fence', pond: 'Pond', firepit: 'Fire pit', door: 'Door' }[k] || '', x: cx - 2, y: cy - 2, w: 4, h: 4 };
  const SZ = { area: [12, 10], paving: [3, 10], building: [8, 8], carport: [12, 10], hedge: [6, 2], pond: [6, 4], zone: [10, 8], trellis: [8, .6], landmark: [1.5, 1.5] }[k];
  if (SZ) { f.w = SZ[0]; f.h = SZ[1]; f.x = cx - SZ[0] / 2; f.y = cy - SZ[1] / 2; }
  if (k === 'zone') f.sun = 'full'; if (k === 'fence') { f.x2 = f.x + 6; f.y2 = f.y; } if (k === 'tree') { f.x = cx; f.y = cy; f.r = 6; } if (k === 'door') { f.x = cx; f.y = cy; }
  Y.features.push(f); putYard(Y); return f;
}
function newPlanting(bedId, crop, variety, phase) {
  const c = cropByKey(crop) || {}, p = { id: rid(), year: +UI.year, bedId, crop: crop.startsWith('my:') ? '' : crop, variety: variety || '', qty: '', again: '' };
  if (N(phase) > 0 && !c.per) p.phase = N(phase);
  if (crop.startsWith('my:')) p.seedId = crop.slice(3);
  if (c.per) p.perennial = true;
  if (variety) rememberVariety(crop, variety);
  linkSeed(p); S.plantings.push(p); return p;
}
function paint(k, val) {
  const b = bedOf(UI.ov.id), L = ensureLayout(b), g = gridOf(b), a = acrossOf(b, L);
  let cells; if (a >= g.full) cells = L.cells = L.cells || {}; else { L.alt = L.alt || {}; cells = L.alt[a] = L.alt[a] || {}; }
  if (val) cells[k] = val; else delete cells[k];
}
let sqDrag = null;
function sqDown(e) {
  const sq = e.target.closest('.sq'); if (!sq || !UI.ov || UI.ov.t !== 'planner') return; e.preventDefault();
  const b = bedOf(UI.ov.id), lay = layoutOf(b.id, UI.year, UI.phase), cur = cellsOf(b, lay, acrossOf(b, lay))[sq.dataset.sq];
  const tool = UI.tool;
  sqDrag = { val: tool === 'erase' ? null : (cur === tool ? null : tool), first: sq.dataset.sq, moved: false, done: new Set([sq.dataset.sq]) };
  try { $('#sqgrid').setPointerCapture(e.pointerId); } catch (x) {}
  UI.sq = sq.dataset.sq; paint(sq.dataset.sq, sqDrag.val); renderOv();
}
function sqMove(e) {
  if (!sqDrag) return; const el = document.elementFromPoint(e.clientX, e.clientY), sq = el && el.closest && el.closest('.sq');
  if (sq && !sqDrag.done.has(sq.dataset.sq)) { sqDrag.done.add(sq.dataset.sq); paint(sq.dataset.sq, sqDrag.val); UI.sq = sq.dataset.sq; renderOv(); }
}
function sqUp() { if (!sqDrag) return; sqDrag = null; commit(); }
function copyLastYear(b) {
  const prevY = UI.year - 1, prev = S.plantings.filter(p => p.bedId === b.id && +p.year === prevY && !p.perennial);
  S.plantings = S.plantings.filter(p => !(p.bedId === b.id && +p.year === +UI.year && !p.perennial));
  const map = {}; prev.forEach(p => { const n = { ...clone(p), id: rid(), year: +UI.year, again: '', shift: 0 }; map[p.id] = n.id; S.plantings.push(n); });
  const pls = S.layouts.filter(l => l.bedId === b.id && +l.year === prevY); S.layouts = S.layouts.filter(l => !(l.bedId === b.id && +l.year === +UI.year));
  for (const pl of pls) { const nl = clone(pl), ph = N(pl.phase); nl.id = b.id + '_' + UI.year + (ph ? '_p' + ph : ''); nl.year = +UI.year; const remap = o => { for (const k in o) o[k] = map[o[k]] || null; for (const k in o) if (!o[k]) delete o[k]; };
    remap(nl.cells || {}); if (nl.alt) for (const a in nl.alt) remap(nl.alt[a]); S.layouts.push(nl); }
  UI.tool = null;
}
function backupText() { return JSON.stringify({ app: 'garden-planner', saved: new Date().toISOString(), settings: S.settings, yard: S.yard, beds: S.beds, plantings: S.plantings, seeds: S.seeds, layouts: S.layouts }, null, 1); }
const copyText = t => { if (APP) { try { GP.copy(t); return Promise.resolve(); } catch (e) { return Promise.reject(e); } } return navigator.clipboard.writeText(t); };
let restorePending = null;
function tryRestore(t) {
  let o; try { o = JSON.parse(t); } catch (e) { o = null; }
  const n = $('#rsNote');
  if (!o || typeof o !== 'object' || !('beds' in o) || !('plantings' in o)) { if (n) n.textContent = 'That isn’t a Garden Planner backup.'; return; }
  restorePending = o; UI.confirm = 'restore'; render(); const n2 = $('#rsNote'); if (n2) n2.textContent = `Backup found: ${(o.beds || []).length} beds & containers, ${(o.plantings || []).length} plantings. Tap again to replace what’s here.`;
}
window.__gpSaved = ok => { const n = $('#bkNote'); if (n) n.textContent = ok ? 'Backup saved.' : 'Backup wasn’t saved.'; };

document.addEventListener('click', e => {
  const tb = e.target.closest('.tabs button');
  if (tb) { UI.tab = tb.dataset.tab; UI.confirm = null; UI.edit = false; UI.layers = false; UI.search = ''; window.scrollTo(0, 0); render(); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, d = el.dataset;
  if (a !== UI.confirm && !['moretoggle'].includes(a)) { /* confirmations reset on other actions */ }
  const sel = UI.sel && findItem(UI.sel.t, UI.sel.id);
  switch (a) {
    case 'view': UI.view = d.v; UI.cam = null; render(); break;
    case 'sun': UI.sun = !UI.sun; render(); break;
    case 'zin': case 'zout': { if (!svg || !UI.cam) break; const m = mapPx(); zoomAt(m.l + m.w / 2, m.t + m.h / 2, a === 'zin' ? 1 / 1.5 : 1.5); break; }
    case 'zfit': UI.cam = null; drawMap(); break;
    case 'place': if (sel && !sel.locked) { UI.edit = true; UI.layers = false; showItem(sel); render(); } break;
    case 'editlayout': UI.edit = true; UI.layers = false; UI.search = ''; render(); break;
    case 'editdone': UI.edit = false; render(); break;
    case 'nudgeit': { if (sel && !sel.locked) { pushUndo(); moveItem(UI.sel.t, UI.sel.id, sel, +d.dx * .25, +d.dy * .25); save(); drawMap(); const ub = document.querySelector('[data-act="undo"]'); if (ub) ub.disabled = false; } break; }
    case 'undo': if (popUndo()) { UI.toast = null; renderToast(); if (UI.sel && !findItem(UI.sel.t, UI.sel.id)) UI.sel = null; commit(); } break;
    case 'layers': UI.layers = !UI.layers; render(); break;
    case 'sheetsize': UI.sheetBig = !UI.sheetBig; render(); break;
    case 'sresult': { UI.sel = { t: d.t, id: d.id }; UI.search = ''; UI.more = false; showItem(findItem(d.t, d.id)); render(); break; }
    case 'locktog': if (sel) { pushUndo(); applyTo(UI.sel.t, sel.id, it => { it.locked = !it.locked; }); commit(); } break;
    case 'settingsopen': if (UI.tab !== 'settings') UI.prevTab = UI.tab; UI.tab = 'settings'; UI.edit = false; window.scrollTo(0, 0); render(); break;
    case 'settingsback': UI.tab = UI.prevTab || 'today'; render(); break;
    case 'notifyopen': UI.notifyPerm = null; UI.ov = { t: 'notify', k: 'n' }; render(); break;
    case 'ntoggle': { const n = notifyS(); n[d.k] = !n[d.k]; S.settings = { ...sett(), notify: n }; if (n[d.k] && APP && window.GP && GP.requestNotify) try { GP.requestNotify(); } catch (x) {} save(); renderOv(); break; }
    case 'nask': if (APP && window.GP && GP.requestNotify) GP.requestNotify(); break;
    case 'nsettings': if (APP && window.GP && GP.openNotifySettings) GP.openNotifySettings(); break;
    case 'jobdone': { if (S.done[d.id]) delete S.done[d.id]; else S.done[d.id] = 1; commit(); break; }
    case 'jobopen': UI.ov = { t: 'plant', id: d.id }; render(); break;
    case 'seedmode': UI.seedMode = d.v; render(); break;
    case 'seedcat': UI.seedCat = d.c; render(); break;
    case 'seedmore': UI.expanded[d.k] = !UI.expanded[d.k]; updateList('slist', seedListHTML()); break;
    case 'seedplant': UI.ov = { t: 'crop', k: d.k }; UI.cropVar = d.v || null; UI.bs = 'bed'; render(); break;
    case 'calmode': UI.calMode = d.v; render(); break;
    case 'phase': UI.phase = +d.n; UI.tool = null; UI.sq = null; renderOv(); break;
    case 'phaseadd': { const b = bedOf(UI.ov.id), phs = phasesOf(b.id, UI.year).filter(ph => phaseName(b, ph)); UI.phase = phs.length ? Math.max(...phs) + 1 : 1; UI.tool = null; UI.sq = null;
      UI.pick = { bedId: b.id, step: 'crop', q: '', cat: 'All', sort: 'fit', f: {}, open: false }; UI.bs = 'pick'; renderOv(); renderBS(); break; }
    case 'locfind': findLocation(); break;
    case 'locpick': S.settings = { ...sett(), loc: { name: d.name, lat: +d.lat, lon: +d.lon } }; commit(); wxRefresh(true); break;
    case 'locoff': S.settings = { ...sett(), loc: null }; commit(); break;
    case 'addmenu': UI.bs = 'add'; renderBS(); break;
    case 'bsclose': UI.bs = null; UI.pick = null; renderBS(); break;
    case 'add': { pushUndo();
      if (['raised', 'ground', 'movable', 'bag', 'pot'].includes(d.k)) { const b = newBed(d.k); S.beds.push(b); UI.sel = { t: 'bed', id: b.id }; }
      else { const f = addFeature(d.k); UI.sel = { t: 'feat', id: f.id }; }
      UI.edit = true; UI.bs = null; UI.tab = 'yard'; commit(); break; }
    case 'select': UI.sel = { t: 'bed', id: d.id }; UI.more = false; showItem(bedOf(d.id)); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); break;
    case 'deselect': UI.sel = null; render(); break;
    case 'moretoggle': e.preventDefault(); UI.more = !UI.more; render(); break;
    case 'gal': if (sel) { pushUndo(); const s = BAGS.find(q => q[0] === +d.g); const r0 = N(sel.w) / 2, cx = N(sel.x) + r0, cy = N(sel.y) + r0; applyTo('bed', sel.id, it => { it.gal = s[0]; it.w = it.h = s[1] / 12; it.x = cx - it.w / 2; it.y = cy - it.w / 2; }); commit(); } break;
    case 'potsz': if (sel) { pushUndo(); const r0 = N(sel.w) / 2, cx = N(sel.x) + r0, cy = N(sel.y) + r0, inch = Math.max(4, Math.min(48, Math.round(N(sel.w) * 12) + (+d.d))); applyTo('bed', sel.id, it => { it.w = it.h = inch / 12; it.x = cx - it.w / 2; it.y = cy - it.w / 2; }); commit(); } break;
    case 'planner': if (sel) { UI.ov = { t: 'planner', id: sel.id }; UI.phase = mapPhase(sel); UI.sq = null; UI.tool = null; UI.confirm = null; render(); } break;
    case 'openplanner': { const b = bedOf(d.id); if (!b) break; if (isRound(b)) { UI.tab = 'yard'; UI.sel = { t: 'bed', id: b.id }; UI.ov = null; showItem(b); render(); break; } UI.ov = { t: 'planner', id: d.id }; UI.phase = mapPhase(b); UI.sq = null; UI.tool = null; render(); break; }
    case 'size': if (sel) { UI.ov = { t: 'size', id: sel.id }; render(); } break;
    case 'dup': if (sel) { pushUndo(); const n = { ...clone(sel), id: rid(), x: N(sel.x) + N(sel.w) + .5, locked: false, name: sel.name }; S.beds.push(n); UI.sel = { t: 'bed', id: n.id }; commit(); } break;
    case 'delbed': if (sel) { pushUndo(); toast(`Deleted ${sel.name}`, true); const id = sel.id; S.plantings = S.plantings.filter(p => p.bedId !== id); S.layouts = S.layouts.filter(l => l.bedId !== id); removeFrom('beds', id); UI.sel = null; commit(); } break;
    case 'delfeat': if (sel) { pushUndo(); toast(`Deleted ${sel.label || FKIND[sel.kind] || 'item'}`, true); const Y = clone(yard()); Y.features = Y.features.filter(f => f.id !== sel.id); putYard(Y); UI.sel = null; commit(); } break;
    case 'addplant': { const bid = UI.ov && UI.ov.t === 'planner' ? UI.ov.id : sel && sel.id; if (!bid) break; const bb = bedOf(bid); UI.pick = { bedId: bid, step: 'crop', q: '', cat: 'All', sort: 'fit', f: bb && isRound(bb) ? { fit: '1' } : {}, open: false }; UI.bs = 'pick'; renderBS(); break; }
    case 'pickcat': UI.pick.cat = d.c; renderBS(); break;
    case 'fopen': { const st = listSt(d.w); st.open = !st.open; d.w === 'pick' ? renderBS() : render(); break; }
    case 'fclear': { const st = listSt(d.w); st.f = {}; d.w === 'pick' ? renderBS() : render(); break; }
    case 'fset': { const st = listSt(d.w); st.f = st.f || {}; st.f[d.g] = st.f[d.g] === d.v ? '' : d.v; d.w === 'pick' ? renderBS() : render(); break; }
    case 'pickcrop': UI.pick.k = d.k; UI.pick.step = 'var'; UI.pick.v = ''; UI.pick.custom = ''; renderBS(); break;
    case 'pickback': UI.pick.step = 'crop'; renderBS(); break;
    case 'pickvar': UI.pick.v = d.v; UI.pick.custom = ''; renderBS(); break;
    case 'pickadd': { const t = ($('#pvIn') || {}).value; const v = (t && t.trim()) || UI.pick.v || ''; const p = newPlanting(UI.pick.bedId, UI.pick.k, v, UI.ov && UI.ov.t === 'planner' ? UI.phase : 0); if (UI.ov && UI.ov.t === 'planner') UI.tool = p.id; UI.bs = null; UI.pick = null; commit(); break; }
    case 'plant': UI.ov = { t: 'plant', id: d.id }; UI.confirm = null; render(); break;
    case 'ovback': window.gpBack(); break;
    case 'tool': UI.tool = d.id; renderOv(); break;
    case 'across': { const b = bedOf(UI.ov.id), L = ensureLayout(b); L.across = +d.n; UI.sq = null; commit(); break; }
    case 'copylast': { if (!S.plantings.some(p => p.bedId === UI.ov.id && +p.year === UI.year - 1 && !p.perennial)) { toast(`Nothing was planted here in ${UI.year - 1}`); break; } pushUndo(); copyLastYear(bedOf(UI.ov.id)); UI.phase = 0; toast(`Copied the ${UI.year - 1} plan`, true); commit(); break; }
    case 'nudge': { const b = bedOf(UI.ov.id); applyTo('bed', b.id, it => { const v = Math.max(6, Math.round(N(it[d.k]) * 12) + (+d.d)); it[d.k] = v / 12; }); commit(); break; }
    case 'preset': { const b = bedOf(UI.ov.id), tall = N(b.h) >= N(b.w); applyTo('bed', b.id, it => { it.w = tall ? +d.w : +d.l; it.h = tall ? +d.l : +d.w; }); commit(); break; }
    case 'roundtog': applyTo('bed', UI.ov.id, it => { it.round = !it.round; }); commit(); break;
    case 'turn': applyTo('bed', UI.ov.id, it => { const cx = N(it.x) + N(it.w) / 2, cy = N(it.y) + N(it.h) / 2; [it.w, it.h] = [it.h, it.w]; it.x = cx - N(it.w) / 2; it.y = cy - N(it.h) / 2; }); commit(); break;
    case 'setvar': { const p = plOf(UI.ov.id); p.variety = d.v; linkSeed(p); commit(); break; }
    case 'savevar': { const p = plOf(UI.ov.id), v = ($('#varIn').value || '').trim(); if (!v) break; p.variety = v; const c = cropOf(p); if (c.k) rememberVariety(c.k, v); linkSeed(p); commit(); break; }
    case 'shift': { const p = plOf(UI.ov.id); p.shift = N(p.shift) + (+d.d); commit(); break; }
    case 'delplant': { pushUndo(); const pdel = plOf(UI.ov.id); toast(`Removed ${pdel ? info(pdel).label : 'plant'}`, true); const id = UI.ov.id; S.plantings = S.plantings.filter(p => p.id !== id); S.layouts.forEach(l => { const clean = o => { for (const k in o) if (o[k] === id) delete o[k]; }; clean(l.cells || {}); if (l.alt) for (const a in l.alt) clean(l.alt[a]); }); window.gpBack(); save(); break; }
    case 'crop': UI.ov = { t: 'crop', k: d.k }; UI.cropVar = null; UI.confirm = null; render(); break;
    case 'cat': UI.cat = d.c; render(); break;
    case 'cropvar': UI.cropVar = UI.cropVar === d.v ? null : d.v; renderOv(); break;
    case 'addvar': { const v = ($('#cvIn').value || '').trim(), c = cropByKey(UI.ov.k); if (!v || !c) break; rememberVariety(c.k, v); UI.cropVar = v; commit(); break; }
    case 'plantin': UI.bs = 'bed'; renderBS(); break;
    case 'suggadd': UI.pick = { bedId: d.bed, step: 'var', k: d.k, v: '', custom: '', q: '', cat: 'All' }; UI.bs = 'pick'; renderBS(); break;
    case 'intobed': { const p = newPlanting(d.id, UI.ov.k, UI.cropVar || ''); UI.bs = null; UI.ov = { t: 'plant', id: p.id }; commit(); break; }
    case 'delcrop': { pushUndo(); toast('Deleted your plant', true); const id = UI.ov.k.slice(3); S.seeds = S.seeds.filter(s => s.id !== id); UI.ov = null; commit(); break; }
    case 'newcrop': UI.bs = 'newcrop'; renderBS(); break;
    case 'savecrop': {
      const name = ($('#ncName').value || '').trim(); if (!name) { $('#ncName').focus(); break; }
      const s = { id: rid(), custom: true, cropName: name, variety: name, cat: $('#ncCat').value, like: $('#ncLike').value, dtm: $('#ncD').value, sp: $('#ncSp').value, per: $('#ncPer').checked, notes: '' };
      S.seeds.push(s);
      pushUndo(); if (UI.pick && UI.pick.bedId) { UI.pick.k = 'my:' + s.id; UI.pick.step = 'var'; UI.pick.v = ''; UI.bs = 'pick'; }
      else { UI.bs = null; UI.ov = { t: 'crop', k: 'my:' + s.id }; }
      commit(); break; }
    case 'impopen': UI.imp = null; UI.ov = { t: 'import', k: 'import' }; UI.bs = null; render(); break;
    case 'impsheet': UI.imp.si = +d.i; impSetMap(); renderOv(); break;
    case 'impgo': UI.imp.done = runImport(); commit(); break;
    case 'impmine': UI.ov = null; UI.imp = null; UI.tab = 'seeds'; UI.seedMode = 'mine'; UI.seedCat = 'All'; UI.seedQ = ''; render(); break;
    case 'impagain': UI.imp.done = null; renderOv(); break;
    case 'delseed': { pushUndo(); toast('Removed the seed packet', true); S.seeds = S.seeds.filter(x => x.id !== d.id); S.plantings.forEach(p => { if (p.seedId === d.id) delete p.seedId; }); commit(); break; }
    case 'zonedates': { const z = ZONES[zone()]; S.settings = { ...sett(), lastFrost: z[0], firstFrost: z[1] }; commit(); break; }
    case 'theme': try { localStorage.setItem(TKEY, d.v); } catch (x) {} applyTheme(); render(); break;
    case 'savebk': { const dt = new Date(); GP.saveFile(`garden-backup-${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}.json`, backupText()); break; }
    case 'copybk': copyText(backupText()).then(() => { $('#bkNote').textContent = 'Copied. Paste it somewhere safe.'; }, () => { $('#bkNote').textContent = 'Copy didn’t work on this device.'; }); break;
    case 'restore': if (UI.confirm === 'restore' && restorePending) { importAll(restorePending); restorePending = null; UI.confirm = null; UI.sel = null; commit(); const n = $('#rsNote'); if (n) n.textContent = 'Restored.'; } else { const t = ($('#rsText').value || '').trim(); if (t) tryRestore(t); else $('#rsNote').textContent = 'Choose a backup file or paste backup text first.'; } break;
  }
});
document.addEventListener('change', e => {
  const el = e.target, sel = UI.sel && findItem(UI.sel.t, UI.sel.id);
  if (el.dataset.actChange === 'year') { UI.year = +el.value; UI.confirm = null; render(); return; }
  if (el.dataset.fsort) { listSt(el.dataset.fsort).sort = el.value; el.dataset.fsort === 'pick' ? renderBS() : render(); return; }
  if (el.id === 'impFile') { const f = el.files[0]; if (f) onImpFile(f); return; }
  if (el.id === 'impHead') { UI.imp.head = el.checked; impSetMap(); renderOv(); return; }
  if (el.dataset.impCol != null) { UI.imp.map[+el.dataset.impCol] = el.value; renderOv(); return; }
  if (el.dataset.impFix != null) { UI.imp.fix[el.dataset.impFix] = el.value; renderOv(); return; }
  if (el.hasAttribute('data-zone')) { const z = el.value; S.settings = { ...sett(), zone: z, lastFrost: ZONES[z][0], firstFrost: ZONES[z][1] }; commit(); return; }
  if (el.id === 'rsFile') { const f = el.files[0]; if (f) f.text().then(tryRestore); return; }
  if (el.hasAttribute('data-ntime')) { if (el.value) { S.settings = { ...sett(), notify: { ...notifyS(), time: el.value } }; save(); } return; }
  if (el.dataset.f && sel && UI.sel.t === 'bed') {
    const f = el.dataset.f; pushUndo();
    applyTo('bed', sel.id, it => {
      if (f === 'round' || f === 'locked') it[f] = el.checked;
      else if (f === 'type') { it.type = el.value; if (it.type === 'bag') { it.gal = N(it.gal, 5); const s = BAGS.find(q => q[0] === it.gal) || BAGS[3]; it.w = it.h = s[1] / 12; } else if (it.type === 'pot') { it.w = it.h = Math.min(N(it.w), N(it.h), 2); } else if (Math.max(N(it.w), N(it.h)) < 2) { it.w = 2; it.h = 4; } }
      else it[f] = el.value;
    });
    UI.more = true; commit(); return;
  }
  if (el.dataset.ff && sel && UI.sel.t === 'feat') {
    const f = el.dataset.ff; pushUndo();
    applyTo('feat', sel.id, x => {
      if (f === 'locked') { x.locked = el.checked; }
      else if (f === 'w' || f === 'h') x[f] = Math.max(.5, N(el.value, 1));
      else if (f === 'canopy') x.r = Math.max(1, N(el.value, 10) / 2);
      else if (f === 'len' || f === 'ang') { const dx = N(x.x2) - N(x.x), dy = N(x.y2) - N(x.y); const L = f === 'len' ? Math.max(.5, N(el.value, 6)) : Math.hypot(dx, dy), A = f === 'ang' ? N(el.value) * Math.PI / 180 : Math.atan2(dy, dx); x.x2 = r1(N(x.x) + L * Math.cos(A)); x.y2 = r1(N(x.y) + L * Math.sin(A)); }
      else x[f] = el.value;
    });
    if (f === 'locked' && el.checked) UI.sel = null;
    commit(); return;
  }
  if (el.dataset.dim && UI.ov && UI.ov.t === 'size') {
    applyTo('bed', UI.ov.id, it => { const cur = Math.round(N(it[el.dataset.dim]) * 12); const ft = Math.floor(cur / 12), inch = cur % 12; const v = el.dataset.u === 'ft' ? Math.max(0, N(el.value)) * 12 + inch : ft * 12 + Math.min(11, Math.max(0, N(el.value))); it[el.dataset.dim] = Math.max(6, v) / 12; });
    commit(); return;
  }
  if (el.dataset.pf && UI.ov && UI.ov.t === 'plant') { const p = plOf(UI.ov.id); p[el.dataset.pf] = el.value; save(); return; }
  if (el.dataset.s) { if (el.value) { S.settings = { ...sett(), [el.dataset.s]: el.value.slice(5) }; commit(); } return; }
  if (el.dataset.y) { const Y = clone(yard()); Y[el.dataset.y] = el.dataset.y === 'street' ? el.value : N(el.value, Y[el.dataset.y]); putYard(Y); commit(); return; }
});
document.addEventListener('input', e => {
  if (e.target.id === 'psearch') { UI.q = e.target.value; updateList('plist', cropListHTML('pl', 'crop')); }
  if (e.target.id === 'pkq' && UI.pick) { UI.pick.q = e.target.value; updateList('pklist', cropListHTML('pick', 'pickcrop')); }
  if (e.target.id === 'pvIn' && UI.pick) { UI.pick.custom = e.target.value; }
  if (e.target.id === 'ysearch') { UI.search = e.target.value; updateList('yresults', searchResults()); const yw = $('#yardwrap'); if (yw) yw.classList.toggle('popped', !!UI.search.trim() || UI.layers); }
  if (e.target.id === 'ssearch') { UI.seedQ = e.target.value; updateList('slist', seedListHTML()); }
});
document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('#sqgrid')) sqDown(e); });
document.addEventListener('pointermove', sqMove);
document.addEventListener('pointerup', sqUp);
document.addEventListener('pointercancel', sqUp);
let rzT = null;
window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => { if (UI.tab === 'yard') { sizeYard(); drawMap(); } if (UI.ov && UI.ov.t !== 'plant') renderOv(); }, 120); });

async function findLocation() {
  const q = (($('#locq') || {}).value || '').trim(), box = $('#locres'); if (!box) return;
  if (q.length < 2) { box.innerHTML = '<p class="note">Type a town or ZIP code.</p>'; return; }
  box.innerHTML = '<p class="note">Looking…</p>';
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`);
    const j = await r.json(), res = (j.results || []);
    box.innerHTML = res.length ? res.map(x => { const name = [x.name, x.admin1 && x.country_code === 'US' ? x.admin1 : x.country].filter(Boolean).join(', ');
      return `<button class="lrow" data-act="locpick" data-name="${esc(name)}" data-lat="${x.latitude}" data-lon="${x.longitude}"><span><span class="nm">${esc(name)}</span><span class="ds">${esc([x.admin2, x.postcodes && x.postcodes[0]].filter(Boolean).join(' · '))}</span></span></button>`; }).join('') : '<p class="note">No places found. Try the town name.</p>';
  } catch (e) { box.innerHTML = '<p class="note">Couldn’t search right now. Check the phone’s connection.</p>'; }
}
/* Android back button */
window.gpBack = () => {
  if (UI.bs) { UI.bs = null; UI.pick = null; renderBS(); return true; }
  if (UI.ov) { const o = UI.ov; UI.ov = null; UI.confirm = null; if (o.t === 'plant' && UI.tab === 'yard' && UI.sel) {} render(); return true; }
  if (UI.layers || UI.search) { UI.layers = false; UI.search = ''; render(); return true; }
  if (UI.edit) { UI.edit = false; render(); return true; }
  if (UI.sel) { UI.sel = null; render(); return true; }
  if (UI.tab === 'settings') { UI.tab = UI.prevTab || 'today'; render(); return true; }
  if (UI.tab !== 'today') { UI.tab = 'today'; render(); return true; }
  return false;
};

/* ---------------- start ---------------- */
applyTheme();
(async () => {
  if (!load()) { try { const r = await fetch('seed.json'); if (r.ok) { importAll(await r.json()); save(); } } catch (e) {} }
  { let ch = migrateSeeds(); if (migrateYard()) ch = true; for (const p of S.plantings) if (p.perennial === undefined && cropOf(p).per) { p.perennial = true; ch = true; } if (ch) save(); }
  if (window.__GPTEST) window.__T = { S, UI, render, save, isRound, inYear };
  if (takeNotifDone()) save();
  render();
  requestAnimationFrame(() => { if (UI.tab === 'yard' && svg && svg.clientWidth !== lastW) drawMap(); });
  wxRefresh(false); pushSchedule();
})();
})();
