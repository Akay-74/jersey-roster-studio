/* Jersey Roster Studio: user interface. Uses core.js (window.JerseyCore). */
{
const C = window.JerseyCore;
const $ = id => document.getElementById(id);
const SVGNS = 'http://www.w3.org/2000/svg';
const STORE = 'jrs-job-v1', FONTSTORE = 'jrs-fonts-v1';

const BUILTIN_FONTS = [
  ['graduate', 'Graduate (varsity block)', 'fonts/graduate.woff'],
  ['oswald', 'Oswald Bold (condensed)', 'fonts/oswald-bold.woff'],
  ['anton', 'Anton (tall block)', 'fonts/anton.woff'],
  ['teko', 'Teko SemiBold (sport)', 'fonts/teko-semibold.woff'],
  ['bebas', 'Bebas Neue', 'fonts/bebas-neue.woff'],
  ['russo', 'Russo One (rounded)', 'fonts/russo-one.woff'],
  ['stencil', 'Saira Stencil', 'fonts/saira-stencil.woff'],
  ['blackops', 'Black Ops One', 'fonts/black-ops-one.woff'],
  ['bungee', 'Bungee', 'fonts/bungee.woff'],
];
const fonts = {};      // id -> opentype font
const fontNames = {};  // id -> label
let customFonts = [];  // [{id,label,b64}]

let job = null;        // the whole saveable state
let cur = 0;           // current player index
let selId = null;      // selected element id
let view = 'one';
let zoom = { k: 1, cx: null, cy: null };
let tplHref = '';      // data URL used for the preview image
const undo = [];

// ---------- helpers ----------
const toastEl = $('toast'); let toastT;
function toast(msg, ms) { toastEl.textContent = msg; toastEl.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => toastEl.hidden = true, ms || 3200); }
function uid() { return 'e' + Math.random().toString(36).slice(2, 8); }
function b64FromBuf(buf) { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
function bufFromB64(b64) { const s = atob(b64); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; }
function utf8b64(str) { return b64FromBuf(new TextEncoder().encode(str).buffer); }
function readFile(file, as) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r[as](file); }); }
function rgbToHex(c) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : '#ffffff';
  return '#' + [m[1], m[2], m[3]].map(n => (+n).toString(16).padStart(2, '0')).join('');
}
const r1 = n => Math.round(n * 10) / 10;
const sel = () => job.elements.find(e => e.id === selId);
const fieldLabel = f => ({ name: 'Name', number: 'Number', size: 'Size' }[f] || f);
// Sizes are kept in mm. In inch mode the fields show and take inches.
const inInch = () => job && job.units === 'in';
const U = () => inInch() ? 25.4 : 1;
const uName = () => inInch() ? 'in' : 'mm';
const fmtLen = v => v == null || v === '' ? '' : (inInch() ? Math.round(v / 25.4 * 100) / 100 : r1(v));
const LEN_KEYS = new Set(['height', 'maxWidth', 'x', 'y', 'arc']);
function updateUnitLabels() {
  document.querySelectorAll('[data-ulabel]').forEach(n => { n.textContent = n.dataset.ulabel + ' (' + uName() + ')'; });
  $('uMm').setAttribute('aria-pressed', !inInch()); $('uIn').setAttribute('aria-pressed', inInch());
}

// ---------- persistence and undo ----------
function snapshot() { return JSON.stringify(job); }
let saveT;
function persist() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(STORE, snapshot()); } catch (e) { /* storage full or blocked: the job file still works */ } }, 300);
}
let lastSnap = null, undoT;
function changed(opts) {
  opts = opts || {};
  if (lastSnap !== null && !opts.noUndo) {
    clearTimeout(undoT);
    const prev = lastSnap;
    if (!undo.length || undo[undo.length - 1] !== prev) { undo.push(prev); if (undo.length > 60) undo.shift(); }
  }
  lastSnap = snapshot();
  $('undoBtn').disabled = !undo.length;
  persist();
  renderAll(opts);
}
function doUndo() {
  if (!undo.length) return;
  job = JSON.parse(undo.pop());
  lastSnap = snapshot();
  if (!job.elements.some(e => e.id === selId)) selId = job.elements[0] && job.elements[0].id;
  setTemplateHref();
  $('undoBtn').disabled = !undo.length;
  persist(); renderAll({ form: true });
  toast('Undone');
}
window.claude?.hot?.snapshot?.(() => ({ job, cur, selId, view }));

// ---------- fonts ----------
async function loadFonts() {
  await Promise.all(BUILTIN_FONTS.map(async ([id, label, url]) => {
    try { const r = await fetch(url); fonts[id] = opentype.parse(await r.arrayBuffer()); fontNames[id] = label; }
    catch (e) { console.warn('font', id, e); }
  }));
  try { customFonts = JSON.parse(localStorage.getItem(FONTSTORE) || '[]'); } catch (e) { customFonts = []; }
  for (const cf of customFonts) { try { fonts[cf.id] = opentype.parse(bufFromB64(cf.b64)); fontNames[cf.id] = cf.label; } catch (e) { } }
}
async function addFontFile(file) {
  const buf = await readFile(file, 'readAsArrayBuffer');
  let f;
  try { f = opentype.parse(buf); } catch (e) { toast('That font could not be read. Use TTF, OTF or WOFF (not WOFF2).'); return; }
  const id = 'u-' + C.safeName(file.name.replace(/\.\w+$/, '')).toLowerCase();
  fonts[id] = f; fontNames[id] = (f.names.fullName && (f.names.fullName.en || Object.values(f.names.fullName)[0])) || file.name;
  const entry = { id, label: fontNames[id], b64: b64FromBuf(buf) };
  customFonts = customFonts.filter(c => c.id !== id).concat([entry]);
  try { localStorage.setItem(FONTSTORE, JSON.stringify(customFonts)); } catch (e) { toast('Font added for this session. It was too big to remember after a reload.'); }
  job.fonts = Object.assign({}, job.fonts, { [id]: entry.b64 }); // travels inside saved job files
  const el = sel(); if (el) el.font = id;
  changed({ form: true });
  toast('Added ' + fontNames[id]);
}
function ensureJobFonts() {
  for (const [id, b64] of Object.entries(job.fonts || {})) {
    if (!fonts[id]) try { fonts[id] = opentype.parse(bufFromB64(b64)); fontNames[id] = fonts[id].names.fullName?.en || id; } catch (e) { }
  }
}

// ---------- template ----------
function setTemplateHref() {
  const t = job.template;
  if (!t) { tplHref = ''; return; }
  tplHref = t.kind === 'raster' ? t.dataUrl : 'data:image/svg+xml;base64,' + utf8b64(t.svgText);
}

/** Measure placeholder text (YOUR NAME, 08…) inside an SVG template. Runs in a shadow root so template CSS can't touch the page. */
function findPlaceholders(svgText, info) {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('This SVG could not be read.');
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:1000px;height:1000px;overflow:hidden';
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const live = document.importNode(doc.documentElement, true);
  live.setAttribute('width', '1000'); live.setAttribute('height', String(1000 * info.heightMm / info.widthMm));
  shadow.appendChild(live);
  const vb = info.viewBox, kx = info.widthMm / vb[2], ky = info.heightMm / vb[3];
  const rootInv = live.getScreenCTM().inverse();
  const toMm = (m, x, y) => {
    const p = live.createSVGPoint(); p.x = x; p.y = y;
    const u = p.matrixTransform(m).matrixTransform(rootInv);
    return [(u.x - vb[0]) * kx, (u.y - vb[1]) * ky];
  };
  const texts = Array.from(live.querySelectorAll('text'));
  const docTexts = Array.from(doc.querySelectorAll('text'));
  const found = [];
  texts.forEach((t, i) => {
    const s = (t.textContent || '').trim();
    let field = null;
    if (/^(your |player |jersey |back )?(name|naam)$|^player$|^name here$/i.test(s)) field = 'name';
    else if (/^\d{1,3}$/.test(s)) field = 'number';
    if (!field) return;
    const bb = t.getBBox(); const m = t.getScreenCTM();
    if (!bb.width || !m) return;
    const cs = getComputedStyle(t);
    const fsU = parseFloat(cs.fontSize) || bb.height / 1.15;
    const sub = t.querySelector('tspan');
    const yAttr = (sub && sub.y.baseVal.numberOfItems ? sub.y.baseVal.getItem(0).value : (t.y.baseVal.numberOfItems ? t.y.baseVal.getItem(0).value : 0));
    const cap = 0.716 * fsU;
    const [cx, cy] = toMm(m, bb.x + bb.width / 2, yAttr - cap / 2);
    const [, topY] = toMm(m, bb.x, yAttr - cap); const [, baseY] = toMm(m, bb.x, yAttr);
    const [lx] = toMm(m, bb.x, 0); const [rx] = toMm(m, bb.x + bb.width, 0);
    const capMm = Math.abs(baseY - topY);
    found.push({ field, text: s, x: cx, y: cy, height: capMm, width: Math.abs(rx - lx), fill: rgbToHex(cs.fill) });
    if (docTexts[i]) docTexts[i].remove();
  });
  host.remove();
  return { found, cleaned: found.length ? new XMLSerializer().serializeToString(doc.documentElement) : svgText };
}

function elementFrom(f, idx) {
  const isNum = f.field === 'number';
  return {
    id: uid(), field: f.field, label: (isNum ? (f.height > 120 ? 'Back number' : 'Front number') : 'Name'),
    x: r1(f.x), y: r1(f.y), height: r1(f.height), maxWidth: r1(isNum ? f.height * 1.7 : Math.max(f.width, f.height * 5)),
    font: isNum ? 'graduate' : 'oswald', fill: f.fill || '#ffffff', outlines: [], tracking: isNum ? 0 : 6, arc: 0,
    fit: 'squeeze', minSqueeze: 0.6, upper: true, join: 'miter', gang: true, visible: true,
  };
}

