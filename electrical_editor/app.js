'use strict';
/* global S:writable, simOff:writable, simOpen:writable */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => n === undefined || Number.isNaN(n) ? '?' : String(+(+n).toPrecision(4));
let view = { x: 40, y: 40, k: 1 }, sel = new Set(), undo = [], redo = [], handle = null, diskTime = 0, simOn = false, tab = 'inspect', issues = [], T = null, libFilter = '', saved = '', dragLib = null;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('msfsElec.' + k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem('msfsElec.' + k, JSON.stringify(v)); } catch (_) { /* private mode */ } } };

/* ===== State changes ===== */
const snap = () => JSON.stringify({ lines: S.lines, pos: S.pos, next: S.next });
function restore(t) { Object.assign(S, JSON.parse(t)); touch(); sel = new Set([...sel].filter(byId)); }
function edit(fn) {
  const before = snap(); fn(); touch();
  if (snap() !== before) { undo.push(before); if (undo.length > 100) undo.shift(); redo.length = 0; saveLayout(); }
  refresh();
}
function doUndo() { if (!undo.length) return; redo.push(snap()); restore(undo.pop()); saveLayout(); refresh(); }
function doRedo() { if (!redo.length) return; undo.push(snap()); restore(redo.pop()); saveLayout(); refresh(); }
const dirty = () => S && docText() !== saved;

/* ===== Tabs: each open file keeps its own document, view, selection, undo and file handle ===== */
let docs = [], cur = -1;
const BLANK = '[ELECTRICAL]\r\nmajor = 2\r\nminor = 3\r\n';
function stash() { if (cur >= 0 && docs[cur]) Object.assign(docs[cur], { S, view, sel, undo, redo, handle, diskTime, simOff, simOpen, saved, simOn, dirty: dirty() }); }
function fresh(h, time) { view = { x: 40, y: 40, k: 1 }; sel = new Set(); undo = []; redo = []; handle = h || null; diskTime = time || 0; simOff = new Set(); simOpen = new Set(); simOn = false; saved = docText(); }
function show(i) {
  if (i === cur || !docs[i]) return; stash(); cur = i; const d = docs[i];
  ({ S, view, sel, undo, redo, handle, diskTime, simOff, simOpen, saved, simOn } = d); touch(); hideMenu(); refresh();
}
function blankTab() { stash(); S = parseDoc(BLANK); touch(); fresh(); docs.push({ label: '' }); cur = docs.length - 1; refresh(); }
const docDirty = i => i === cur ? dirty() : docs[i].dirty;
const docName = i => (i === cur ? S : docs[i].S).name;
async function closeTab(i) {
  if (!docs[i]) return;
  if (docDirty(i) && !await ask('Close without saving?', `<p>${esc(tabLabels()[i])} has changes that were not saved.</p>`, 'Close')) return;
  if (i === cur) { docs.splice(i, 1); cur = -1; if (!docs.length) blankTab(); else show(Math.min(i, docs.length - 1)); }
  else { docs.splice(i, 1); if (i < cur) cur--; drawTabs(); }
  rememberTabs();
}
function tabLabels() { // files are usually all called systems.cfg, so repeats get a number until renamed
  const base = docs.map((d, i) => d.label || docName(i)), seen = {};
  return base.map(b => { const n = base.filter(x => x === b).length; seen[b] = (seen[b] || 0) + 1; return n > 1 ? b + ' (' + seen[b] + ')' : b; });
}
function drawTabs() {
  const L = tabLabels();
  $('#tabs').innerHTML = docs.map((d, i) => `<div class="tabi ${i === cur ? 'on' : ''}" role="tab" aria-selected="${i === cur}" tabindex="0" data-doc="${i}" title="${esc(docName(i) + (d.label ? ' · ' + d.label : '') + '\nDouble-click to rename the tab. Middle-click to close.')}"><span>${esc(L[i])}</span>${docDirty(i) ? '<b aria-label="unsaved">•</b>' : ''}<button data-close="${i}" aria-label="Close ${esc(L[i])}" title="Close">×</button></div>`).join('') + '<button id="tabNew" title="New tab" aria-label="New tab">+</button>';
}
async function renameTab(i) {
  if (!await ask('Rename tab', `<p>Only the tab label changes, not the file name.</p><input id="tabName" value="${esc(docs[i].label || '')}" placeholder="${esc(docName(i))}" style="width:100%" spellcheck="false">`, 'Rename')) return;
  docs[i].label = ($('#tabName') || {}).value.trim(); drawTabs(); rememberTabs();
}
function rememberTabs() { stash(); idb('put', docs.filter(d => d.handle).map(d => ({ h: d.handle, label: d.label || '' })), 'tabs'); }

/* ===== Layout memory (kept outside the cfg) ===== */
const layoutOf = () => Object.fromEntries(Object.entries(S.pos).filter(([i]) => byId(+i)).map(([i, p]) => [key(byId(+i)), [Math.round(p.x), Math.round(p.y)]]));
function saveLayout() {
  if (!S || !Object.keys(S.pos).length) return; const all = store.get('layouts', []), me = { file: S.name, keys: layoutOf(), t: Date.now() };
  const i = all.findIndex(l => l.file === S.name && overlap(l.keys, me.keys) > 0.5); if (i >= 0) all.splice(i, 1);
  all.unshift(me); store.set('layouts', all.slice(0, 20));
}
function overlap(a, b) { const A = Object.keys(a), n = A.filter(k => k in b).length, u = new Set([...A, ...Object.keys(b)]).size; return u ? n / u : 0; }
function applyLayout(keys) { let n = 0; for (const t of NODET) for (const e of entries(t)) { const p = keys[key(e)]; if (p) { S.pos[e.id] = { x: p[0], y: p[1] }; n++; } } return n; }
function initLayout() {
  const want = Object.fromEntries(NODET.flatMap(t => entries(t)).map(e => [key(e), 1]));
  const best = store.get('layouts', []).filter(l => l.file === S.name).map(l => [overlap(l.keys, want), l]).sort((a, b) => b[0] - a[0])[0];
  S.pos = {}; autoLayout(); if (best && best[0] > 0.5) applyLayout(best[1].keys);
}

/* ===== Geometry ===== */
const W = 176, SLOT = 13;
function size(e) {
  if (e.type !== 'bus') return { w: W, h: e.type === 'circuit' ? 40 : 50 };
  const n = sidesOf(e); return { w: 132, h: Math.max(46, 30 + SLOT * Math.max(n.L.length, n.R.length)) };
}
let G2 = null; // per-render geometry cache
function geo() {
  if (G2) return G2; G2 = { side: new Map(), slot: new Map(), size: new Map() };
  const cx = e => { const p = S.pos[e.id] || { x: 0 }; return p.x + (e.type === 'bus' ? 66 : W / 2); };
  for (const t of NODET) for (const e of entries(t)) G2.side.set(e.id, { L: [], R: [] });
  for (const l of entries('line')) { const { a, b } = lineEnds(l); if (!a || !b || a === b) continue; for (const [e, o] of [[a, b], [b, a]]) G2.side.get(e.id)[portSide(e, cx(o) >= cx(e))].push({ l, o }); }
  for (const [, s] of G2.side) for (const k of ['L', 'R']) s[k].sort((p, q) => (S.pos[p.o.id] || {}).y - (S.pos[q.o.id] || {}).y);
  return G2;
}
function portSide(e, right) { return e.type === 'circuit' || e.type === 'relay' ? 'L' : e.type === 'generator' || e.type === 'externalpower' ? 'R' : right ? 'R' : 'L'; }
const sidesOf = e => geo().side.get(e.id) || { L: [], R: [] };
function anchor(e, l) {
  const p = S.pos[e.id], z = size(e), s = sidesOf(e), k = s.L.some(x => x.l === l) ? 'L' : 'R', i = s[k].findIndex(x => x.l === l), n = s[k].length;
  const y = e.type === 'bus' ? p.y + 26 + (i + 0.5) * ((z.h - 30) / n) : p.y + z.h / 2;
  return { x: p.x + (k === 'R' ? z.w : 0), y, d: k === 'R' ? 1 : -1 };
}
function curveOf(A, B) {
  const r = Math.max(36, Math.min(140, Math.hypot(A.x - B.x, A.y - B.y) / 2)), c1 = A.x + A.d * r, c2 = B.x + B.d * r;
  return { d: `M${A.x} ${A.y}C${c1} ${A.y} ${c2} ${B.y} ${B.x} ${B.y}`, mx: (A.x + 3 * c1 + 3 * c2 + B.x) / 8, my: (A.y + B.y) / 2, fwd: B.x - A.x + (c2 - c1) >= 0 ? 1 : -1 };
}