async function loadTemplateFile(file) {
  const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
  if (isSvg) {
    const text = await readFile(file, 'readAsText');
    applySvgTemplate(text, file.name, true);
  } else {
    const dataUrl = await readFile(file, 'readAsDataURL');
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('Image could not be read')); img.src = dataUrl; });
    const w = job.template ? job.template.widthMm : 600;
    job.template = { kind: 'raster', dataUrl, name: file.name, widthMm: w, heightMm: w * img.naturalHeight / img.naturalWidth, viewBox: [0, 0, img.naturalWidth, img.naturalHeight] };
    if (!job.elements.length) defaultElements();
    setTemplateHref(); zoom.k = 1; changed({ form: true });
    toast('Raster design loaded. Set the real page width in mm, then place the name and number.', 5000);
  }
}

function applySvgTemplate(text, name, announce) {
  let clean = C.sanitizeSvg(text);
  const info = C.svgInfo(clean);
  let res = { found: [], cleaned: clean };
  try { res = findPlaceholders(clean, info); } catch (e) { console.warn(e); }
  job.template = Object.assign({ kind: 'svg', svgText: res.cleaned, name }, info);
  job.found = res.found.map(f => ({ field: f.field, text: f.text }));
  if (res.found.length) {
    job.elements = res.found.map(elementFrom);
    // Two numbers: the bigger one is the back number.
    const nums = job.elements.filter(e => e.field === 'number').sort((a, b) => b.height - a.height);
    if (nums.length > 1) { nums[0].label = 'Back number'; nums.slice(1).forEach(n => n.label = 'Front number'); }
  } else if (!job.elements.length) defaultElements();
  selId = job.elements[0] && job.elements[0].id;
  setTemplateHref(); zoom.k = 1;
  changed({ form: true });
  if (announce) toast(res.found.length ? 'Found ' + res.found.length + ' placeholder spots and replaced them with live name and number.' : 'No placeholder text found. Drag the name and number into place.', 5000);
}

function defaultElements() {
  const t = job.template || { widthMm: 600, heightMm: 700 };
  job.elements = [
    Object.assign(elementFrom({ field: 'name', x: t.widthMm / 2, y: t.heightMm * 0.25, height: Math.min(60, t.heightMm * 0.07), width: t.widthMm * 0.4, fill: '#ffffff' }), { outlines: [{ color: '#10223a', width: 2 }] }),
    Object.assign(elementFrom({ field: 'number', x: t.widthMm / 2, y: t.heightMm * 0.5, height: Math.min(200, t.heightMm * 0.25), fill: '#ffffff' }), { outlines: [{ color: '#10223a', width: 3 }] }),
  ];
  selId = job.elements[0].id;
}

async function loadSample() {
  const [svg, csv] = await Promise.all([fetch('samples/sample-jersey.svg').then(r => r.text()), fetch('samples/sample-roster.csv').then(r => r.text())]);
  job.players = C.parseRosterText(csv).players;
  sampleKey = rosterKey(job.players);
  job.elements = [];
  applySvgTemplate(svg, 'sample-jersey.svg', false);
  // House style for the sample: orange and navy outlines on the numbers, a slight arch on the name.
  for (const e of job.elements) {
    if (e.field === 'number') { e.outlines = [{ color: '#F26B1D', width: e.height > 120 ? 5 : 2.5 }, { color: '#0B1B30', width: e.height > 120 ? 3 : 1.5 }]; }
    if (e.field === 'name') { e.arc = 900; e.outlines = [{ color: '#0B1B30', width: 1.5 }]; }
  }
  selId = job.elements[0] && job.elements[0].id;
  changed({ form: true, noUndo: true });
}

// ---------- roster ----------
async function importRosterFile(file) {
  let res;
  if (/\.(xlsx|xls|ods)$/i.test(file.name)) {
    const wb = XLSX.read(await readFile(file, 'readAsArrayBuffer'), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    res = C.rowsToPlayers(rows);
  } else res = C.parseRosterText(await readFile(file, 'readAsText'));
  if (!res.players.length) { toast('No players found in that file.'); return; }
  job.players = res.players; cur = 0;
  changed();
  toast('Imported ' + res.players.length + ' players' + (res.headerFound ? '' : ' (no header row, columns guessed)') + '.');
}

// ---------- rendering: stage ----------
const stage = $('stage');
function layFor(p) { return p ? C.layoutPlayer(job, p, fonts) : []; }
function playerOr() { return job.players[cur] || { name: 'Your Name', number: '8', size: 'L', qty: 1, extra: {} }; }

function setViewBox() {
  const t = job.template || { widthMm: 600, heightMm: 700 };
  const W = t.widthMm, H = t.heightMm;
  if (zoom.k <= 1 || zoom.cx == null) { stage.setAttribute('viewBox', [-W * 0.02, -H * 0.02, W * 1.04, H * 1.04].map(r1).join(' ')); return; }
  const w = W / zoom.k, h = H / zoom.k;
  stage.setAttribute('viewBox', [zoom.cx - w / 2, zoom.cy - h / 2, w, h].map(r1).join(' '));
}

function renderStage() {
  const t = job.template;
  const p = playerOr();
  const lays = layFor(p);
  let s = '';
  if (t) s += '<rect x="0" y="0" width="' + t.widthMm + '" height="' + t.heightMm + '" fill="#ffffff"/><image x="0" y="0" width="' + t.widthMm + '" height="' + t.heightMm + '" preserveAspectRatio="none" href="' + tplHref + '"/>';
  lays.forEach(({ el, lay, scale }) => {
    const isSel = el.id === selId;
    let g = '<g class="el' + (isSel ? ' sel' : '') + '" data-id="' + el.id + '">';
    if (isSel && el.maxWidth) {
      const mw = el.maxWidth * scale, hh = el.height * scale;
      g += '<rect class="guide" x="' + (el.x - mw / 2) + '" y="' + (el.y - hh / 2) + '" width="' + mw + '" height="' + hh + '"/>';
    }
    g += C.elementMarkup(el, lay, scale, 'stage-' + el.id);
    const bb = lay.bbox || { x: el.x - 20, y: el.y - 10, w: 40, h: 20 };
    const pad = C.outlineTotal(el, scale) + 2;
    g += '<rect class="box" x="' + (bb.x - pad) + '" y="' + (bb.y - pad) + '" width="' + (bb.w + 2 * pad) + '" height="' + (bb.h + 2 * pad) + '" fill="transparent"/>';
    s += g + '</g>';
  });
  stage.innerHTML = s;
  setViewBox();
}

// drag to move
let drag = null;
stage.addEventListener('pointerdown', e => {
  const g = e.target.closest('.el');
  const pt = svgPoint(e);
  if (g) {
    const el = job.elements.find(x => x.id === g.dataset.id); if (!el) return;
    if (selId !== el.id) { selId = el.id; renderForm(); renderChips(); }
    drag = { mode: 'el', el, ox: pt.x - el.x, oy: pt.y - el.y, moved: false };
  } else if (zoom.k > 1) {
    drag = { mode: 'pan', sx: pt.x, sy: pt.y, cx: zoom.cx, cy: zoom.cy };
  } else return;
  stage.setPointerCapture(e.pointerId);
  e.preventDefault();
});
stage.addEventListener('pointermove', e => {
  if (!drag) return;
  const pt = svgPoint(e);
  if (drag.mode === 'el') {
    drag.el.x = r1(pt.x - drag.ox); drag.el.y = r1(pt.y - drag.oy); drag.moved = true;
    renderStage(); syncXY();
  } else {
    zoom.cx = drag.cx - (pt.x - drag.sx); zoom.cy = drag.cy - (pt.y - drag.sy);
    setViewBox();
    // pointer coords moved with the viewBox; reset anchor
    const p2 = svgPoint(e); drag.sx = p2.x; drag.sy = p2.y; drag.cx = zoom.cx; drag.cy = zoom.cy;
  }
});
const endDrag = () => { if (drag && drag.mode === 'el' && drag.moved) changed({ stage: true }); else if (drag && drag.mode === 'el') renderStage(); drag = null; };
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
function svgPoint(e) { const p = stage.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(stage.getScreenCTM().inverse()); }
$('canvasWrap').addEventListener('keydown', e => {
  const el = sel(); if (!el) return;
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!k) return;
  const step = e.shiftKey ? 10 : 1;
  el.x = r1(el.x + k[0] * step); el.y = r1(el.y + k[1] * step);
  e.preventDefault(); changed({ stage: true });
});
function zoomBy(f) {
  const t = job.template || { widthMm: 600, heightMm: 700 };
  const el = sel();
  if (zoom.k <= 1 || zoom.cx == null) { zoom.cx = el ? el.x : t.widthMm / 2; zoom.cy = el ? el.y : t.heightMm / 2; }
  zoom.k = Math.min(12, Math.max(1, zoom.k * f));
  setViewBox();
}
$('zoomIn').onclick = () => zoomBy(1.6);
$('zoomOut').onclick = () => zoomBy(1 / 1.6);
$('zoomFit').onclick = () => { zoom.k = 1; setViewBox(); };

// ---------- rendering: all players grid ----------
function renderGrid() {
  const grid = $('grid');
  if (view !== 'all') return;
  const t = job.template; if (!t) { grid.textContent = 'Load a design first.'; return; }
  const issues = C.checkRoster(job, fonts);
  grid.innerHTML = job.players.map((p, i) => {
    let s = '<svg viewBox="0 0 ' + t.widthMm + ' ' + t.heightMm + '"><rect width="' + t.widthMm + '" height="' + t.heightMm + '" fill="#fff"/><image width="' + t.widthMm + '" height="' + t.heightMm + '" preserveAspectRatio="none" href="' + tplHref + '"/>';
    layFor(p).forEach(({ el, lay, scale }) => { s += C.elementMarkup(el, lay, scale, 'g' + i + el.id); });
    s += '</svg>';
    const warn = issues[i].filter(x => x.level !== 'info').length;
    return '<button class="card" data-i="' + i + '">' + s + '<div class="cap"><b>' + C.escXml(p.number || '–') + '</b>' + C.escXml(p.name || '(no name)') + '<span>' + C.escXml(p.size || '') + (warn ? ' ⚠' : '') + '</span></div></button>';
  }).join('') || '<p class="small">Add players in step 2.</p>';
}
$('grid').addEventListener('click', e => { const c = e.target.closest('.card'); if (!c) return; cur = +c.dataset.i; renderAll(); $('sPrev').scrollIntoView?.({ behavior: 'smooth', block: 'center' }); });
function setView(v) {
  view = v;
  $('viewOne').setAttribute('aria-pressed', v === 'one'); $('viewAll').setAttribute('aria-pressed', v === 'all');
  $('canvasWrap').hidden = v !== 'one';
  renderGrid();
}
$('viewOne').onclick = () => setView('one');
$('viewAll').onclick = () => setView('all');

// ---------- player picker ----------
function renderPicker() {
  const s = $('playerSel');
  s.innerHTML = job.players.map((p, i) => '<option value="' + i + '">' + (i + 1) + '. ' + C.escXml((p.number ? '#' + p.number + ' ' : '') + (p.name || '(no name)') + (p.size ? ' · ' + p.size : '')) + '</option>').join('') || '<option>Sample text (no roster yet)</option>';
  if (cur >= job.players.length) cur = Math.max(0, job.players.length - 1);
  s.value = String(cur);
  $('rosterCount').textContent = job.players.length;
}
$('playerSel').onchange = e => { cur = +e.target.value; renderStage(); renderRosterHighlight(); scheduleSimple(); };
$('prevP').onclick = () => { if (!job.players.length) return; cur = (cur - 1 + job.players.length) % job.players.length; renderPicker(); renderStage(); renderRosterHighlight(); scheduleSimple(); };
$('nextP').onclick = () => { if (!job.players.length) return; cur = (cur + 1) % job.players.length; renderPicker(); renderStage(); renderRosterHighlight(); scheduleSimple(); };