/* ===== Automatic layout: tidy tree grown from the sources ===== */
function autoLayout() {
  const nodes = NODET.flatMap(t => entries(t)), nb = new Map(nodes.map(n => [n.id, []])); S.pos = {};
  for (const l of entries('line')) { const { a, b } = lineEnds(l); if (a && b && a !== b) { nb.get(a.id).push(b); nb.get(b.id).push(a); } }
  const seen = new Set(), kids = new Map(nodes.map(n => [n.id, []])), par = new Map(), roots = [];
  const grow = q => { while (q.length) { const n = q.shift(); if (n.type !== 'bus' && !TYPES[n.type].src) continue; for (const m of nb.get(n.id)) if (!seen.has(m.id)) { seen.add(m.id); kids.get(n.id).push(m); par.set(m.id, n); q.push(m); } } };
  const src = nodes.filter(n => TYPES[n.type].src && nb.get(n.id).length); src.forEach(n => seen.add(n.id)); roots.push(...src); grow(src.slice());
  for (;;) { const rest = nodes.filter(n => !seen.has(n.id) && nb.get(n.id).length).sort((a, b) => nb.get(b.id).length - nb.get(a.id).length); if (!rest.length) break; seen.add(rest[0].id); roots.push(rest[0]); grow([rest[0]]); }
  // a source whose bus was claimed by another source sits under that source
  const top = n => { while (par.has(n.id)) n = par.get(n.id); return n; };
  const lone = roots.filter(r => !kids.get(r.id).length), main = roots.filter(r => kids.get(r.id).length);
  const nl = new Map(nodes.map(n => [n.id, 0])); for (const n of nodes) nl.set(n.id, nb.get(n.id).length);
  const hh = n => n.type === 'bus' ? Math.max(46, 30 + SLOT * Math.max(1, kids.get(n.id).length, nl.get(n.id) - kids.get(n.id).length)) : n.type === 'circuit' ? 40 : 50;
  // loads directly on one bus: past 16 they go in two columns, the second shifted half a row so its wires run through the gaps
  const PITCH = 54, loads = n => kids.get(n.id).filter(m => m.type === 'circuit' || m.type === 'relay'), two = n => loads(n).length > 16, subs = n => two(n) ? kids.get(n.id).filter(m => !loads(n).includes(m)) : kids.get(n.id);
  const blockH = n => two(n) ? Math.ceil(loads(n).length / 2) * PITCH + 30 : 0;
  const span = new Map(), meas = n => { const k = subs(n), s = k.reduce((t, m) => t + meas(m), 0) + 14 * Math.max(0, k.length - 1) + blockH(n); const v = Math.max(hh(n), s) + (kids.get(n.id).length && n.type === 'bus' ? 14 : 0); span.set(n.id, v); return v; };
  const X = d => d * 330; let y = 0;
  const place = (n, d, y0) => {
    const s = span.get(n.id), k = subs(n).slice(); S.pos[n.id] = { x: X(d), y: Math.round(y0 + (s - hh(n)) / 2) };
    k.sort((a, b) => (a.type === 'bus') - (b.type === 'bus')); const tot = k.reduce((t, m) => t + span.get(m.id), 0) + 14 * Math.max(0, k.length - 1) + blockH(n); let c = y0 + (s - tot) / 2;
    if (two(n)) { loads(n).forEach((m, i) => { S.pos[m.id] = { x: X(d + 1) + (i % 2) * 210, y: Math.round(c + (i >> 1) * PITCH + (i % 2) * PITCH / 2) }; }); c += blockH(n); }
    for (const m of k) { place(m, d + 1, c); c += span.get(m.id) + 14; }
  };
  for (const r of main) {
    meas(r); const mine = lone.filter(l => nb.get(l.id).some(m => top(m) === r)), need = Math.max(span.get(r.id), hh(r) + mine.length * 128);
    place(r, 0, y + (need - span.get(r.id)) / 2); mine.forEach((l, i) => { S.pos[l.id] = { x: 0, y: S.pos[r.id].y + 64 * (i + 1) }; }); y += need + 44;
  }
  lone.filter(l => !S.pos[l.id]).forEach(l => { S.pos[l.id] = { x: 0, y }; y += 70; });
  let i = 0; for (const n of nodes) if (!S.pos[n.id]) { S.pos[n.id] = { x: (i % 6) * 200, y: y + 30 + Math.floor(i / 6) * 64 }; i++; }
}

/* ===== Drawing ===== */
const ICON = {
  generator: '<circle r="9"/><path d="M-5 0q2.5-6 5 0t5 0"/>', externalpower: '<path d="M-4-8v5M4-8v5M-7-3h14v3a7 7 0 0 1-14 0zM0 7v4"/>',
  battery: '<path d="M-9 0h5M-4-7V7M0-3V3M4-7V7M4 0h5"/>', relay: '<rect x="-6" y="-8" width="12" height="16"/><path d="M-6 5 6-5"/>',
  circuit: '<circle r="6.5"/><path d="M-4.6-4.6l9.2 9.2M4.6-4.6l-9.2 9.2"/>', bus: '' };