// ---------- design tab ----------
function renderDesign() {
  const t = job.template;
  $('tplInfo').textContent = t ? (t.name || 'design') + ' · ' + r1(t.widthMm) + ' × ' + r1(t.heightMm) + ' mm' + (t.kind === 'raster' ? ' · picture, used as a mock-up' : ' · vector') + (t.unitsGuessed ? ' · size guessed at 96 dpi, check the width' : '') : 'No design loaded.';
  $('tplW').value = t ? fmtLen(t.widthMm) : '';
  $('tplH').value = t ? fmtLen(t.heightMm) : '';
  $('tplW').step = inInch() ? 0.1 : 1;
  updateUnitLabels();
  const fb = $('foundBox');
  if (job.found && job.found.length) fb.innerHTML = '<div class="found">Placeholders found and made live: ' + job.found.map(f => '“' + C.escXml(f.text) + '” → ' + fieldLabel(f.field).toLowerCase()).join(', ') + '. Their text was removed from the design.</div>';
  else fb.innerHTML = '';
  $('gradeOn').checked = !!job.gradingOn;
  $('gradeBox').innerHTML = Object.entries(job.grading).map(([s, v]) => '<label>' + C.escXml(s) + '<input type="number" step="1" min="50" max="200" data-size="' + C.escXml(s) + '" value="' + Math.round(v * 100) + '" inputmode="numeric">%</label>').join('');
  $('labelsOn').checked = !!job.labels;
}
$('tplIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await loadTemplateFile(f); } catch (err) { toast(err.message || 'That design could not be read.'); } };
$('tplSample').onclick = () => loadSample().then(() => toast('Sample design and 14-player roster loaded.'));
$('tplW').onchange = e => {
  const t = job.template, w = parseFloat(e.target.value) * U(); if (!t || !(w > 0)) return;
  const k = w / t.widthMm;
  t.widthMm = w; t.heightMm = t.heightMm * k;
  for (const el of job.elements) { el.x *= k; el.y *= k; el.height *= k; el.maxWidth *= k; (el.outlines || []).forEach(o => o.width *= k); }
  t.unitsGuessed = false;
  changed({ form: true });
};
$('gradeOn').onchange = e => { job.gradingOn = e.target.checked; changed(); };
$('gradeBox').addEventListener('change', e => { const s = e.target.dataset.size; if (!s) return; job.grading[s] = Math.max(0.5, Math.min(2, (parseFloat(e.target.value) || 100) / 100)); changed(); });
$('addSize').onclick = () => { const s = $('newSize').value.trim().toUpperCase(); if (!s) return; job.grading[s] = 1; $('newSize').value = ''; changed(); };
$('labelsOn').onchange = e => { job.labels = e.target.checked; changed(); };

// ---------- roster tab ----------
function renderRoster() {
  const issues = C.checkRoster(job, fonts);
  $('rosterBody').innerHTML = job.players.map((p, i) => {
    const iss = issues[i].map(x => '<span class="' + x.level + '">' + C.escXml(x.msg) + '</span>').join(' · ');
    return '<tr data-i="' + i + '"' + (i === cur ? ' class="cur"' : '') + '><td class="i">' + (i + 1) + '</td>' +
      '<td><input data-k="name" aria-label="Name, row ' + (i + 1) + '"></td><td class="no"><input data-k="number" inputmode="numeric" aria-label="Number, row ' + (i + 1) + '"></td>' +
      '<td class="sz"><input data-k="size" aria-label="Size, row ' + (i + 1) + '"></td><td class="q"><input data-k="qty" inputmode="numeric" aria-label="Quantity, row ' + (i + 1) + '"></td>' +
      '<td class="x"><button class="del" data-del="' + i + '" aria-label="Remove row ' + (i + 1) + '">×</button></td></tr>' +
      (iss ? '<tr class="issrow"><td></td><td colspan="5"><span class="iss">' + iss + '</span></td></tr>' : '');
  }).join('');
  // values set as properties, never as markup
  $('rosterBody').querySelectorAll('tr[data-i]').forEach(tr => {
    const p = job.players[+tr.dataset.i];
    tr.querySelectorAll('input').forEach(inp => { inp.value = inp.dataset.k === 'qty' ? (p.qty || 1) : (p[inp.dataset.k] || ''); });
  });
  const sum = C.sizeSummary(job.players);
  const total = Object.values(sum).reduce((a, b) => a + b, 0);
  $('sizeSum').innerHTML = total ? Object.entries(sum).map(([s, n]) => '<span>' + C.escXml(s) + ': ' + n + '</span>').join('') + '<span><b>Total ' + total + '</b></span>' : '';
}
function renderRosterHighlight() { $('rosterBody').querySelectorAll('tr[data-i]').forEach(tr => tr.classList.toggle('cur', +tr.dataset.i === cur)); }
$('rosterBody').addEventListener('change', e => {
  const inp = e.target; const tr = inp.closest('tr[data-i]'); if (!tr) return;
  const p = job.players[+tr.dataset.i]; const k = inp.dataset.k;
  p[k] = k === 'qty' ? Math.max(1, parseInt(inp.value, 10) || 1) : k === 'size' ? inp.value.trim().toUpperCase() : inp.value.trim();
  changed();
});
$('rosterBody').addEventListener('focusin', e => { const tr = e.target.closest('tr[data-i]'); if (tr && +tr.dataset.i !== cur) { cur = +tr.dataset.i; renderPicker(); renderStage(); renderRosterHighlight(); } });
$('rosterBody').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (!b) return; job.players.splice(+b.dataset.del, 1); changed(); });
$('addRow').onclick = () => { job.players.push({ name: '', number: '', size: 'L', qty: 1, extra: {} }); cur = job.players.length - 1; changed(); const ins = $('rosterBody').querySelectorAll('tr[data-i] input[data-k=name]'); ins[ins.length - 1]?.focus(); };
let clearArmed = 0;
$('clearRoster').onclick = e => {
  if (Date.now() - clearArmed > 4000) { clearArmed = Date.now(); e.target.textContent = 'Tap again to clear'; setTimeout(() => e.target.textContent = 'Clear all', 4000); return; }
  job.players = []; cur = 0; e.target.textContent = 'Clear all'; changed(); toast('Roster cleared. Undo brings it back.');
};
$('rosterIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await importRosterFile(f); } catch (err) { toast('That roster could not be read: ' + (err.message || err)); } };
function pasteRows(replace) {
  const res = C.parseRosterText($('pasteBox').value);
  if (!res.players.length) { toast('Nothing to add. Put one player per line: name, number, size.'); return; }
  job.players = replace ? res.players : job.players.concat(res.players);
  $('pasteBox').value = ''; changed(); toast((replace ? 'Roster replaced: ' : 'Added ') + res.players.length + ' players.');
}
$('pasteAdd').onclick = () => pasteRows(false);
$('pasteReplace').onclick = () => pasteRows(true);
$('rosterCsv').onclick = () => saveFile('roster.csv', new Blob([C.rosterToCSV(job.players)], { type: 'text/csv' }));

// ---------- text tab ----------
function renderChips() {
  $('elChips').innerHTML = job.elements.map(e => '<button class="chip" data-id="' + e.id + '" aria-pressed="' + (e.id === selId) + '">' + C.escXml(e.label || fieldLabel(e.field)) + (e.visible === false ? ' (hidden)' : '') + '</button>').join('');
  const cols = new Set(['name', 'number', 'size']);
  job.players.forEach(p => Object.keys(p.extra || {}).forEach(k => cols.add(k)));
  const nf = $('newField'); const keep = nf.value;
  nf.innerHTML = Array.from(cols).map(c => '<option value="' + C.escXml(c) + '">' + C.escXml(fieldLabel(c)) + '</option>').join('');
  if (keep) nf.value = keep;
}
$('elChips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; selId = c.dataset.id; sSel = selId; renderChips(); renderForm(); renderStage(); renderPreview(); });
$('addEl').onclick = () => {
  const t = job.template || { widthMm: 600, heightMm: 700 };
  const f = $('newField').value || 'name';
  const el = elementFrom({ field: f, x: t.widthMm / 2, y: t.heightMm / 2, height: f === 'number' ? 100 : 40, width: t.widthMm * 0.3, fill: '#ffffff' });
  el.label = fieldLabel(f) + ' ' + (job.elements.filter(x => x.field === f).length + 1);
  job.elements.push(el); selId = el.id; changed({ form: true });
};
$('fontIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await addFontFile(f); };

const FORM = [
  ['label', 'Label', 'text'],
  ['field', 'Prints', 'field'],
  ['font', 'Font', 'font'],
  ['height', 'Letter height (mm)', 'num', 1],
  ['maxWidth', 'Max width (mm)', 'num', 1],
  ['fit', 'Long names', 'select', [['squeeze', 'Squeeze letters, then shrink'], ['shrink', 'Shrink evenly']]],
  ['minSqueeze', 'Squeeze limit', 'select', [['0.5', '50%'], ['0.6', '60%'], ['0.7', '70%'], ['0.8', '80%'], ['1', 'Never squeeze']]],
  ['tracking', 'Letter spacing (%)', 'num', 1],
  ['arc', 'Arch radius (mm)', 'num', 10],
  ['x', 'Centre X (mm)', 'num', 0.5],
  ['y', 'Centre Y (mm)', 'num', 0.5],
  ['fill', 'Fill colour', 'color'],
];
function renderForm() {
  const el = sel(); const box = $('elForm');
  if (!el) { box.innerHTML = '<p class="note">No spot selected.</p>'; return; }
  let h = '';
  for (const [k, lab, type, extra] of FORM) {
    const id = 'f-' + k;
    let input;
    if (type === 'num') input = '<input type="number" id="' + id + '" data-k="' + k + '" step="' + (LEN_KEYS.has(k) && inInch() ? (k === 'arc' ? 0.5 : 0.05) : extra) + '" inputmode="decimal">';
    else if (type === 'text') input = '<input type="text" id="' + id + '" data-k="' + k + '">';
    else if (type === 'color') input = '<input type="color" id="' + id + '" data-k="' + k + '">';
    else if (type === 'font') input = '<select id="' + id + '" data-k="' + k + '">' + Object.keys(fonts).map(f => '<option value="' + C.escXml(f) + '">' + C.escXml(fontNames[f]) + '</option>').join('') + '</select>';
    else if (type === 'field') input = '<select id="' + id + '" data-k="' + k + '">' + Array.from($('newField').options).map(o => '<option value="' + C.escXml(o.value) + '">' + C.escXml(o.text) + '</option>').join('') + '</select>';
    else input = '<select id="' + id + '" data-k="' + k + '">' + extra.map(([v, t]) => '<option value="' + v + '">' + t + '</option>').join('') + '</select>';
    h += '<label class="f"><span>' + lab.replace('(mm)', '(' + uName() + ')') + '</span>' + input + '</label>';
  }
  h += '<label class="f"><span>Outlines</span><span><button class="btn small" id="addOl" type="button">Add outline</button></span></label><div id="olBox"></div>';
  h += '<label class="f"><span>Corners</span><select id="f-join" data-k="join"><option value="miter">Sharp</option><option value="round">Round</option></select></label>';
  h += '<div class="row" style="margin:8px 0"><label class="row" style="flex:none;gap:6px"><input type="checkbox" id="f-upper" data-k="upper" style="width:20px;height:20px;flex:none"> Capitals</label>' +
    '<label class="row" style="flex:none;gap:6px"><input type="checkbox" id="f-gang" data-k="gang" style="width:20px;height:20px;flex:none"> On gang sheet</label>' +
    '<label class="row" style="flex:none;gap:6px"><input type="checkbox" id="f-visible" data-k="visible" style="width:20px;height:20px;flex:none"> Print</label></div>';
  h += '<div class="row"><button class="btn small" id="centreX" type="button">Centre on page</button><button class="btn small" id="dupEl" type="button">Duplicate</button><button class="btn small" id="delEl" type="button">Delete spot</button></div>';
  h += '<p class="small" id="inchHint"></p>';
  box.innerHTML = h;
  for (const inp of box.querySelectorAll('[data-k]')) {
    const k = inp.dataset.k; const v = el[k];
    if (inp.type === 'checkbox') inp.checked = v !== false;
    else inp.value = v == null ? '' : (typeof v === 'number' ? (LEN_KEYS.has(k) ? fmtLen(v) : r1(v)) : v);
  }
  if (!fonts[el.font]) $('f-font').value = Object.keys(fonts)[0];
  $('f-minSqueeze').value = String(el.minSqueeze || 0.6);
  renderOutlines(); inchHint();
  $('addOl').onclick = () => { el.outlines = (el.outlines || []).concat([{ color: '#10223a', width: Math.max(1, r1(el.height * 0.03)) }]); changed({ form: true }); };
  $('centreX').onclick = () => { el.x = r1((job.template ? job.template.widthMm : 600) / 2); changed({ form: true }); };
  $('dupEl').onclick = () => { const c = JSON.parse(JSON.stringify(el)); c.id = uid(); c.label = (el.label || 'Spot') + ' copy'; c.x += 20; c.y += 20; job.elements.push(c); selId = c.id; changed({ form: true }); };
  $('delEl').onclick = () => { job.elements = job.elements.filter(x => x.id !== el.id); selId = job.elements[0] && job.elements[0].id; changed({ form: true }); toast('Spot deleted. Undo brings it back.'); };
}
function inchHint() { const el = sel(); if (el && $('inchHint')) $('inchHint').textContent = 'Letter height ' + r1(el.height) + ' mm = ' + (el.height / 25.4).toFixed(2) + ' in. Max width ' + r1(el.maxWidth) + ' mm = ' + (el.maxWidth / 25.4).toFixed(2) + ' in.'; }
function syncXY() { const el = sel(); if (!el || !$('f-x')) return; $('f-x').value = fmtLen(el.x); $('f-y').value = fmtLen(el.y); }
function renderOutlines() {
  const el = sel(); const box = $('olBox'); if (!box) return;
  box.innerHTML = (el.outlines || []).map((o, i) => '<div class="ol"><input type="color" data-ol="' + i + '" data-ok="color" aria-label="Outline ' + (i + 1) + ' colour"><input type="number" step="' + (inInch() ? 0.02 : 0.5) + '" min="0" data-ol="' + i + '" data-ok="width" inputmode="decimal" aria-label="Outline ' + (i + 1) + ' thickness in ' + (inInch() ? 'inches' : 'mm') + '"><button class="del" data-oldel="' + i + '" aria-label="Remove outline ' + (i + 1) + '">×</button></div>').join('') || '<p class="small">No outline.</p>';
  box.querySelectorAll('[data-ol]').forEach(inp => { const o = el.outlines[+inp.dataset.ol]; inp.value = inp.dataset.ok === 'color' ? o.color : fmtLen(o.width); });
}
$('elForm').addEventListener('input', e => {
  const el = sel(); if (!el) return; const t = e.target;
  if (t.dataset.ol !== undefined) {
    const o = el.outlines[+t.dataset.ol]; o[t.dataset.ok] = t.dataset.ok === 'width' ? Math.max(0, parseFloat(t.value) || 0) * U() : t.value;
    changed({ stage: true }); return;
  }
  const k = t.dataset.k; if (!k) return;
  if (t.type === 'checkbox') el[k] = t.checked;
  else if (t.type === 'number') { const v = parseFloat(t.value); if (isNaN(v)) return; el[k] = LEN_KEYS.has(k) ? v * U() : v; }
  else if (k === 'minSqueeze') el[k] = parseFloat(t.value);
  else el[k] = t.value;
  inchHint();
  changed({ stage: true, chips: k === 'label' || k === 'visible' });
});
$('elForm').addEventListener('click', e => { const b = e.target.closest('[data-oldel]'); if (!b) return; sel().outlines.splice(+b.dataset.oldel, 1); changed({ form: true }); });

// ---------- export ----------
const prog = v => { const w = Math.round(v * 100) + '%'; $('prog').style.width = w; $('sProg').style.width = w; };
const status = s => { $('status').textContent = s; $('sStatus').textContent = s; };
let dlNs;
async function downloadsNs() {
  if (dlNs !== undefined) return dlNs;
  if (!window.claude || !window.claude.use) return (dlNs = null);
  dlNs = await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 8000))]).catch(() => null);
  return dlNs;
}
async function saveFile(name, blob) {
  const ns = await downloadsNs();
  if (ns) {
    try { await ns.save({ filename: name, data: blob }); toast('Saved ' + name); return true; }
    catch (e) {
      if (e && e.code === 'declined') { toast('Download cancelled.'); return false; }
      if (e && e.code === 'host_unavailable') { toast('This app view cannot save files. Open the page in a browser or on a computer.', 6000); return false; }
      if (e && e.code === 'rate_limited') { toast('Another download is waiting for your answer.'); return false; }
      toast('Could not save ' + name + (e && e.code ? ' (' + e.code + ')' : ''));
      return false;
    }
  }
  if (window.claude && window.claude.use) { toast('Downloads are not available in this view. Open the page while signed in to Claude.', 6000); return false; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return true;
}
function jobBaseName() { return C.safeName((job.template && job.template.name || 'jersey').replace(/\.\w+$/, '')) || 'jersey'; }
const labelFont = () => fonts.oswald || fonts[Object.keys(fonts)[0]];
function exportJob() { return Object.assign({}, job, { template: $('withTpl').checked ? job.template : Object.assign({}, job.template, { svgText: '<svg viewBox="0 0 1 1"></svg>', kind: 'svg' }) }); }
function svgFor(j, p, i) { return C.playerSVG(j, p, i, fonts, { labelFont: labelFont(), noTemplate: !$('withTpl').checked }); }

let svgHost;
function svgElement(markup) {
  if (!svgHost) { svgHost = document.createElement('div'); svgHost.style.cssText = 'position:absolute;left:-99999px;top:0;width:10px;height:10px;overflow:hidden'; document.body.appendChild(svgHost); }
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const perr = doc.querySelector('parsererror');
  if (perr || doc.documentElement.localName !== 'svg') throw new Error('The page could not be built (' + ((perr && perr.textContent) || 'invalid SVG').replace(/\s+/g, ' ').slice(0, 160) + ')');
  const el = document.importNode(doc.documentElement, true);
  svgHost.appendChild(el);
  return el;
}
async function addSvgPage(pdf, markup, W, H, first) {
  if (!first) pdf.addPage([W, H], W > H ? 'landscape' : 'portrait');
  const el = svgElement(markup);
  try { await pdf.svg(el, { x: 0, y: 0, width: W, height: H }); } finally { el.remove(); }
}
function newPdf(W, H) { const { jsPDF } = window.jspdf; return new jsPDF({ unit: 'mm', format: [W, H], orientation: W > H ? 'landscape' : 'portrait', compress: true }); }
const tick = () => new Promise(r => setTimeout(r, 0));
let busy = false;
async function run(label, fn) {
  if (busy) return; busy = true; prog(0); status(label + '…');
  document.querySelectorAll('#p-export .btn, .dl').forEach(b => b.disabled = true);
  try { await fn(); } catch (e) { console.error(e); status('Export failed: ' + (e.message || e)); toast('Export failed: ' + (e.message || e), 6000); }
  finally { busy = false; document.querySelectorAll('#p-export .btn, .dl').forEach(b => b.disabled = false); renderSimple(); }
}
function needPlayers() { flushList(); if (!job.template) { toast('Load a design first.'); return false; } if (!job.players.length) { toast('Add at least one player first (step 2).'); return false; } return true; }

function exportAllPdf() { return needPlayers() && run('Building PDF', async () => {
  const j = exportJob(), W = j.template.widthMm, H = j.template.heightMm;
  const pdf = newPdf(W, H);
  for (let i = 0; i < j.players.length; i++) {
    await addSvgPage(pdf, svgFor(j, j.players[i], i), W, H, i === 0);
    prog((i + 1) / j.players.length); status('Page ' + (i + 1) + ' of ' + j.players.length); await tick();
  }
  const name = jobBaseName() + '_' + j.players.length + '-players.pdf';
  status('Saving ' + name);
  const ok = await saveFile(name, pdf.output('blob'));
  status(ok ? 'Done: ' + name + ', ' + j.players.length + ' pages at ' + r1(W) + ' × ' + r1(H) + ' mm.' : 'Not saved.');
}); }
$('expPdfAll').onclick = exportAllPdf;
async function zipPlayers(kind) {
  const j = exportJob(), W = j.template.widthMm, H = j.template.heightMm;
  const zip = new JSZip();
  for (let i = 0; i < j.players.length; i++) {
    const p = j.players[i], base = C.playerFileBase(p, i), svg = svgFor(j, p, i);
    if (kind === 'svg') zip.file(base + '.svg', '<?xml version="1.0" encoding="UTF-8"?>\n' + svg);
    else { const pdf = newPdf(W, H); await addSvgPage(pdf, svg, W, H, true); zip.file(base + '.pdf', pdf.output('arraybuffer')); }
    prog((i + 1) / j.players.length * 0.9); status('File ' + (i + 1) + ' of ' + j.players.length); await tick();
  }
  zip.file('production-list.csv', productionCsv());
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }, m => prog(0.9 + m.percent / 1000));
  const name = jobBaseName() + '_' + kind + '_' + j.players.length + '-players.zip';
  const ok = await saveFile(name, blob);
  status(ok ? 'Done: ' + name + '.' : 'Not saved.');
}
$('expZipPdf').onclick = () => needPlayers() && run('Building PDF files', () => zipPlayers('pdf'));
$('expZipSvg').onclick = () => needPlayers() && run('Building SVG files', () => zipPlayers('svg'));

function gangOpts() { return { width: job.gang.width, gap: job.gang.gap, maxLength: job.gang.length, mirror: job.gang.mirror, labels: job.gang.labels, margin: 10 }; }
function updateGangInfo() {
  try {
    if (!job.players.length) { $('gangInfo').textContent = ''; return; }
    const sheets = C.gangLayout(job, fonts, gangOpts());
    const pcs = sheets.reduce((a, s) => a + s.items.length, 0);
    const len = sheets.reduce((a, s) => a + s.height, 0);
    $('gangInfo').textContent = pcs + ' pieces on ' + sheets.length + ' sheet' + (sheets.length > 1 ? 's' : '') + ', ' + r1(len / 1000) + ' m (' + r1(len / 304.8) + ' ft) of roll in total.';
  } catch (e) { $('gangInfo').textContent = e.message; }
}
async function gang(kind) {
  const opt = gangOpts();
  const sheets = C.gangLayout(job, fonts, opt);
  if (!sheets.length) { toast('Nothing to put on the sheet.'); return; }
  const base = jobBaseName() + '_gang_' + Math.round(opt.width) + 'mm';
  if (kind === 'pdf') {
    const pdf = newPdf(sheets[0].width, sheets[0].height);
    for (let i = 0; i < sheets.length; i++) { await addSvgPage(pdf, C.gangSVG(sheets[i], opt, labelFont()), sheets[i].width, sheets[i].height, i === 0); prog((i + 1) / sheets.length); await tick(); }
    const ok = await saveFile(base + '.pdf', pdf.output('blob'));
    status(ok ? 'Done: ' + sheets.length + ' gang sheet page(s).' : 'Not saved.');
  } else if (sheets.length === 1) {
    const ok = await saveFile(base + '.svg', new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + C.gangSVG(sheets[0], opt, labelFont())], { type: 'image/svg+xml' }));
    status(ok ? 'Done: gang sheet SVG.' : 'Not saved.');
  } else {
    const zip = new JSZip();
    sheets.forEach((s, i) => zip.file(base + '_sheet' + (i + 1) + '.svg', C.gangSVG(s, opt, labelFont())));
    const ok = await saveFile(base + '.zip', await zip.generateAsync({ type: 'blob' }));
    status(ok ? 'Done: ' + sheets.length + ' gang sheets.' : 'Not saved.');
  }
  prog(1);
}
$('expGangPdf').onclick = () => needPlayers() && run('Packing gang sheet', () => gang('pdf'));
$('expGangSvg').onclick = () => needPlayers() && run('Packing gang sheet', () => gang('svg'));
for (const [id, k, num] of [['gangW', 'width', 1], ['gangGap', 'gap', 1], ['gangLen', 'length', 1], ['gangMirror', 'mirror', 0], ['gangLabels', 'labels', 0]]) {
  $(id).addEventListener('change', e => { job.gang[k] = num ? Math.max(0, parseFloat(e.target.value) || 0) * U() : e.target.checked; changed({ noRender: true }); updateGangInfo(); });
}
function productionCsv() {
  const issues = C.checkRoster(job, fonts);
  const esc = v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const lines = ['row,number,name,size,qty,text scale,file,notes'];
  job.players.forEach((p, i) => lines.push([i + 1, p.number, p.name, p.size, p.qty || 1, Math.round(C.gradeFor(job, p) * 100) + '%', C.playerFileBase(p, i), issues[i].map(x => x.msg).join('; ')].map(esc).join(',')));
  lines.push('');
  lines.push('size,count');
  Object.entries(C.sizeSummary(job.players)).forEach(([s, n]) => lines.push(esc(s) + ',' + n));
  return lines.join('\n') + '\n';
}
$('expList').onclick = () => needPlayers() && run('Writing list', async () => { const ok = await saveFile(jobBaseName() + '_production-list.csv', new Blob([productionCsv()], { type: 'text/csv' })); status(ok ? 'Done: production list.' : 'Not saved.'); prog(1); });
function renderExport() {
  $('gangW').value = fmtLen(job.gang.width); $('gangGap').value = fmtLen(job.gang.gap); $('gangLen').value = job.gang.length ? fmtLen(job.gang.length) : '';
  $('gangW').step = inInch() ? 0.5 : 10; $('gangGap').step = inInch() ? 0.05 : 1; $('gangLen').step = inInch() ? 1 : 50;
  updateUnitLabels();
  $('gangMirror').checked = !!job.gang.mirror; $('gangLabels').checked = !!job.gang.labels;
  updateGangInfo();
}