const chipText = e => e.type === 'breaker' ? fmt(num(e, 'RatedCurrent')) + 'A' : e.type === 'transformer' ? fmt(num(e, 'TargetVoltage')) + 'V' : '';
const CHIP = { breaker: 'M-4 3a4 4 0 0 1 8 0', diode: 'M-4-4v8l6-4zM3-4v8', transformer: 'M-5 0a2.5 4 0 1 1 5 0a2.5 4 0 1 1-5 0M0 0a2.5 4 0 1 1 5 0a2.5 4 0 1 1-5 0' };
const clip = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
function subline(e) {
  if (e.type === 'circuit') { const d = load(e); return (get(e, 'Type') || 'no type').replace(/^CIRCUIT_/i, '') + (d.V ? ' · ' + fmt(d.V) + 'V' : '') + (d.P ? ' ' + fmt(d.P) + 'W' : ''); }
  if (e.type === 'relay') return (boolv(get(e, 'DisconnectWhenPowered'), true) ? 'opens ' : 'closes ') + (get(e, 'ManagedLine') || 'nothing');
  if (e.type === 'battery') { const c = consumerOf(e); return (get(supplyOf(e), 'BatteryType') || 'LithiumIon') + ' ' + fmt(load(e).V) + 'V ' + fmt(num(c, 'Capacity')) + 'Ah'; }
  const s = supplyOf(e), p = num(s, 'PowerRating'); return supplyType(e) + ' ' + fmt(sourceVolts(e)) + 'V' + (p ? ' ' + fmt(p) + 'kVA' : '');
}
function voltState(e) { // '', live, low, over, dead
  if (!simOn) return ''; const v = T.V.get(e.id) || 0; if (!(v > 0)) return 'dead';
  if (e.type === 'circuit') { const d = load(e); if (v < d.min) return 'low'; if (d.V > 0 && v > d.V * 1.25) return 'over'; } return 'live';
}
function drawNode(e, bad) {
  const p = S.pos[e.id], z = size(e), v = voltState(e), cls = ['node', e.type, v, sel.has(e.id) ? 'sel' : '', bad ? 'bad-' + bad : ''].join(' ');
  let s = `<g class="${cls}" data-id="${e.id}" transform="translate(${p.x} ${p.y})"><title>${esc(e.type + '.' + e.index + '  ' + nm(e))}</title><rect class="box" width="${z.w}" height="${z.h}" rx="${e.type === 'bus' ? 2 : 6}"/>`;
  const vt = simOn ? `<text class="volt" x="${z.w - 8}" y="${e.type === 'bus' ? z.h - 8 : 17}" text-anchor="end">${fmt(T.V.get(e.id) || 0)}V</text>` : '';
  if (e.type === 'bus') s += `<rect class="bar" width="${z.w}" height="4"/><text class="nm" x="${z.w / 2}" y="20" text-anchor="middle">${esc(clip(nm(e), 17))}</text>${simOn ? vt : `<text class="sub" x="${z.w / 2}" y="${z.h - 7}" text-anchor="middle">bus.${e.index}</text>`}`;
  else s += `<g class="ico" transform="translate(18 ${z.h / 2})">${ICON[e.type]}</g><text class="nm" x="34" y="17">${esc(clip(nm(e), simOn ? 14 : 20))}</text><text class="sub" x="34" y="32">${esc(clip(subline(e), 25))}</text>${vt}`;
  if (simOn && TYPES[e.type].src) s += `<g class="sw ${simOff.has(key(e)) ? '' : 'on'}" data-sw="${e.id}" transform="translate(${z.w - 34} ${z.h - 18})"><rect width="26" height="13" rx="6.5"/><circle cx="${simOff.has(key(e)) ? 7 : 19}" cy="6.5" r="4.5"/></g>`;
  const ports = e.type === 'bus' || e.type === 'battery' ? 'LR' : portSide(e);
  for (const k of ports) s += `<circle class="port" data-port="${k}" cx="${k === 'R' ? z.w : 0}" cy="${e.type === 'bus' ? 14 : z.h / 2}" r="5"/>`;
  return s + '</g>';
}
function drawLine(l, bad) {
  const { a, b, c } = lineEnds(l); if (!a || !b || a === b) return '';
  const q = curveOf(anchor(a, l), anchor(b, l)), ch = chain(l), open = simOn && !T.closed.get(l.id), live = simOn && !open && Math.max(T.V.get(a.id), T.V.get(b.id)) > 0;
  let s = `<g class="wire ${sel.has(l.id) ? 'sel' : ''} ${bad ? 'bad-' + bad : ''} ${open ? 'open' : ''} ${simOn ? live ? 'live' : 'dead' : ''}" data-id="${l.id}"><title>${esc('line.' + l.index + '  ' + nm(l) + (c.tpl ? '\nvia ' + c.tpl : ''))}</title><path class="hit" d="${q.d}"/><path class="ln" d="${q.d}"/>`;
  if (ch.length) {
    const ws = ch.map(x => 22 + chipText(x.e).length * 6.2), tot = ws.reduce((t, w) => t + w + 3, -3); let x = q.mx - tot / 2;
    (q.fwd > 0 ? ch.map((y, i) => [y, ws[i]]) : ch.map((y, i) => [y, ws[i]]).reverse()).forEach(([y, w]) => {
      s += `<g class="chip ${y.e.type} ${y.via ? 'via' : ''}" transform="translate(${x} ${q.my - 9})"><title>${esc(y.e.type + ' ' + nm(y.e) + (y.via ? '\nfrom connection ' + nm(y.via) : ''))}</title><rect width="${w}" height="18" rx="4"/><path transform="translate(11 9)${y.e.type === 'diode' && q.fwd < 0 ? ' scale(-1 1)' : ''}" d="${CHIP[y.e.type]}"/><text x="19" y="13">${esc(chipText(y.e))}</text></g>`; x += w + 3;
    });
  } else if (open) s += `<text class="x" x="${q.mx}" y="${q.my + 5}" text-anchor="middle">✕</text>`;
  else s += `<path class="arr" transform="translate(${q.mx} ${q.my})${q.fwd < 0 ? ' scale(-1 1)' : ''}" d="M-3-4 4 0-3 4z"/>`;
  return s + '</g>';
}
function draw() {
  G2 = null; if (!S) return;
  const bad = new Map(); for (const i of issues) if (i.id && i.sev !== 'info' && !(bad.get(i.id) === 'error')) bad.set(i.id, i.sev);
  let i = 0; for (const t of NODET) for (const e of entries(t)) if (!S.pos[e.id]) S.pos[e.id] = { x: 40 + 20 * i, y: 40 + 20 * i++ };
  let s = entries('line').slice().sort((a, b) => sel.has(a.id) - sel.has(b.id)).map(l => drawLine(l, bad.get(l.id))).join('');
  for (const r of entries('relay')) { // dashed tie from a relay to the line it manages
    const l = resolve(get(r, 'ManagedLine'), ['line']); if (!l) continue; const { a, b } = lineEnds(l); if (!a || !b || a === b) continue;
    const q = curveOf(anchor(a, l), anchor(b, l)), p = S.pos[r.id]; s += `<path class="tie" d="M${p.x + W} ${p.y + 25}L${q.mx} ${q.my}"/>`;
  }
  s += NODET.flatMap(t => entries(t)).map(e => drawNode(e, bad.get(e.id))).join('');
  $('#world').innerHTML = s; setView();
}
function setView() {
  $('#world').setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`);
  const g = $('#grid'); g.setAttribute('patternTransform', `translate(${view.x} ${view.y}) scale(${view.k < 0.4 ? view.k * 5 : view.k})`); $('#zoom').textContent = Math.round(view.k * 100) + '%';
}
function bounds(ids) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const t of NODET) for (const e of entries(t)) { if (ids && !ids.has(e.id)) continue; const p = S.pos[e.id], z = size(e); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + z.w); y1 = Math.max(y1, p.y + z.h); } return x1 < x0 ? null : { x0, y0, x1, y1 }; }
function fit(ids, max) {
  const b = bounds(ids), r = $('#canvas').getBoundingClientRect(); if (!b || !r.width) return;
  view.k = Math.max(0.08, Math.min(max || 1.2, (r.width - 80) / (b.x1 - b.x0), (r.height - 80) / (b.y1 - b.y0))); view.x = (r.width - (b.x0 + b.x1) * view.k) / 2; view.y = (r.height - (b.y0 + b.y1) * view.k) / 2; setView();
}
function focusOn(id) {
  const e = byId(id); if (!e) return; sel = new Set([id]); let ids = [id];
  if (e.type === 'line') { const { a, b } = lineEnds(e); ids = [a, b].filter(Boolean).map(x => x.id); } else if (!TYPES[e.type].node) ids = [];
  if (ids.length) { const b = bounds(new Set(ids)), r = $('#canvas').getBoundingClientRect(); view.k = Math.max(view.k, 0.8); view.x = r.width / 2 - (b.x0 + b.x1) / 2 * view.k; view.y = r.height / 2 - (b.y0 + b.y1) / 2 * view.k; }
  refresh();
}

/* ===== Panels ===== */
function refresh() {
  if (!S) return; issues = check(); T = trace(false); draw(); drawLib(); drawPanel(); drawBar();
}
function drawBar() {
  const n = c => issues.filter(i => i.sev === c).length, v = version();
  drawTabs(); document.title = (dirty() ? '• ' : '') + (tabLabels()[cur] || S.name) + ' – Electrical editor';
  $('#badge').innerHTML = n('error') || n('warn') ? (n('error') ? `<b class="error">${n('error')}</b>` : '') + (n('warn') ? `<b class="warn">${n('warn')}</b>` : '') : '';
  $('#ver').value = v.major === 2 && v.minor !== undefined ? '2.' + v.minor : ''; $('#bUndo').disabled = !undo.length; $('#bRedo').disabled = !redo.length;
  $('#bSave').disabled = !dirty(); $('#bSim').setAttribute('aria-pressed', simOn);
  $('#legend').hidden = !simOn; if (simOn) {
    const c = entries('circuit'), st = c.map(voltState), k = x => st.filter(y => y === x).length;
    $('#legend').innerHTML = `<span class="live">${k('live')} powered</span><span class="low">${k('low')} undervolt</span><span class="over">${k('over')} overvolt</span><span class="dead">${k('dead')} dead</span>${T.stable ? '' : '<span class="over">A relay is interrupting its own supply</span>'}<button id="simReset">Reset switches</button><em>Click lines to open or close them. Voltages are an estimate from the SDK rules, not the sim’s solver.</em>`;
  }
  $('#empty').hidden = entries().length > 0;
}
function drawLib() {
  const q = low(libFilter);
  $('#libs').innerHTML = LIBS.map(t => {
    const L = entries(t).filter(e => !q || low(nm(e)).includes(q));
    return `<section><h3>${TYPES[t].label}s<button data-new="${t}" aria-label="Add ${t}">+</button></h3>${L.map(e => {
      const info = t === 'connection' ? get(e, 'Components') || 'direct' : chipText(e) || (t === 'diode' ? '−' + fmt(num(e, 'ForwardVoltage', 0)) + 'V' : t === 'consumer' ? fmt(load(e).V) + 'V' : t === 'supplier' ? supplyType(e) : '');
      return `<div class="lib ${sel.has(e.id) ? 'sel' : ''}" draggable="true" tabindex="0" data-lib="${e.id}" title="${esc(nm(e) + ' · used ' + users(e).length + '×')}"><span>${esc(nm(e))}</span><i>${esc(clip(info, 14))}</i></div>`;
    }).join('') || (q ? '' : '<p>None</p>')}</section>`;
  }).join('');
}
const exprs = () => ['[data.simvar(GENERAL ENG RPM:1, rpm)]', '[data.simvar(ENG N1 RPM:1, rpm)]', '[data.simvar(APU PCT RPM, percent)]', '[data.globalvar(MY_VAR, number)]', ...entries('curve').map(e => '[curve.' + nm(e) + '([data.simvar(GENERAL ENG RPM:1, rpm)])]')];
function field(e, f, off) {
  const s = seg(e, f.k), v = s ? s.value.trim() : '', id = 'f_' + f.k, dis = off ? 'disabled' : '', lab = `<label for="${id}" title="${esc(f.d)}">${f.k}${f.req || (f.reqAC && !off) ? '<sup>*</sup>' : ''}${f.u ? `<i>${f.u}</i>` : ''}</label>`;
  if (f.t === 'conn') return connField(e);
  if (f.t === 'reflist') return `<div class="f col">${lab}<div class="parts">${listv(v).map((r, i) => `<span class="part ${resolve(r, f.to) ? '' : 'broken'}"><button class="lnk" data-go="${(resolve(r, f.to) || {}).id || ''}">${esc(r)}</button><button data-mv="${i}" title="Move earlier" aria-label="Move ${esc(r)} earlier" ${i ? '' : 'disabled'}>◂</button><button data-rm="${i}" title="Remove" aria-label="Remove ${esc(r)}">×</button></span>`).join('')}<select data-addpart aria-label="Add component"><option value="">Add…</option>${f.to.map(t => `<optgroup label="${TYPES[t].label}">${entries(t).map(x => `<option>${esc(nm(x))}</option>`).join('')}</optgroup>`).join('')}</select></div></div>`;
  if (f.t === 'ref') { const t = resolve(v, f.to), o = f.to.flatMap(x => entries(x)); return `<div class="f">${lab}<span class="ref"><select id="${id}" data-k="${f.k}" class="${v && !t ? 'broken' : ''}"><option value="">—</option>${v && !o.some(x => nm(x) === v) ? `<option selected>${esc(v)}</option>` : ''}${o.map(x => `<option ${nm(x) === v ? 'selected' : ''}>${esc(nm(x))}</option>`).join('')}</select>${t ? `<button data-go="${t.id}" title="Go to ${esc(nm(t))}" aria-label="Go to ${esc(nm(t))}">→</button>` : ''}</span></div>`; }
  if (f.t === 'enum' && f.opts.length < 12) return `<div class="f">${lab}<select id="${id}" data-k="${f.k}" ${dis}><option value="">${f.def ? f.def + ' (default)' : '—'}</option>${v && !f.opts.includes(v) ? `<option selected>${esc(v)}</option>` : ''}${f.opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
  if (f.t === 'enum') return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" list="dl_${f.k}" value="${esc(v)}" ${dis} spellcheck="false"><datalist id="dl_${f.k}">${f.opts.map(o => `<option value="${o}">`).join('')}</datalist></div>`;
  if (f.t === 'bool') { const u = low(v); return `<div class="f">${lab}<select id="${id}" data-k="${f.k}" ${dis}><option value="">${f.def} (default)</option>${['true', 'false', '1', '0'].map(o => `<option ${o === u ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`; }
  if (f.t === 'points') return `<div class="f col">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" spellcheck="false">${plot(v)}</div>`;
  let ph = f.def || ''; if (!v && !off && CONS.includes(f) && e.type !== 'consumer' && load(e).given >= 2) { const d = load(e), m = { Voltage: d.V, Amperage: d.I, Wattage: d.P, Resistance: d.R }[f.k]; if (m !== undefined) ph = fmt(m) + ' inferred'; }
  return `<div class="f">${lab}<input id="${id}" data-k="${f.k}" value="${esc(v)}" placeholder="${esc(ph)}" ${dis} spellcheck="false" ${f.t === 'num' ? 'list="dlx"' : ''}></div>`;
}
function connField(e) {
  const c = conn(e), opt = (cur, L) => (cur && !L.some(x => nm(x) === cur) ? `<option selected>${esc(cur)}</option>` : '') + L.map(x => `<option ${nm(x) === cur ? 'selected' : ''}>${esc(nm(x))}</option>`).join(''), ends = NODET.filter(t => entries(t).length);
  const side = k => `<select data-end="${k}" aria-label="${k === 'a' ? 'From' : 'To'}"><option value="">—</option>${c[k] && !resolve(c[k], NODET) ? `<option selected>${esc(c[k])}</option>` : ''}${ends.map(t => `<optgroup label="${TYPES[t].label}">${entries(t).map(x => `<option ${resolve(c[k], NODET) === x ? 'selected' : ''}>${esc(nm(x))}</option>`).join('')}</optgroup>`).join('')}</select>`;
  return `<div class="f"><label>From</label>${side('a')}</div><div class="f"><label>To</label>${side('b')}</div><div class="f"><label title="A connection definition applied to this line">Connection</label><select data-end="tpl" aria-label="Connection"><option value="">None, direct</option>${opt(c.tpl, entries('connection'))}</select></div><div class="row"><button data-act="rev">Swap direction</button></div>`;
}
function plot(v) {
  const p = listv(v).map(x => x.split(':').map(Number)); if (p.length < 2 || p.some(q => q.length !== 2 || q.some(Number.isNaN))) return '';
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(...ys), X = x => 34 + (x - x0) / ((x1 - x0) || 1) * 224, Y = y => 84 - (y - y0) / ((y1 - y0) || 1) * 72;
  return `<svg class="plot" viewBox="0 0 270 104"><path class="ax" d="M34 8V84H262"/><polyline points="${p.map(q => X(q[0]) + ',' + Y(q[1])).join(' ')}"/>${p.map(q => `<circle cx="${X(q[0])}" cy="${Y(q[1])}" r="2.5"/>`).join('')}<text x="30" y="14" text-anchor="end">${fmt(y1)}</text><text x="30" y="88" text-anchor="end">${fmt(y0)}</text><text x="34" y="98">${fmt(x0)}</text><text x="262" y="98" text-anchor="end">${fmt(x1)}</text></svg>`;
}
function tripTable(e) {
  const c = TRIP[get(e, 'TripCurveType') || 'IEEE_Vinv'], r = num(e, 'RatedCurrent'); if (!c || !r) return '';
  return `<div class="group"><h4>Trip time from the SDK formula</h4><table>${[1.25, 1.5, 2, 5, 10].map(m => { const t = c.length === 2 ? c[0] / (Math.pow(m, c[1]) - 1) : c[0] / (Math.pow(m, c[2]) - 1) + c[1]; return `<tr><td>${m}×</td><td>${fmt(r * m)} A</td><td>${fmt(t)} s</td></tr>`; }).join('')}</table></div>`;
}
function drawPanel() {
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  const P = $('#panel');
  if (tab === 'issues') {
    const by = {}; for (const i of issues) (by[i.sev + '|' + i.rule] = by[i.sev + '|' + i.rule] || []).push(i);
    P.innerHTML = Object.entries(by).map(([k, a]) => { const [s, r] = k.split('|'); return `<details class="iss" ${s !== 'info' && a.length < 12 ? 'open' : ''}><summary><b class="${s}"></b>${esc(r)}<i>${a.length}</i></summary>${a.map(i => `<button data-go="${i.id || ''}">${esc(i.msg)}</button>`).join('')}</details>`; }).join('') || '<p class="hint">No problems found.</p>'; return;
  }
  if (tab === 'cfg') { const c = changes(); P.innerHTML = `<p class="hint">${c.length ? 'Lines that differ from the opened file.' : 'No changes yet.'}</p>${diffHtml(c)}<div class="row"><button data-act="copy">Copy [ELECTRICAL] section</button></div>`; return; }
  const ids = [...sel], e = ids.length === 1 ? byId(ids[0]) : null;
  if (!e) {
    P.innerHTML = ids.length > 1 ? `<p class="hint">${ids.length} selected</p><div class="row"><button data-act="del" class="danger">Delete</button><button data-act="dup">Duplicate</button></div>`
      : `<p class="hint">Select a node or line to edit it.</p><ul class="hint"><li>Drag from a port to another node to add a line.</li><li>Drag breakers, diodes, transformers or connections from the left onto a line.</li><li>Drag a consumer or supplier onto a node.</li><li>Shift-drag to box select. Right-click to add.</li></ul>`; return;
  }
  const u = TYPES[e.type].lib ? users(e) : e.type === 'line' ? entries('relay').filter(r => resolve(get(r, 'ManagedLine'), ['line']) === e) : [], mine = issues.filter(i => i.id === e.id);
  let h = `<header><span class="tag">${TYPES[e.type].label}</span><label>${e.typeRaw}.<input id="idx" type="number" min="1" value="${e.index}" aria-label="Index"></label></header>`;
  if (mine.length) h += `<div class="mine">${mine.map(i => `<p><b class="${i.sev}"></b><span>${esc(i.msg.replace(nm(e) + ': ', ''))}</span></p>`).join('')}</div>`;
  for (const g of TYPES[e.type].groups) { const off = g.off && resolve(get(e, g.off)); h += `<div class="group">${g.title ? `<h4>${g.title}${off ? ` <i>overridden by ${esc(nm(off))}</i>` : ''}</h4>` : ''}${g.f.filter(f => !f.when || f.when(e) || seg(e, f.k)).map(f => field(e, f, off)).join('')}</div>`; }
  const known = new Set(fieldsOf(e.type).map(f => low(f.k))), extra = e.segs.filter(s => s.raw == null && !known.has(low(s.key)));
  if (extra.length) h += `<div class="group"><h4>Other keys</h4>${extra.map(s => field(e, { k: s.key, t: 'str', d: 'Not in the SDK page for this component' })).join('')}</div>`;
  if (e.type === 'breaker') h += tripTable(e);
  if (TYPES[e.type].node) { const L = linesOf(e); if (L.length) h += `<div class="group"><h4>Lines</h4>${L.map(l => { const { a, b } = lineEnds(l), o = a === e ? b : a; return `<button class="lnk blk" data-go="${l.id}">${a === e ? '→' : '←'} ${esc(o ? nm(o) : '?')} <i>${esc(nm(l))}</i></button>`; }).join('')}</div>`; }
  if (u.length) h += `<div class="group"><h4>Used by</h4>${u.map(x => `<button class="lnk blk" data-go="${x.id}">${esc(nm(x))} <i>${x.type}.${x.index}</i></button>`).join('')}</div>`;
  h += `<div class="group"><div class="f"><label for="cmt">Comment</label><input id="cmt" value="${esc(e.comment.trim().replace(/^(;|\/\/)\s*/, ''))}"></div><pre>${esc(lineText(e))}</pre></div><div class="row">${e.type === 'line' ? '' : '<button data-act="dup">Duplicate</button>'}<button data-act="del" class="danger">Delete</button></div><datalist id="dlx">${exprs().map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  const keep = document.activeElement && P.contains(document.activeElement) ? document.activeElement.id : '', top = P.dataset.for === String(e.id) ? P.scrollTop : 0;
  P.innerHTML = h; P.dataset.for = e.id; P.scrollTop = top; if (keep) { const k = document.getElementById(keep); if (k) k.focus(); }
}
const diffHtml = c => `<pre class="diff">${c.map(([s, t]) => `<span class="${s === '+' ? 'add' : 'del'}">${s} ${esc(t)}</span>`).join('')}</pre>`;
let toastT; function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = bad ? 'bad show' : 'show'; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, bad ? 6000 : 2600); }
function ask(title, html, ok) {
  return new Promise(res => { const d = $('#dlg'); d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><div class="body">${html}</div><div class="row end"><button value="">Cancel</button><button value="ok" class="pri">${esc(ok)}</button></div></form>`; d.firstChild.onsubmit = ev => { ev.preventDefault(); d.close(); res(!!ev.submitter && ev.submitter.value === 'ok'); }; d.oncancel = () => res(false); d.showModal(); });
}

/* ===== Editing actions ===== */
const DEF = { generator: { Name: 'Generator', SType: 'AC', Vrms: 115, PowerRating: 40, GovernedRPM: '[data.simvar(GENERAL ENG RPM:1, rpm)]', TensionDropRPM: 1000 }, externalpower: { Name: 'External_Power', SType: 'AC', Vrms: 115, PowerRating: 90, GovernedRPM: 2000 }, battery: { Name: 'Battery', SType: 'Battery', BatteryType: 'NiCd', CType: 'Battery', Voltage: 24, Wattage: 250, Capacity: 24 }, bus: { Name: 'Bus' }, relay: { Name: 'Relay' }, circuit: { Name: 'Circuit', Type: 'CIRCUIT_XML', Voltage: 28, Wattage: 25 }, breaker: { Name: 'Breaker_5A', RatedCurrent: 5 }, diode: { Name: 'Diode', ForwardVoltage: 0.7 }, transformer: { Name: 'Transformer_28V', TargetVoltage: 28 }, connection: { Name: 'Connection' }, consumer: { Name: 'Consumer', Voltage: 28, Wattage: 25 }, supplier: { Name: 'Supplier', SType: 'AC', Vrms: 115, PowerRating: 40, GovernedRPM: '[data.simvar(GENERAL ENG RPM:1, rpm)]', TensionDropRPM: 1000 }, curve: { Name: 'Curve', Points: '0:0, 1:1' } };
function create(type, x, y) {
  edit(() => { const e = addEntry(type, Object.assign({}, DEF[type], { Name: uniqueName(DEF[type].Name) })); if (TYPES[type].node) { const z = { w: type === 'bus' ? 132 : W }; S.pos[e.id] = { x: snapG(x - z.w / 2), y: snapG(y - 22) }; } sel = new Set([e.id]); tab = 'inspect'; });
}
const snapG = v => Math.round(v / 10) * 10;
function connect(a, b) {
  if (a === b) return; const full = [a, b].find(n => n.type !== 'bus' && linesOf(n).length);
  if (full) return toast(nm(full) + ' already has a line. Only a bus can have more than one.', true);
  if (lineEndsExist(a, b)) toast(nm(a) + ' and ' + nm(b) + ' are already joined; this adds a parallel line.');
  edit(() => { const l = addEntry('line', { Name: uniqueName('LN_' + nm(a) + '_' + nm(b)), Connection: nm(a) + ',' + nm(b) }); sel = new Set([l.id]); tab = 'inspect'; });
}
const lineEndsExist = (a, b) => linesOf(a).some(l => linesOf(b).includes(l));
function dropOn(lib, target, pt) {
  if (!target) return; const t = lib.type;
  if (target.type === 'line') {
    if (COMPS.to.includes(t)) return edit(() => { set(target, 'Components', [...listv(get(target, 'Components')), nm(lib)].join(',')); sel = new Set([target.id]); });
    if (t === 'connection') return edit(() => { const c = conn(target); c.tpl = nm(lib); setConn(target, c); sel = new Set([target.id]); });
  }
  if (t === 'consumer' && (target.type === 'circuit' || target.type === 'battery')) return edit(() => { set(target, 'ConsumerCfg', nm(lib)); sel = new Set([target.id]); });
  if (t === 'supplier' && TYPES[target.type].src) return edit(() => { set(target, 'SupplierCfg', nm(lib)); sel = new Set([target.id]); });
  toast('A ' + t + ' cannot go on a ' + target.type + '.', true);
}
function delSel() { if (!sel.size) return; const n = sel.size; edit(() => { [...sel].map(byId).filter(Boolean).forEach(removeEntry); sel.clear(); }); toast('Deleted ' + n + '. Ctrl+Z brings it back.'); }
function dupSel() {
  const src = [...sel].map(byId).filter(e => e && e.type !== 'line'); if (!src.length) return;
  edit(() => { sel = new Set(src.map(e => { const p = {}; e.segs.forEach(s => { if (s.raw == null) p[s.key] = s.value; }); p.Name = uniqueName(nm(e)); const n = addEntry(e.type, p); if (S.pos[e.id]) S.pos[n.id] = { x: S.pos[e.id].x + 30, y: S.pos[e.id].y + 50 }; return n.id; })); });
}

/* ===== File handling ===== */
async function load_(name, bytes, h, time, label) {
  if (h) for (let i = 0; i < docs.length; i++) { // the same file opened twice would let two tabs overwrite each other
    const o = i === cur ? handle : docs[i].handle; if (o && o.isSameEntry && await o.isSameEntry(h).catch(() => false)) { show(i); toast(tabLabels()[i] + ' is already open.'); return false; }
  }
  const d = decodeBytes(bytes), doc = parseDoc(d.text); doc.enc = d.enc; doc.bom = d.bom; doc.name = name;
  const reuse = cur >= 0 && !handle && !dirty() && !entries().length && !docs[cur].label; // an untouched empty tab is replaced
  stash(); const old = S; S = doc; touch();
  const legacy = hasSection() && version().major !== 2 && entries().some(e => seg(e, 'Connections'));
  if (legacy) { S = old; touch(); toast(name + ' uses the legacy (major ' + (version_(doc) ?? 'unset') + ') electrical system. This editor needs major = 2.', true); return false; }
  fresh(h, time); if (reuse) docs[cur] = { label: label || '' }; else { docs.push({ label: label || '' }); cur = docs.length - 1; }
  initLayout(); refresh(); fit(); $('#world').scrollTop = 0;
  if (!hasSection()) toast(name + ' has no [ELECTRICAL] section. One is added with the first component.');
  if (h) rememberTabs(); return true;
}
const version_ = doc => { const l = doc.lines.find(x => x.el && /^\s*major\s*=/i.test(x.raw)); return l && l.raw.split('=')[1].trim(); };
async function openFile() {
  try {
    if (window.showOpenFilePicker) { const hs = await showOpenFilePicker({ multiple: true, types: [{ description: 'systems.cfg', accept: { 'text/plain': ['.cfg'] } }] }); for (const h of hs) await openHandle(h); }
    else $('#pick').click();
  } catch (x) { if (x.name !== 'AbortError') toast(x.message, true); }
}
async function openHandle(h, label) { const f = await h.getFile(); return load_(f.name, new Uint8Array(await f.arrayBuffer()), h, f.lastModified, label); }
async function saveFile(as) {
  if (!S) return; const c = changes();
  if (!as && !c.length) return;
  const err = issues.filter(i => i.sev === 'error').length;
  if (!await ask(as ? 'Save as' : 'Save ' + S.name, (err ? `<p><b class="error"></b> ${err} error${err > 1 ? 's' : ''} still open on the Issues tab.</p>` : '') + `<p>${c.filter(x => x[0] === '+').length} lines added or changed, ${c.filter(x => x[0] === '-').length} replaced or removed. Everything else is written back unchanged.</p>` + diffHtml(c), handle && !as ? 'Write to disk' : 'Choose location')) return;
  const bytes = encodeText(docText());
  try {
    let h = handle;
    if (!window.showSaveFilePicker && (as || !h)) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = S.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    else {
      if (as || !h) h = await showSaveFilePicker({ suggestedName: S.name, types: [{ description: 'cfg', accept: { 'text/plain': ['.cfg'] } }] });
      else if ((await h.getFile()).lastModified !== diskTime && !await ask('The file changed on disk', '<p>Another program edited it since you opened it. Writing now replaces those edits.</p>', 'Replace')) return;
      const w = await h.createWritable(); await w.write(bytes); await w.close(); handle = h; const f = await h.getFile(); diskTime = f.lastModified; S.name = f.name;
    }
    saved = docText(); S.lines.forEach(l => { if (l.k === 'e') { l.raw = lineText(l); l.dirty = false; } }); S.orig = S.lines.map(l => ({ id: l.id, text: l.raw })); undo = []; redo = []; saveLayout(); refresh(); rememberTabs(); toast('Saved ' + S.name);
  } catch (x) { if (x.name !== 'AbortError') toast('Not saved: ' + x.message, true); }
}
function idb(op, v, k = 'last') { return new Promise(res => { try { const r = indexedDB.open('msfsElec', 1); r.onupgradeneeded = () => r.result.createObjectStore('h'); r.onerror = () => res(null); r.onsuccess = () => { try { const t = r.result.transaction('h', 'readwrite').objectStore('h'), q = op === 'put' ? t.put(v, k) : t.get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (_) { res(null); } }; } catch (_) { res(null); } }); }
const newDoc = blankTab;
function exportLayout() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ file: S.name, layout: layoutOf() }, null, 1)], { type: 'application/json' })); a.download = S.name.replace(/\.cfg$/i, '') + '.layout.json'; a.click(); }