// ---------- job files ----------
$('jobSave').onclick = () => saveFile(jobBaseName() + '.jersey-job.json', new Blob([JSON.stringify(Object.assign({ app: 'jersey-roster-studio', version: 1 }, job))], { type: 'application/json' }));
$('jobIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await readFile(f, 'readAsText'));
    if (!j.elements || !j.players) throw new Error('not a job file');
    job = normalise(j); ensureJobFonts(); setTemplateHref(); cur = 0; selId = job.elements[0] && job.elements[0].id; zoom.k = 1;
    changed({ form: true }); toast('Opened job: ' + job.players.length + ' players.');
  } catch (err) { toast('That file is not a saved job.'); }
};
$('undoBtn').onclick = doUndo;
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); doUndo(); } });

// ---------- tabs ----------
// ---------- add-on panels ----------
$('a-export').addEventListener('toggle', e => { if (e.target.open) renderExport(); });
$('a-all').addEventListener('toggle', e => setView(e.target.open ? 'all' : 'one'));
$('a-text').addEventListener('toggle', e => { if (e.target.open) { if (sSel) selId = sSel; renderChips(); renderForm(); } });
function setUnits(u) { job.units = u; changed({ form: true, noUndo: true }); renderExport(); }
$('uMm').onclick = () => setUnits('mm');
$('uIn').onclick = () => setUnits('in');


// ---------- simple 3-step view ----------
let sampleKey = '';
const rosterKey = list => JSON.stringify((list || []).map(p => [p.name || '', p.number || '', p.size || '']));
// "Aarav Sharma 7" or "7 Aarav Sharma" (no comma) becomes "Aarav Sharma, 7".
function tidyLine(line) {
  if (/[,;\t]/.test(line)) return line;
  let m = /^\s*(.*\S)\s+#?(\d{1,3})(?:\s+(\S{1,4}))?\s*$/.exec(line);
  if (m && /\D/.test(m[1])) return m[1] + ',' + m[2] + (m[3] ? ',' + m[3] : '');
  m = /^\s*#?(\d{1,3})\s+(.*\S)\s*$/.exec(line);
  if (m) return m[2] + ',' + m[1];
  return line;
}
function listToPlayers(text) {
  // Typed by hand, one player per line. Each part is a number (1 to 3 digits), a size (S, M, XL, 2XL, YM…) or part of the name.
  const SIZE = /^(\d?x{0,3}[sml]|x{1,4}l|\dxl|y[sml]|youth ?[sml]?)$/i;
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const parts = tidyLine(raw).split(/[,;\t]/).map(x => x.trim()).filter(Boolean);
    if (!parts.length) continue;
    const p = { name: '', number: '', size: '', qty: 1, extra: {} };
    const name = [];
    for (const part of parts) {
      const n = /^#?(\d{1,3})$/.exec(part);
      if (n && !p.number) p.number = n[1];
      else if (SIZE.test(part) && !p.size && name.length) p.size = part.toUpperCase();
      else name.push(part);
    }
    p.name = name.join(' ');
    if (!p.number && parts.every(x => /^(player|name|player name|number|no\.?|jersey( no\.?| number)?|size|qty|quantity)$/i.test(x))) continue; // a header line such as "Name, Number"
    out.push(p);
  }
  return out;
}
function playersToList(list) {
  return list.map(p => [p.name, p.number, p.size].filter((v, i) => v || i < 2).join(', ').replace(/(, )+$/, '')).join('\n');
}
let listT = null;
function flushList() {
  if (listT === null) return;
  clearTimeout(listT); listT = null;
  {
    const old = job.players;
    const next = listToPlayers($('sList').value).map(p => {
      const was = old.find(o => o.name === p.name && String(o.number) === String(p.number));
      return was ? Object.assign(p, { qty: was.qty || 1, extra: was.extra || {} }) : p;
    });
    if (rosterKey(next) === rosterKey(old)) return;
    job.players = next;
    if (cur >= next.length) cur = Math.max(0, next.length - 1);
    changed();
  }
}
$('sList').addEventListener('input', () => { clearTimeout(listT); listT = setTimeout(() => { listT = 0; flushList(); }, 350); });
$('sList').addEventListener('blur', flushList);
$('sClear').onclick = () => {
  if (!job.players.length) return;
  job.players = []; cur = 0; $('sList').value = ''; changed();
  $('sList').focus();
  toast('List cleared. Write your players, one on each line.');
};
$('sTplIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await loadTemplateFile(f); } catch (err) { toast(err.message || 'That design could not be read.'); } };
$('sSample').onclick = () => { const keep = job.players.length && rosterKey(job.players) !== sampleKey ? job.players : null; loadSample().then(() => { if (keep) { job.players = keep; changed({ noUndo: true }); } toast('Sample jersey loaded.'); }); };
$('sRosterIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { await importRosterFile(f); } catch (err) { toast('That file could not be read. Try saving it as CSV or Excel again.'); } };
$('sBack').onclick = () => $('prevP').onclick();
$('sNext').onclick = () => $('nextP').onclick();
$('sPdf').onclick = () => { exportAllPdf(); };
$('sZipPdf').onclick = () => needPlayers() && run('Making a PDF for each player', () => zipPlayers('pdf'));
$('sZipJpg').onclick = () => needPlayers() && run('Making JPG pictures', zipJpgs);
$('sOnePdf').onclick = () => needPlayers() && run('Making this player\'s PDF', async () => {
  const j = exportJob(), W = j.template.widthMm, H = j.template.heightMm, p = j.players[cur];
  const pdf = newPdf(W, H); await addSvgPage(pdf, svgFor(j, p, cur), W, H, true); prog(1);
  const name = C.playerFileBase(p, cur) + '.pdf';
  status((await saveFile(name, pdf.output('blob'))) ? 'Done: ' + name : 'Not saved.');
});
$('sOneJpg').onclick = () => needPlayers() && run('Making this player\'s JPG', async () => {
  const j = exportJob(), p = j.players[cur];
  const { blob, dpi } = await jpgFor(j, p, cur); prog(1);
  const name = C.playerFileBase(p, cur) + '.jpg';
  status((await saveFile(name, blob)) ? 'Done: ' + name + ' (' + dpi + ' dpi)' : 'Not saved.');
});

// JPG at 300 dpi of true size, lowered only when the picture would be too big for the browser (phones allow about 16 million pixels; computers get up to 64 million).
const MAX_PX = (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 900) ? 16e6 : 64e6;
function jpgDpi(t) { const px = (dpi) => (t.widthMm / 25.4 * dpi) * (t.heightMm / 25.4 * dpi); let dpi = 300; while (dpi > 50 && px(dpi) > MAX_PX) dpi -= 10; return dpi; }
function setJfifDpi(buf, dpi) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF && b[3] === 0xE0 && b[6] === 0x4A && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46) {
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
  }
  return b;
}
async function jpgFor(j, p, i) {
  const t = j.template, dpi = jpgDpi(t);
  const w = Math.round(t.widthMm / 25.4 * dpi), h = Math.round(t.heightMm / 25.4 * dpi);
  const svg = svgFor(j, p, i).replace(/ width="[\d.]+mm" height="[\d.]+mm"/, ' width="' + w + '" height="' + h + '"');
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.decoding = 'sync';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('The picture could not be drawn')); img.src = url; });
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('The picture is too big for this browser')), 'image/jpeg', 0.92));
    cv.width = cv.height = 1;
    return { blob: new Blob([setJfifDpi(await blob.arrayBuffer(), dpi)], { type: 'image/jpeg' }), dpi };
  } finally { URL.revokeObjectURL(url); }
}
async function zipJpgs() {
  const j = exportJob(), zip = new JSZip(); let dpi = 300;
  for (let i = 0; i < j.players.length; i++) {
    const p = j.players[i], r = await jpgFor(j, p, i); dpi = r.dpi;
    zip.file(C.playerFileBase(p, i) + '.jpg', r.blob);
    prog((i + 1) / j.players.length * 0.95); status('Picture ' + (i + 1) + ' of ' + j.players.length); await tick();
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }); prog(1);
  const name = jobBaseName() + '_jpg_' + j.players.length + '-players.zip';
  status((await saveFile(name, blob)) ? 'Done: ' + name + ', ' + j.players.length + ' JPG pictures at ' + dpi + ' dpi.' : 'Not saved.');
}


// ---------- preview: tap to select, drag to move, corner dots to resize ----------
let sSel = null, sDrag = null;
const pz = { k: 1, cx: 0, cy: 0 };   // preview zoom
function prevView(t) {
  if (pz.k <= 1) return [0, 0, t.widthMm, t.heightMm];
  const w = t.widthMm / pz.k, h = t.heightMm / pz.k;
  pz.cx = Math.min(t.widthMm - w / 2, Math.max(w / 2, pz.cx)); pz.cy = Math.min(t.heightMm - h / 2, Math.max(h / 2, pz.cy));
  return [pz.cx - w / 2, pz.cy - h / 2, w, h];
}
const sPrevEl = $('sPrev');
function prevPt(e) { const p = sPrevEl.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(sPrevEl.getScreenCTM().inverse()); }
function renderPreview() {
  const t = job.template;
  if (!t) { sPrevEl.innerHTML = ''; return; }
  const p = playerOr();
  const box = sPrevEl.getBoundingClientRect();
  const vb = prevView(t);
  const mmPerPx = box.width ? vb[2] / box.width : vb[2] / 340;
  const R = 9 * mmPerPx;                // visible dot about 18 px across; the grab area is bigger
  const hit = 22 * mmPerPx;
  const sw = 2 * mmPerPx;
  let s = '<rect width="' + t.widthMm + '" height="' + t.heightMm + '" fill="#fff"/><image width="' + t.widthMm + '" height="' + t.heightMm + '" preserveAspectRatio="none" href="' + tplHref + '"/>';
  let top = '';
  layFor(p).forEach(({ el, lay, scale }) => {
    const isSel = el.id === sSel;
    const bb = lay.bbox || { x: el.x - 20, y: el.y - 10, w: 40, h: 20 };
    const pad = C.outlineTotal(el, scale) + 3 * mmPerPx;
    const bx = bb.x - pad, by = bb.y - pad, bw = bb.w + 2 * pad, bh = bb.h + 2 * pad;
    s += '<g class="sel-el" data-id="' + el.id + '" role="button" aria-label="' + C.escXml((el.label || fieldLabel(el.field)) + ': ' + (C.fieldValue(p, el.field) || 'empty')) + (isSel ? ', picked' : '') + '">' + C.elementMarkup(el, lay, scale, 'sp-' + el.id) +
      '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" fill="transparent"' + (isSel ? '' : ' stroke="#4fb3e8" stroke-width="' + sw * 0.6 + '" stroke-dasharray="' + sw * 3 + ' ' + sw * 2 + '"') + '/></g>';
    if (isSel) {
      if (el.field !== 'number' && el.maxWidth) {
        const mw = el.maxWidth * scale;
        top += '<rect x="' + (el.x - mw / 2) + '" y="' + by + '" width="' + mw + '" height="' + bh + '" fill="rgba(79,179,232,.08)" stroke="#4fb3e8" stroke-width="' + sw * 0.6 + '" stroke-dasharray="' + sw * 2 + ' ' + sw * 2 + '" pointer-events="none"/>';
        for (const side of [-1, 1]) top += '<rect class="hd" role="button" aria-label="' + (side < 0 ? 'Left' : 'Right') + ' side bar: name space" data-h="w" data-side="' + side + '" x="' + (el.x + side * mw / 2 - R * 0.55) + '" y="' + (el.y - R * 1.3) + '" width="' + R * 1.1 + '" height="' + R * 2.6 + '" rx="' + R * 0.5 + '" fill="#4fb3e8" stroke="#fff" stroke-width="' + sw + '"/>';
      }
      top += '<rect x="' + bx + '" y="' + by + '" width="' + bw + '" height="' + bh + '" fill="none" stroke="#ff7a1a" stroke-width="' + sw + '" pointer-events="none"/>';
      const o = R * 0.8; // dots sit just outside the corners so they don't hide the text
      for (const [cx, cy, nm] of [[bx - o, by - o, 'Top left'], [bx + bw + o, by - o, 'Top right'], [bx - o, by + bh + o, 'Bottom left'], [bx + bw + o, by + bh + o, 'Bottom right']]) top += '<g class="hd" role="button" aria-label="' + nm + ' corner dot: resize" data-h="c"><circle cx="' + cx + '" cy="' + cy + '" r="' + hit + '" fill="transparent"/><circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="#ff7a1a" stroke="#fff" stroke-width="' + sw + '"/></g>';
      const ew = 64 * mmPerPx, eh = 30 * mmPerPx;
      let ex = bx + bw + o + hit, ey = el.y - eh / 2;
      if (ex + ew > vb[0] + vb[2]) ex = bx - o - hit - ew;
      if (ex < vb[0]) { ex = Math.min(vb[0] + vb[2] - ew, Math.max(vb[0], bx + bw / 2 - ew / 2)); ey = by + bh + o + hit; }
      top += '<g class="edit-btn" role="button" aria-label="Edit text"><rect x="' + ex + '" y="' + ey + '" width="' + ew + '" height="' + eh + '" rx="' + eh / 2 + '" fill="#10223a" stroke="#fff" stroke-width="' + sw * 0.6 + '"/><text x="' + (ex + ew / 2) + '" y="' + (ey + eh * 0.68) + '" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-weight="700" font-size="' + eh * 0.5 + '" fill="#fff">✎ Edit</text></g>';
    }
  });
  sPrevEl.setAttribute('viewBox', vb.map(v => r1(v * 10) / 10).join(' '));
  $('pZoomOut').disabled = pz.k <= 1;
  sPrevEl.innerHTML = s + top;
}
let lastTap = { id: null, t: 0 };
sPrevEl.addEventListener('pointerdown', e => {
  if (!job.template) return;
  if (e.target.closest('.edit-btn')) { e.preventDefault(); startEdit(sSel); return; }
  const pt = prevPt(e);
  const hd = e.target.closest('.hd');
  const g = e.target.closest('.sel-el');
  const el = job.elements.find(x => x.id === (hd ? sSel : g && g.dataset.id));
  if (!el) {
    if (pz.k > 1) { sDrag = { mode: 'pan', sx: e.clientX, sy: e.clientY, cx: pz.cx, cy: pz.cy, moved: false }; sPrevEl.setPointerCapture(e.pointerId); e.preventDefault(); return; }
    if (sSel) { sSel = null; renderPreview(); } return;
  }
  const now = Date.now();
  if (!hd && lastTap.id === el.id && now - lastTap.t < 400) { lastTap = { id: null, t: 0 }; e.preventDefault(); sSel = el.id; startEdit(el.id); return; }
  lastTap = { id: hd ? null : el.id, t: now };
  if (sSel !== el.id) { sSel = el.id; selId = el.id; renderChips(); renderForm(); }
  const scale = C.gradeFor(job, playerOr());
  if (hd && hd.dataset.h === 'c') {
    sDrag = { mode: 'size', el, d0: Math.max(1, Math.hypot(pt.x - el.x, pt.y - el.y)), h0: el.height, w0: el.maxWidth, o0: (el.outlines || []).map(o => o.width) };
  } else if (hd) {
    sDrag = { mode: 'width', el, scale };
  } else sDrag = { mode: 'move', el, ox: pt.x - el.x, oy: pt.y - el.y };
  sDrag.moved = false;
  sPrevEl.setPointerCapture(e.pointerId);
  e.preventDefault();
  renderPreview();
});
sPrevEl.addEventListener('pointermove', e => {
  if (!sDrag) return;
  const pt = prevPt(e), el = sDrag.el, t = job.template;
  if (sDrag.mode === 'pan') {
    const r = sPrevEl.getBoundingClientRect(), k = (t.widthMm / pz.k) / (r.width || 1);
    pz.cx = sDrag.cx - (e.clientX - sDrag.sx) * k; pz.cy = sDrag.cy - (e.clientY - sDrag.sy) * k; sDrag.moved = true; renderPreview(); return;
  }
  if (sDrag.mode === 'move') {
    el.x = r1(Math.min(t.widthMm, Math.max(0, pt.x - sDrag.ox))); el.y = r1(Math.min(t.heightMm, Math.max(0, pt.y - sDrag.oy)));
  } else if (sDrag.mode === 'size') {
    const k = Math.min(20, Math.max(0.05, Math.hypot(pt.x - el.x, pt.y - el.y) / sDrag.d0));
    el.height = r1(Math.max(3, sDrag.h0 * k)); el.maxWidth = r1(Math.max(3, sDrag.w0 * k));
    (el.outlines || []).forEach((o, i) => { if (sDrag.o0[i] != null) o.width = r1(sDrag.o0[i] * k * 10) / 10; });
  } else {
    el.maxWidth = r1(Math.max(el.height, 2 * Math.abs(pt.x - el.x) / (sDrag.scale || 1)));
  }
  sDrag.moved = true;
  renderPreview();
});
const endPrevDrag = () => { if (!sDrag) return; const moved = sDrag.moved && sDrag.mode !== 'pan'; const pan = sDrag.mode === 'pan' && !sDrag.moved; sDrag = null; if (moved) changed({ form: true }); else { if (pan && sSel) sSel = null; scheduleSimple(); } };
function zoomPrev(f) {
  const t = job.template; if (!t) return;
  if (pz.k <= 1) { const el = job.elements.find(x => x.id === sSel); pz.cx = el ? el.x : t.widthMm / 2; pz.cy = el ? el.y : t.heightMm / 2; }
  pz.k = Math.min(8, Math.max(1, pz.k * f)); if (pz.k < 1.05) pz.k = 1;
  renderPreview();
}
$('pZoomIn').onclick = () => zoomPrev(1.8);
$('pZoomOut').onclick = () => zoomPrev(1 / 1.8);
sPrevEl.addEventListener('pointerup', endPrevDrag);
sPrevEl.addEventListener('pointercancel', endPrevDrag);
sPrevEl.addEventListener('dblclick', e => { const g = e.target.closest('.sel-el'); if (g) { e.preventDefault(); startEdit(g.dataset.id); } });
sPrevEl.addEventListener('keydown', e => {
  const el = job.elements.find(x => x.id === sSel); if (!el) return;
  if (e.key === 'Enter') { e.preventDefault(); startEdit(el.id); return; }
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (k) { el.x = r1(el.x + k[0] * (e.shiftKey ? 10 : 2)); el.y = r1(el.y + k[1] * (e.shiftKey ? 10 : 2)); e.preventDefault(); changed({ stage: true }); return; }
  if (e.key === '+' || e.key === '=' || e.key === '-') { const f = e.key === '-' ? 1 / 1.05 : 1.05; el.height = r1(el.height * f); el.maxWidth = r1(el.maxWidth * f); e.preventDefault(); changed({ stage: true }); }
});
window.addEventListener('resize', () => scheduleSimple());