/* ===== Canvas input ===== */
const cv = $('#canvas'), toWorld = ev => { const r = cv.getBoundingClientRect(); return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k }; };
const hitEntry = ev => { const el = document.elementFromPoint(ev.clientX, ev.clientY), g = el && el.closest('[data-id]'); return g ? byId(+g.dataset.id) : null; };
cv.addEventListener('wheel', ev => { ev.preventDefault(); const r = cv.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top, k = Math.max(0.08, Math.min(3, view.k * Math.exp(-ev.deltaY * 0.0015))); view.x = mx - (mx - view.x) * k / view.k; view.y = my - (my - view.y) * k / view.k; view.k = k; setView(); }, { passive: false });
let raf = 0; const redrawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
cv.addEventListener('pointerdown', ev => {
  hideMenu(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // commits a pending field edit
  if (!S || ev.button > 1) return; const sw = ev.target.closest('[data-sw]'), port = ev.target.closest('[data-port]'), g = ev.target.closest('[data-id]'), e = g && byId(+g.dataset.id), w0 = toWorld(ev), p0 = { x: ev.clientX, y: ev.clientY };
  if (sw) { const k = key(byId(+sw.dataset.sw)); simOff.has(k) ? simOff.delete(k) : simOff.add(k); return refresh(); }
  let mode = 'pan', start, moved = false;
  if (ev.button === 0 && port && e) mode = 'wire';
  else if (ev.button === 0 && e && TYPES[e.type].node) {
    mode = 'move'; if (ev.shiftKey || ev.ctrlKey) { sel.has(e.id) ? sel.delete(e.id) : sel.add(e.id); } else if (!sel.has(e.id)) sel = new Set([e.id]);
    start = new Map([...sel].filter(i => S.pos[i]).map(i => [i, Object.assign({}, S.pos[i])])); if (tab === 'issues') tab = 'inspect'; refresh();
  } else if (ev.button === 0 && e) mode = 'line';
  else if (ev.button === 0 && ev.shiftKey) mode = 'box';
  const before = snap(), v0 = { x: view.x, y: view.y }, over = $('#over'); cv.setPointerCapture(ev.pointerId); cv.classList.add('drag-' + mode);
  const move = m => {
    const w = toWorld(m); if (!moved && Math.hypot(m.clientX - p0.x, m.clientY - p0.y) < 4) return; moved = true;
    if (mode === 'pan' || mode === 'line') { view.x = v0.x + m.clientX - p0.x; view.y = v0.y + m.clientY - p0.y; setView(); }
    else if (mode === 'move') { for (const [i, p] of start) S.pos[i] = { x: snapG(p.x + w.x - w0.x), y: snapG(p.y + w.y - w0.y) }; redrawSoon(); }
    else if (mode === 'box') over.innerHTML = `<rect class="sbox" x="${Math.min(w.x, w0.x)}" y="${Math.min(w.y, w0.y)}" width="${Math.abs(w.x - w0.x)}" height="${Math.abs(w.y - w0.y)}"/>`;
    else if (mode === 'wire') { const p = S.pos[e.id], z = size(e), r = port.dataset.port === 'R', t = hitEntry(m), ok = t && t !== e && TYPES[t.type].node; over.innerHTML = `<path class="pend ${ok ? 'ok' : ''}" d="${curveOf({ x: p.x + (r ? z.w : 0), y: p.y + (e.type === 'bus' ? 14 : z.h / 2), d: r ? 1 : -1 }, { x: w.x, y: w.y, d: r ? -1 : 1 }).d}"/>`; }
    over.setAttribute('transform', $('#world').getAttribute('transform'));
  };
  const up = m => {
    cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.classList.remove('drag-' + mode); over.innerHTML = '';
    try { cv.releasePointerCapture(ev.pointerId); } catch (_) { /* already released */ }
    if (mode === 'move' && moved) { undo.push(before); redo.length = 0; saveLayout(); refresh(); }
    else if (mode === 'line' && !moved) { if (simOn && !m.shiftKey) { const k = key(e); simOpen.has(k) ? simOpen.delete(k) : simOpen.add(k); } if (m.shiftKey) sel.add(e.id); else sel = new Set([e.id]); tab = tab === 'cfg' ? tab : 'inspect'; refresh(); }
    else if (mode === 'pan' && !moved && ev.button === 0) { sel.clear(); refresh(); }
    else if (mode === 'box' && moved) { const w = toWorld(m), [x0, x1] = [w0.x, w.x].sort((a, b) => a - b), [y0, y1] = [w0.y, w.y].sort((a, b) => a - b); for (const t of NODET) for (const n of entries(t)) { const p = S.pos[n.id], z = size(n); if (p.x < x1 && p.x + z.w > x0 && p.y < y1 && p.y + z.h > y0) sel.add(n.id); } refresh(); }
    else if (mode === 'wire' && moved) { const t = hitEntry(m); if (t && TYPES[t.type].node) port.dataset.port === 'L' && !TYPES[e.type].src ? connect(t, e) : connect(e, t); }
    else if (mode === 'wire') { sel = new Set([e.id]); refresh(); }
  };
  cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
});
cv.addEventListener('contextmenu', ev => {
  ev.preventDefault(); if (!S) return; const e = hitEntry(ev), w = toWorld(ev), items = [];
  if (e && !sel.has(e.id)) { sel = new Set([e.id]); refresh(); }
  if (e && e.type === 'line') {
    items.push(['Swap direction', () => edit(() => { const c = conn(e); setConn(e, Object.assign(c, { a: c.b, b: c.a })); })]);
    for (const t of ['breaker', 'diode', 'transformer']) items.push(['Add new ' + t, () => edit(() => { const x = addEntry(t, Object.assign({}, DEF[t], { Name: uniqueName(DEF[t].Name) })); set(e, 'Components', [...listv(get(e, 'Components')), nm(x)].join(',')); sel = new Set([x.id]); tab = 'inspect'; })]);
    items.push(['Insert bus here', () => edit(() => { const n = addEntry('bus', { Name: uniqueName('Bus') }); S.pos[n.id] = { x: snapG(w.x - 66), y: snapG(w.y - 22) }; const c = conn(e), b = c.b; c.b = nm(n); setConn(e, c); addEntry('line', { Name: uniqueName('LN_' + nm(n) + '_' + b), Connection: nm(n) + ',' + b }); sel = new Set([n.id]); })]);
    items.push(['Add relay for this line', () => edit(() => { const r = addEntry('relay', { Name: uniqueName('RLY_' + nm(e)), ManagedLine: nm(e), DisconnectWhenPowered: 'false' }); S.pos[r.id] = { x: snapG(w.x - W - 40), y: snapG(w.y + 60) }; sel = new Set([r.id]); tab = 'inspect'; })]);
  } else if (e) { items.push(['Duplicate', dupSel], ['Disconnect all lines', () => edit(() => linesOf(e).slice().forEach(removeEntry))]); }
  if (e) items.push(['Delete', delSel]); else NODET.forEach(t => items.push(['Add ' + TYPES[t].label.toLowerCase(), () => create(t, w.x, w.y)]));
  const m = $('#menu'); m.innerHTML = items.map((i, n) => `<button data-n="${n}">${i[0]}</button>`).join(''); m.hidden = false;
  m.style.left = Math.min(ev.clientX, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(ev.clientY, innerHeight - m.offsetHeight - 8) + 'px';
  m.onclick = c => { const b = c.target.closest('[data-n]'); hideMenu(); if (b) items[+b.dataset.n][1](); };
});
const hideMenu = () => { $('#menu').hidden = true; };
addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) hideMenu(); });