// Edit the text of the tapped spot in place: it changes this player's name, number or other column.
function startEdit(id) {
  const el = job.elements.find(x => x.id === id); if (!el) return;
  closeEdit(true);
  if (!job.players.length) { job.players.push({ name: 'Your Name', number: '8', size: 'L', qty: 1, extra: {} }); cur = 0; }
  const p = job.players[cur];
  const lay = layFor(p).find(x => x.el.id === id);
  const wrap = $('sPrev').parentElement;
  const m = sPrevEl.getScreenCTM(), wb = wrap.getBoundingClientRect();
  const bb = (lay && lay.lay.bbox) || { x: el.x - 20, y: el.y - 10, w: 40, h: 20 };
  const a = sPrevEl.createSVGPoint(); a.x = bb.x; a.y = bb.y; const pa = a.matrixTransform(m);
  const b = sPrevEl.createSVGPoint(); b.x = bb.x + bb.w; b.y = bb.y + bb.h; const pb = b.matrixTransform(m);
  const box = document.createElement('div'); box.className = 'inedit'; box.id = 'inEdit';
  const w = Math.max(200, Math.min(wb.width - 8, pb.x - pa.x + 40));
  const left = Math.min(wb.width - w - 4, Math.max(4, (pa.x + pb.x) / 2 - wb.left - w / 2));
  const topPx = Math.max(4, (pa.y + pb.y) / 2 - wb.top - 26);
  box.style.cssText = 'left:' + left + 'px;top:' + topPx + 'px;width:' + w + 'px';
  const isNum = el.field === 'number';
  box.innerHTML = '<label class="sr" for="inEditBox">' + C.escXml(isNum ? 'Number' : fieldLabel(el.field)) + '</label><input id="inEditBox" type="text" autocomplete="off" ' + (isNum ? 'inputmode="numeric" maxlength="4"' : 'autocapitalize="words"') + '><button type="button" id="inEditOk">Done</button>';
  wrap.appendChild(box);
  const inp = $('inEditBox');
  inp.value = C.fieldValue ? C.fieldValue(p, el.field) : (el.field === 'name' ? p.name : el.field === 'number' ? p.number : (p.extra || {})[el.field] || '');
  const before = snapshot();
  const apply = () => {
    const v = inp.value.trim();
    if (el.field === 'name') p.name = v; else if (el.field === 'number') p.number = v; else if (el.field === 'size') p.size = v.toUpperCase(); else { p.extra = p.extra || {}; p.extra[el.field] = v; }
    renderPreview(); $('sWho').textContent = 'Player ' + (cur + 1) + ' of ' + job.players.length + ': ' + [p.name, p.number ? '#' + p.number : ''].filter(Boolean).join(' ');
  };
  inp.addEventListener('input', apply);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); closeEdit(); } if (e.key === 'Escape') { e.preventDefault(); job = JSON.parse(before); closeEdit(); } });
  $('inEditOk').addEventListener('pointerdown', e => { e.preventDefault(); closeEdit(); });
  inp.addEventListener('blur', () => setTimeout(() => closeEdit(), 120));
  inp.focus(); inp.select();
}
function closeEdit(silent) {
  const box = $('inEdit'); if (!box) return;
  box.remove();
  if (!silent) { changed({ form: true }); sPrevEl.focus({ preventScroll: true }); }
}

function plainProblems() {
  const out = [];
  const who = (p, i) => 'Player ' + (i + 1) + (p.name ? ' (' + p.name + ')' : '');
  const byNum = {};
  job.players.forEach((p, i) => { if (p.number) (byNum[p.number] = byNum[p.number] || []).push(p.name || 'player ' + (i + 1)); });
  const words = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
  for (const [n, names] of Object.entries(byNum)) if (names.length > 1) out.push((words[names.length] || names.length) + ' players have number ' + n + ': ' + names.join(', ') + '.');
  const hasName = job.elements.some(e => e.field === 'name' && e.visible !== false);
  const hasNum = job.elements.some(e => e.field === 'number' && e.visible !== false);
  job.players.forEach((p, i) => {
    if (!p.name && hasName) out.push(who(p, i) + ' has no name.');
    if (!p.number && hasNum) out.push(who(p, i) + ' has no number.');
    layFor(p).forEach(({ el, lay }) => {
      if (lay.missing.length) out.push(who(p, i) + ': this font cannot print ' + lay.missing.join(' ') + '. Change the font in Advanced options or type it differently.');
      const pct = Math.round(lay.squeeze * lay.shrink * 100);
      if (pct < 70) out.push(who(p, i) + ': the ' + (el.field === 'number' ? 'number' : 'name') + ' is long, so it is made smaller to fit. Check it in the preview.');
    });
  });
  return out;
}
function renderSimple() {
  const t = job.template;
  const info = $('sTplInfo');
  if (!t) info.textContent = 'No design yet.';
  else {
    const isSample = /^sample-jersey/.test(t.name || '');
    let msg = '✓ Using ' + (isSample ? 'the sample jersey' : (t.name || 'your design')) + '.';
    if (t.kind === 'raster') msg += ' This is a picture, good for a quick look. For a sharp print, upload the SVG file.';
    else if (!(job.found || []).length && !isSample) msg += ' The name and number are placed in the middle. You can move them in Advanced options.';
    else if (!isSample) msg += ' Found where the name and number go.';
    info.textContent = msg; info.className = 'okmsg';
  }
  const ta = $('sList');
  if (document.activeElement !== ta && listT === null && rosterKey(listToPlayers(ta.value)) !== rosterKey(job.players)) ta.value = playersToList(job.players);
  $('sSampleNote').hidden = !(sampleKey && rosterKey(job.players) === sampleKey);
  const n = job.players.length;
  $('sCount').textContent = n ? n + (n === 1 ? ' player' : ' players') + ', so the PDF will have ' + n + (n === 1 ? ' page.' : ' pages.') : 'No players yet. Write them in the box above.';
  const probs = plainProblems();
  const shown = probs.slice(0, 8);
  $('sProblems').innerHTML = probs.length ? '<div class="problems"><b>Please check:</b><ul>' + shown.map(x => '<li>' + C.escXml(x) + '</li>').join('') + (probs.length > shown.length ? '<li>And ' + (probs.length - shown.length) + ' more.</li>' : '') + '</ul></div>' : '';
  renderPreview();
  const p = job.players[cur];
  $('sWho').textContent = n ? 'Player ' + (cur + 1) + ' of ' + n + (p ? ': ' + [p.name, p.number ? '#' + p.number : ''].filter(Boolean).join(' ') : '') : 'Example';
  $('sBack').disabled = $('sNext').disabled = n < 2;
  const pe = job.elements.find(x => x.id === sSel);
  $('sPick').textContent = pe ? 'Picked: ' + (pe.label || fieldLabel(pe.field)) + ', letters ' + fmtLen(pe.height) + ' ' + uName() + ' tall' + (pe.field !== 'number' ? ', room ' + fmtLen(pe.maxWidth) + ' ' + uName() + ' wide' : '') + '. More settings in Add-ons, Text style.' : '';
  document.querySelectorAll('.dl').forEach(b => b.disabled = busy || !t || !n);
}

// ---------- render all ----------
function renderAll(opts) {
  opts = opts || {};
  if (opts.noRender) return;
  renderStage(); scheduleSimple();
  if (opts.stage) { if (opts.chips) renderChips(); scheduleSlow(); return; }
  renderPicker(); renderDesign(); renderChips();
  if (opts.form || !$('elForm').querySelector('[data-k]')) renderForm();
  renderRoster(); renderGrid();
}
let slowT, simpleT;
function scheduleSimple() { clearTimeout(simpleT); simpleT = setTimeout(renderSimple, 60); }
function scheduleSlow() { clearTimeout(slowT); slowT = setTimeout(() => { renderRoster(); renderGrid(); }, 250); }

function normalise(j) {
  j = j || {};
  return {
    template: j.template || null,
    elements: (j.elements || []).map(e => Object.assign({ outlines: [], tracking: 0, arc: 0, fit: 'squeeze', minSqueeze: 0.6, upper: true, join: 'miter', gang: true, visible: true }, e)),
    players: (j.players || []).map(p => Object.assign({ name: '', number: '', size: '', qty: 1, extra: {} }, p)),
    grading: j.grading || Object.assign({}, C.DEFAULT_GRADING),
    gradingOn: j.gradingOn !== undefined ? j.gradingOn : true,
    labels: j.labels !== undefined ? j.labels : true,
    gang: Object.assign({ width: 560, gap: 8, length: 1000, mirror: false, labels: true }, j.gang),
    found: j.found || [],
    fonts: j.fonts || {},
    units: j.units === 'in' ? 'in' : 'mm',
  };
}

async function start(data) {
  await loadFonts();
  try { sampleKey = rosterKey(C.parseRosterText(await (await fetch('samples/sample-roster.csv')).text()).players); } catch (e) { }
  let saved = data && data.job;
  if (!saved) { try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { saved = null; } }
  job = normalise(saved);
  ensureJobFonts();
  if (data && data.cur != null) cur = data.cur;
  if (data && data.view) view = data.view;
  if (!job.template) await loadSample();
  else { setTemplateHref(); selId = (data && data.selId) || (job.elements[0] && job.elements[0].id); lastSnap = snapshot(); renderAll({ form: true }); }
  setView(view);
  $('loading').remove();
}
if (location.hash === "#debug") window.__jrs = { svgFor, exportJob, addSvgPage, newPdf, svgElement, get job() { return job; } };
const hot = window.claude && window.claude.hot;
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
}