/* ===== Library, palette, panel, toolbar ===== */
document.addEventListener('dragstart', ev => { const l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]'); dragLib = l ? { lib: +l.dataset.lib } : p ? { type: p.dataset.pal } : null; if (dragLib) ev.dataTransfer.setData('text/plain', 'x'); });
addEventListener('dragover', ev => { ev.preventDefault(); const e = dragLib && dragLib.lib && hitEntry(ev); document.querySelectorAll('.droph').forEach(x => x.classList.remove('droph')); if (e) { const g = document.querySelector(`#world [data-id="${e.id}"]`); if (g) g.classList.add('droph'); } });
addEventListener('dragend', () => { dragLib = null; });
addEventListener('drop', async ev => {
  ev.preventDefault(); // read every item before the first await: the drop data is gone once the handler yields
  const its = [...(ev.dataTransfer.items || [])].filter(i => i.kind === 'file').map(i => [i.getAsFile(), i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : null]);
  if (its.length) { for (const [f, hp] of its) { if (/\.json$/i.test(f.name)) { await importLayout(f); continue; } await load_(f.name, new Uint8Array(await f.arrayBuffer()), await hp, f.lastModified); } return; }
  const d = dragLib; dragLib = null; if (!d || !ev.target.closest('#canvas')) return; const w = toWorld(ev); d.type ? create(d.type, w.x, w.y) : dropOn(byId(d.lib), hitEntry(ev), w);
});
async function importLayout(f) { try { const j = JSON.parse(await f.text()); edit(() => { const n = applyLayout(j.layout); toast('Placed ' + n + ' components'); }); fit(); } catch (x) { toast('Not a layout file: ' + x.message, true); } }
$('#left').addEventListener('click', ev => {
  const n = ev.target.closest('[data-new]'), l = ev.target.closest('[data-lib]'), p = ev.target.closest('[data-pal]');
  if (n) create(n.dataset.new); else if (l) { sel = new Set([+l.dataset.lib]); tab = 'inspect'; refresh(); }
  else if (p) { const r = cv.getBoundingClientRect(), c = toWorld({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); create(p.dataset.pal, c.x, c.y); }
});
$('#left').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.dataset.lib) ev.target.click(); });
$('#find').addEventListener('input', ev => { libFilter = ev.target.value; drawLib(); drawFind(); });
$('#find').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const b = $('#found button'); if (b) b.click(); } if (ev.key === 'Escape') { ev.target.value = libFilter = ''; drawLib(); drawFind(); ev.target.blur(); } });
function drawFind() { const q = low(libFilter); $('#found').innerHTML = q ? entries().filter(e => !TYPES[e.type].lib && low(nm(e) + ' ' + (get(e, 'Type') || '')).includes(q)).slice(0, 14).map(e => `<button class="lnk blk" data-go="${e.id}">${esc(nm(e))} <i>${e.type}.${e.index}</i></button>`).join('') : ''; }
document.addEventListener('click', ev => {
  const g = ev.target.closest('[data-go]'), a = ev.target.closest('[data-act]'), t = ev.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; drawPanel(); }
  else if (g && g.dataset.go) { if (tab === 'issues') { const keep = tab; focusOn(+g.dataset.go); tab = keep; } else focusOn(+g.dataset.go); }
  else if (a) ({ del: delSel, dup: dupSel, rev: () => { const e = byId([...sel][0]); edit(() => { const c = conn(e); setConn(e, Object.assign(c, { a: c.b, b: c.a })); }); }, copy: () => navigator.clipboard.writeText(S.lines.filter(l => l.el).map(l => lineText(l) + l.eol).join('')).then(() => toast('Copied'), x => toast(x.message, true)) })[a.dataset.act]();
  if (ev.target.id === 'simReset') { simOff.clear(); simOpen.clear(); refresh(); }
});
$('#panel').addEventListener('click', ev => {
  const e = byId([...sel][0]), r = ev.target.closest('[data-rm]'), m = ev.target.closest('[data-mv]'); if (!e || (!r && !m)) return;
  edit(() => { const a = listv(get(e, 'Components')); if (r) a.splice(+r.dataset.rm, 1); else { const i = +m.dataset.mv; [a[i - 1], a[i]] = [a[i], a[i - 1]]; } set(e, 'Components', a.join(',')); });
});
$('#panel').addEventListener('change', ev => {
  const el = ev.target, e = byId(+$('#panel').dataset.for) && sel.has(+$('#panel').dataset.for) ? byId(+$('#panel').dataset.for) : null; if (!e) return; let msg = '';
  edit(() => {
    if (el.id === 'idx') { const n = parseInt(el.value, 10); if (entries(e.type).some(x => x !== e && x.index === n)) msg = e.type + '.' + n + ' already exists.'; else setIndex(e, n); }
    else if (el.id === 'cmt') setComment(e, el.value);
    else if ('addpart' in el.dataset) { if (el.value) set(e, 'Components', [...listv(get(e, 'Components')), el.value].join(',')); }
    else if (el.dataset.end) { const c = conn(e); c[el.dataset.end] = el.value; setConn(e, c); }
    else if (el.dataset.k === 'Name') msg = rename(e, el.value);
    else if (el.dataset.k) set(e, el.dataset.k, el.value);
  });
  if (msg) toast(msg, true);
});
const act = { bNew: newDoc, bOpen: openFile, bSave: () => saveFile(false), bSaveAs: () => saveFile(true), bUndo: doUndo, bRedo: doRedo, bFit: () => fit(), bLayout: () => { edit(autoLayout); fit(); }, bSim: () => { simOn = !simOn; refresh(); }, bLayOut: exportLayout, bLayIn: () => $('#pickLay').click(), bTheme: () => { const d = document.documentElement, n = d.dataset.theme === 'light' ? 'dark' : 'light'; d.dataset.theme = n; store.set('theme', n); } };
for (const k in act) $('#' + k).addEventListener('click', act[k]);
$('#ver').addEventListener('change', ev => { const [a, b] = ev.target.value.split('.'); if (b) edit(() => setVersion(+a, +b)); });
$('#pick').addEventListener('change', async ev => { const fs = [...ev.target.files]; ev.target.value = ''; for (const f of fs) await load_(f.name, new Uint8Array(await f.arrayBuffer()), null, 0); });
$('#tabs').addEventListener('click', ev => { const x = ev.target.closest('[data-close]'), t = ev.target.closest('[data-doc]'); if (ev.target.id === 'tabNew') blankTab(); else if (x) closeTab(+x.dataset.close); else if (t) show(+t.dataset.doc); });
$('#tabs').addEventListener('auxclick', ev => { const t = ev.target.closest('[data-doc]'); if (ev.button === 1 && t) { ev.preventDefault(); closeTab(+t.dataset.doc); } });
$('#tabs').addEventListener('dblclick', ev => { const t = ev.target.closest('[data-doc]'); if (t && !ev.target.closest('[data-close]')) renameTab(+t.dataset.doc); });
$('#tabs').addEventListener('keydown', ev => { const t = ev.target.closest('[data-doc]'); if (!t || ev.target !== t) return; const i = +t.dataset.doc; if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); show(i); } else if (ev.key === 'Delete') closeTab(i); else if (ev.key === 'F2') renameTab(i); else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') { const n = (i + (ev.key === 'ArrowRight' ? 1 : -1) + docs.length) % docs.length; show(n); const el = $(`[data-doc="${n}"]`); if (el) el.focus(); } });
const nextTab = d => { if (docs.length > 1) show((cur + d + docs.length) % docs.length); };
$('#pickLay').addEventListener('change', ev => { if (ev.target.files[0]) importLayout(ev.target.files[0]); ev.target.value = ''; });
addEventListener('keydown', ev => {
  if ($('#dlg').open) return; const typing = /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName), c = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  const run = f => { ev.preventDefault(); f(); };
  if (ev.altKey && !c && (ev.key === 'PageDown' || ev.key === 'PageUp')) return run(() => nextTab(ev.key === 'PageDown' ? 1 : -1)); // Ctrl+Tab belongs to the browser
  if (c && k === 's') { if (typing) ev.target.blur(); return run(() => saveFile(ev.shiftKey)); } if (c && k === 'o') return run(openFile); if (c && k === 'f') return run(() => $('#find').focus());
  if (typing) return;
  if (c && k === 'z') return run(ev.shiftKey ? doRedo : doUndo); if (c && k === 'y') return run(doRedo); if (c && k === 'd') return run(dupSel); if (c && k === 'a') return run(() => { sel = new Set(NODET.flatMap(t => entries(t)).map(e => e.id)); refresh(); });
  if (c) return; if (k === 'delete' || k === 'backspace') return run(delSel); if (k === 'f') return run(() => fit(sel.size && bounds(sel) ? sel : null)); if (k === 't') return run(act.bSim); if (k === 'escape') { hideMenu(); sel.clear(); refresh(); }
});
addEventListener('beforeunload', ev => { if (docs.some((d, i) => docDirty(i))) ev.preventDefault(); });

/* ===== Start ===== */
document.documentElement.dataset.theme = store.get('theme', 'dark');
$('#palette').innerHTML = NODET.map(t => `<button draggable="true" data-pal="${t}" class="${t}"><svg viewBox="-13 -13 26 26"><g class="ico">${ICON[t] || '<path d="M-11 0h22M-7 0v8M0 0v8M7 0v8" />'}</g></svg>${TYPES[t].label}</button>`).join('');
blankTab();
(async () => { // offer the tabs that were open last time (older versions stored one handle under 'last')
  let list = await idb('get', null, 'tabs'); if (!Array.isArray(list) || !list.length) { const h = await idb('get'); list = h && h.getFile ? [{ h, label: '' }] : []; }
  list = list.filter(x => x && x.h && x.h.getFile); if (!list.length) return;
  const b = $('#bLast'), label = () => { b.textContent = list.length === 1 ? 'Reopen ' + list[0].h.name : 'Reopen ' + list.length + ' files'; b.title = list.map(x => x.label || x.h.name).join('\n'); };
  b.hidden = false; label();
  b.onclick = async () => { // each file may need its own permission prompt; a prompt needs a fresh click, so anything left waits for the next one
    while (list.length) {
      const { h, label: l } = list[0]; let p;
      try { p = await h.queryPermission({ mode: 'readwrite' }); if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' }); } catch (x) { break; }
      list.shift(); if (p === 'granted') { try { await openHandle(h, l); } catch (x) { toast(h.name + ': ' + x.message, true); } }
    }
    if (list.length) { label(); b.hidden = false; toast('Click again to reopen the rest.'); } else b.hidden = true;
  };
})();
