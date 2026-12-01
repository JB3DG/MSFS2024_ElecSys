'use strict';
/* ===== Schema: MSFS 2024 SDK, Modular Electrical System Information ===== */
const CIRCUIT_TYPES = ('INVALID XML GENERAL_PANEL FLAP_MOTOR GEAR_MOTOR AUTOPILOT AVIONICS PITOT_HEAT PROP_SYNC AUTO_FEATHER AUTO_BRAKES ' +
  'STANDBY_VACUUM MARKER_BEACON GEAR_WARNING HYDRAULIC_PUMP HYDRAULIC_VALVE FUEL_PUMP FUEL_TRANSFER_PUMP PROP_DEICE STARTER LIGHT_NAV ' +
  'LIGHT_BEACON LIGHT_LANDING LIGHT_TAXI LIGHT_STROBE LIGHT_PANEL LIGHT_RECOGNITION LIGHT_WING LIGHT_LOGO LIGHT_CABIN LIGHT_PEDESTAL ' +
  'LIGHT_GLARESHIELD DIRECTIONAL_GYRO DIRECTIONAL_GYRO_SLAVING NAV COM PFD MFD ADC_AHRS FIS ADF_DME XPNDR TURN_COORDINATOR AUDIO AVNFAN ' +
  'GPS INST INST_LIGHTS ALTFLD WARN LTS_PWR ATTITUDE_INDICATOR STALL_WARNING APU_STARTER FUEL_VALVE WING_FOLD ELECTRIC_ENGINE ' +
  'PNEUMATICS_VALVE PNEUMATICS_PACK CABIN_SIGNAL_GO CABIN_SIGNAL_STANDBY CABIN_SIGNAL_STOP LIQUID_DROPPING_DOOR LIQUID_DROPPING_SCOOP ' +
  'ROTOR_BRAKE HOIST SLING PNEUMATICS_FAN ROTOR_CLUTCH INTERACTIVE_POINT DEICE').split(' ').map(s => 'CIRCUIT_' + s);
const TRIP = { // [k,a] for IEC, [A,B,p] for IEEE, as printed in the SDK
  IEC_Sinv: [0.14, 0.02], IEC_Vinv: [13.5, 1], IEC_Einv: [80, 2], IEC_LTSinv: [120, 1],
  IEEE_Vinv: [19.61, 0.491, 2], IEEE_Minv: [28.2, 0.1217, 2], IEEE_Einv: [0.0515, 0.114, 0.02] };
const F = (k, t, d, o) => Object.assign({ k, t, d }, o || {});
const G = (title, f, o) => Object.assign({ title, f }, o || {});
const NAME = F('Name', 'name', 'Alias, also usable as the SimVar index. No spaces or special characters.', { req: 1 });
const WEAR = F('WearAndTearCollision', 'list', 'Damage profile names from [COLLISION_DAMAGE], comma separated.');
const CONS = [
  F('Voltage', 'num', 'Design voltage.', { u: 'V' }), F('Amperage', 'num', 'Design current.', { u: 'A' }),
  F('Wattage', 'num', 'Design power.', { u: 'W' }), F('Resistance', 'num', 'Not together with ResistanceMin/Max.', { u: 'Ω' }),
  F('ResistanceMin', 'num', 'For potentiometer-driven circuits.', { u: 'Ω' }),
  F('ResistanceMax', 'num', 'For potentiometer-driven circuits.', { u: 'Ω' })];
const MINV = F('MinVoltage', 'num', 'Minimum voltage to function.', { u: 'V', def: '½ nominal' });
const BATC = [F('Capacity', 'num', 'Capacity at 1 C-rate.', { u: 'Ah' }), F('ChargeCRate', 'num', 'Maximum charge rate.', { u: 'C', def: '0.1' })];
const isSup = v => e => supplyType(e) === v;
const STYPE = F('SType', 'enum', 'Supply type.', { opts: ['AC', 'DC', 'Battery'], def: 'AC' });
const ACK = [
  F('Vrms', 'num', 'Root mean square voltage.', { u: 'V', reqAC: 1 }),
  F('Phase', 'enum', 'Unused with TensionDropRPM.', { opts: ['Single', 'Three'], def: 'Single' }),
  F('PowerRating', 'num', 'Power rating.', { u: 'kVA', reqAC: 1 }), F('PowerFactor', 'num', 'Working / apparent power.', { def: '1' }),
  F('GovernedRPM', 'num', 'Drive speed. A fixed value makes the supply infinite; link a SimVar so it drops with the engine.', { reqAC: 1 }),
  F('GovernedRPMRatio', 'num', 'Scale applied to GovernedRPM.', { def: '1' }),
  F('TensionDropRPM', 'num', 'Full Vrms above this speed, dropping below it. Same quantity as GovernedRPM. Replaces Frequency, Phase, Reference* and NumberOfPoles.'),
  F('Frequency', 'num', 'AC frequency.', { u: 'Hz', def: '400' }), F('ReferenceRPM', 'num', 'Alternator RPM at ReferenceFrequency.', { def: '2000' }),
  F('ReferenceFrequency', 'num', 'Frequency at ReferenceRPM.', { u: 'Hz', def: '400' }), F('NumberOfPoles', 'num', 'Magnetic poles.', { def: '12' })
].map(f => Object.assign(f, { when: isSup('AC') }));
const DCK = [F('Voltage', 'num', 'DC output voltage.', { u: 'V', when: isSup('DC') })];
const BTY = F('BatteryType', 'enum', 'Cell chemistry.', { opts: ['LithiumIon', 'NiCd', 'NiZn', 'LeadAcid'], def: 'LithiumIon', when: isSup('Battery') });
const SUPCFG = F('SupplierCfg', 'ref', 'Shared supplier. Overrides every inline supply key.', { to: ['supplier'] });
const CONCFG = F('ConsumerCfg', 'ref', 'Shared consumer. Overrides every inline consumer key.', { to: ['consumer'] });
const COMPS = F('Components', 'reflist', 'Breakers, transformers and diodes, in order.', { to: ['breaker', 'transformer', 'diode'] });
const TYPES = {
  generator: { label: 'Generator', node: 1, src: 1, groups: [G('', [NAME, SUPCFG, WEAR]), G('Supply (inline)', [STYPE, ...ACK, ...DCK], { off: 'SupplierCfg' })] },
  externalpower: { label: 'External power', node: 1, src: 1, groups: [G('', [Object.assign({}, NAME, { req: 0 }), SUPCFG]), G('Supply (inline)', [STYPE, ...ACK, ...DCK], { off: 'SupplierCfg' })] },
  battery: { label: 'Battery', node: 1, src: 1, groups: [G('', [NAME, SUPCFG, CONCFG, WEAR]), G('Supply (inline)', [STYPE, BTY], { off: 'SupplierCfg' }), G('Charging and capacity (inline)', [F('CType', 'enum', 'Consumer type.', { opts: ['Battery', 'Custom'] }), ...CONS, ...BATC], { off: 'ConsumerCfg' })] },
  bus: { label: 'Bus', node: 1, groups: [G('', [NAME])] },
  relay: { label: 'Relay', node: 1, groups: [G('', [NAME, F('ManagedLine', 'ref', 'Line this relay opens and closes.', { to: ['line'], req: 1 }), F('Resistance', 'num', 'Coil resistance.', { u: 'Ω', def: '0.1' }), F('TensionThreshold', 'num', 'Minimum voltage to count as powered.', { u: 'V', def: '0.1' }), F('DisconnectWhenPowered', 'bool', 'True: line is closed until the relay is powered. False: line is open until it is.', { def: 'true' })])] },
  circuit: { label: 'Circuit', node: 1, groups: [G('', [NAME, F('Type', 'enum', 'What this circuit drives in the sim.', { opts: CIRCUIT_TYPES, req: 1 }), CONCFG, WEAR]), G('Consumption (inline)', [F('CType', 'enum', 'Consumer type.', { opts: ['Custom', 'Battery'], def: 'Custom' }), ...CONS, MINV], { off: 'ConsumerCfg' })] },
  consumer: { label: 'Consumer', lib: 1, groups: [G('', [NAME, F('CType', 'enum', 'Consumer type.', { opts: ['Custom', 'Battery'], def: 'Custom' }), ...CONS, MINV, ...BATC.map(f => Object.assign({}, f, { when: e => low(get(e, 'CType')) === 'battery' }))])] },
  supplier: { label: 'Supplier', lib: 1, groups: [G('', [NAME, STYPE, ...ACK, ...DCK, BTY])] },
  curve: { label: 'Curve', lib: 1, groups: [G('', [NAME, F('Points', 'points', 'x:y pairs, x ascending.', { req: 1 }), F('Smoothen', 'bool', 'Interpolate smoothly.', { def: '0' })])] },
  breaker: { label: 'Breaker', lib: 1, groups: [G('', [NAME, F('RatedCurrent', 'num', 'Rated current.', { u: 'A', req: 1 }), F('TripCurveType', 'enum', 'Trip curve.', { opts: Object.keys(TRIP), def: 'IEEE_Vinv' })])] },
  transformer: { label: 'Transformer', lib: 1, groups: [G('', [NAME, F('TargetVoltage', 'num', 'Output voltage.', { u: 'V', req: 1 })])] },
  diode: { label: 'Diode', lib: 1, groups: [G('', [NAME, F('ForwardVoltage', 'num', 'Voltage drop in the forward direction.', { u: 'V', def: '0' }), F('ReverseVoltage', 'num', 'Drop in reverse. Blank blocks it completely.', { u: 'V', def: 'blocked' })])] },
  connection: { label: 'Connection', lib: 1, groups: [G('', [NAME, COMPS])] },
  line: { label: 'Line', groups: [G('', [NAME, F('Connection', 'conn', 'Template and the two endpoints. Current runs first to second, and back as well unless a diode stops it.', { req: 1 }), COMPS])] }
};
const ORDER = Object.keys(TYPES);
const LIBS = ['breaker', 'diode', 'transformer', 'connection', 'consumer', 'supplier', 'curve'];
const NODET = ORDER.filter(t => TYPES[t].node);
const CONSKEYS = ['amperage', 'voltage', 'wattage', 'resistance', 'resistancemin', 'resistancemax', 'minvoltage', 'capacity', 'chargecrate'];
const fieldsOf = t => TYPES[t].groups.flatMap(g => g.f);
const low = s => (s == null ? '' : String(s)).trim().toLowerCase();

/* ===== Document: every source line is kept; untouched lines are written back verbatim ===== */
let S = null, C = null;
const touch = () => { C = null; };
function blank() { return { lines: [], eol: '\r\n', enc: 'utf-8', bom: false, name: 'systems.cfg', pos: {}, next: 1, orig: [] }; }
function decodeBytes(u8) {
  const bom = u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF;
  try { return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bom ? u8.subarray(3) : u8), enc: 'utf-8', bom }; }
  catch (_) { let s = ''; for (const c of u8) s += String.fromCharCode(c); return { text: s, enc: 'latin1', bom: false }; }
}
function encodeText(text) {
  if (S.enc === 'latin1') return Uint8Array.from(text.split(''), c => { const n = c.charCodeAt(0); return n < 256 ? n : 63; });
  const b = new TextEncoder().encode(text); if (!S.bom) return b;
  const o = new Uint8Array(b.length + 3); o.set([0xEF, 0xBB, 0xBF]); o.set(b, 3); return o;
}
function cutComment(s) {
  let i = s.length; for (const m of [';', '//', '/*']) { const j = s.indexOf(m); if (j >= 0 && j < i) i = j; }
  return [s.slice(0, i), s.slice(i)];
}
function parseEntry(text) {
  const m = /^(\s*)([A-Za-z]+)\.(\d+)(\s*=)([\s\S]*)$/.exec(text); if (!m) return null;
  const type = m[2].toLowerCase(); if (!ORDER.includes(type)) return null;
  const [body, comment] = cutComment(m[5]);
  const segs = body.split('#').map(raw => {
    const q = /^(\s*)([^:\s]+)(\s*:\s*)([\s\S]*?)(\s*)$/.exec(raw);
    return q ? { lead: q[1], key: q[2], sep: q[3], value: q[4], trail: q[5] } : { raw };
  });
  return { k: 'e', type, typeRaw: m[2], index: +m[3], head: m[1], eq: m[4], segs, comment, raw: text, dirty: false };
}
const segText = s => s.raw != null ? s.raw : s.lead + s.key + s.sep + s.value + s.trail;
function lineText(l) {
  if (l.k !== 'e' || !l.dirty) return l.raw;
  return l.head + l.typeRaw + '.' + l.index + l.eq + l.segs.map(segText).join('#') + l.comment;
}
function parseDoc(text) {
  const d = blank(), parts = text.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g) || [];
  if (parts[parts.length - 1] === '') parts.pop();
  let inE = false, block = false, crlf = 0, lf = 0;
  for (const p of parts) {
    const eol = /(\r\n|\n|\r)$/.exec(p), t = eol ? p.slice(0, eol.index) : p;
    if (eol) eol[0] === '\r\n' ? crlf++ : lf++;
    let l = null;
    if (block) { if (t.includes('*/')) block = false; }
    else {
      const sec = /^\s*\[([^\]]+)\]/.exec(t);
      if (sec) inE = low(sec[1]) === 'electrical';
      else if (inE) l = parseEntry(t);
      const cm = cutComment(t)[1]; if (cm.startsWith('/*') && !cm.includes('*/')) block = true;
    }
    l = l || { k: 'r', raw: t }; l.id = d.next++; l.eol = eol ? eol[0] : ''; l.el = inE; d.lines.push(l);
  }
  d.eol = crlf || !lf ? '\r\n' : '\n';
  d.orig = d.lines.map(l => ({ id: l.id, text: l.raw }));
  return d;
}
const docText = () => S.lines.map(l => lineText(l) + l.eol).join('');
const seg = (e, key) => e.segs.find(s => s.raw == null && low(s.key) === low(key));
const get = (e, key) => { const s = seg(e, key); return s ? s.value.trim() : undefined; };
const nm = e => get(e, 'Name') || (e.type + '.' + e.index);
const numv = v => { if (v == null || v === '') return undefined; return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?f?$/i.test(v.trim()) ? parseFloat(v) : NaN; };
const num = (e, k, d) => { const n = numv(get(e, k)); return n === undefined || Number.isNaN(n) ? d : n; };
const boolv = (v, d) => v == null || v === '' ? d : /^(1|true|yes)$/i.test(v.trim());
function cache() {
  if (C) return C;
  C = { all: [], type: {}, id: new Map(), name: new Map(), ends: new Map(), adj: new Map() };
  for (const t of ORDER) C.type[t] = [];
  for (const l of S.lines) if (l.k === 'e') {
    C.all.push(l); C.type[l.type].push(l); C.id.set(l.id, l);
    const n = low(get(l, 'Name')); if (n) { if (!C.name.has(n)) C.name.set(n, []); C.name.get(n).push(l); }
  }
  for (const l of C.type.line) { const c = conn(l), x = { c, a: resolve(c.a, NODET), b: resolve(c.b, NODET) }; C.ends.set(l.id, x); for (const n of new Set([x.a, x.b])) if (n) { if (!C.adj.has(n.id)) C.adj.set(n.id, []); C.adj.get(n.id).push(l); } }
  return C;
}
const entries = t => t ? cache().type[t] : cache().all;
const byId = id => cache().id.get(id);

function set(e, key, val) {
  val = val == null ? '' : String(val).replace(/[#;\r\n]|\/\/|\/\*/g, '').trim(); // these would break the hash map
  const s = seg(e, key);
  if (s ? s.value === val : val === '') return;
  e.dirty = true; touch();
  const last = e.segs[e.segs.length - 1];
  if (s && val === '') {
    const i = e.segs.indexOf(s); e.segs.splice(i, 1);
    if (!e.segs.length) e.segs.push({ raw: ' ' });
    else if (i === 0 && e.segs[0].raw == null) e.segs[0].lead = s.lead;
    else if (i === e.segs.length) { const q = e.segs[i - 1]; if (q.raw == null) q.trail = s.trail; }
    return;
  }
  if (s) {
    if (s.trail && !s.trail.includes('\t')) s.trail = ' '.repeat(Math.max(1, s.trail.length + s.value.length - val.length)); // keep columns lined up
    if (s === last && !e.comment) s.trail = '';
    s.value = val; return;
  }
  const n = { lead: '', key, sep: ':', value: val, trail: e.comment ? ' ' : '' };
  if (last.raw != null && !last.raw.trim()) { e.segs.pop(); if (!e.segs.length) n.lead = ' '; }
  else if (last.raw == null) { if (e.comment && last.trail) n.trail = last.trail; last.trail = ' '; }
  e.segs.push(n);
}
function setIndex(e, i) { if (i > 0 && i !== e.index) { e.index = i; e.dirty = true; touch(); } }
function setComment(e, t) {
  t = t.replace(/[\r\n]/g, ' ').trim(); const c = t ? (/^(;|\/\/|\/\*)/.test(t) ? t : '; ' + t) : '';
  if (c === e.comment.trim()) return; e.dirty = true;
  const s = e.segs[e.segs.length - 1]; if (c && s.raw == null && !s.trail) s.trail = ' '; e.comment = c;
}
function freeIndex(t) { const u = new Set(entries(t).map(e => e.index)); let i = 1; while (u.has(i)) i++; return i; }
const hasSection = () => S.lines.some(l => l.el);
const rawLine = text => ({ k: 'r', raw: text, id: S.next++, eol: S.eol, el: true });
function insertAt(i, l) {
  if (i > 0 && !S.lines[i - 1].eol) { S.lines[i - 1].eol = S.eol; l.eol = ''; }
  S.lines.splice(i, 0, l); touch();
}
function ensureSection() {
  if (hasSection()) return;
  const add = ['[ELECTRICAL]', 'major = 2', 'minor = 3'];
  if (S.lines.length && S.lines[S.lines.length - 1].raw.trim()) { const l = rawLine(''); l.el = false; insertAt(S.lines.length, l); }
  add.forEach(t => insertAt(S.lines.length, rawLine(t)));
}
function addEntry(type, props) {
  ensureSection();
  const l = parseEntry(type + '.' + freeIndex(type) + ' = ' + Object.entries(props).filter(p => p[1] !== '' && p[1] != null).map(p => p[0] + ':' + p[1]).join(' #'));
  l.id = S.next++; l.eol = S.eol; l.el = true;
  let at = -1;
  for (let o = ORDER.indexOf(type); o >= 0 && at < 0; o--) S.lines.forEach((x, i) => { if (x.k === 'e' && x.type === ORDER[o]) at = i; });
  if (at < 0) {
    const first = S.lines.findIndex(x => x.k === 'e');
    if (first >= 0) at = first - 1; else S.lines.forEach((x, i) => { if (x.el && x.raw.trim()) at = i; });
  }
  insertAt(at + 1, l); return l;
}
function version() {
  let ma, mi; for (const l of S.lines) if (l.el && l.k === 'r') { const m = /^\s*(major|minor)\s*=\s*(\d+)/i.exec(l.raw); if (m) low(m[1]) === 'major' ? ma = +m[2] : mi = +m[2]; }
  return { major: ma, minor: mi, n: (ma || 0) * 100 + (mi || 0) };
}
function setVersion(maj, min) {
  ensureSection();
  for (const [k, v] of [['major', maj], ['minor', min]]) {
    const l = S.lines.find(x => x.el && x.k === 'r' && new RegExp('^\\s*' + k + '\\s*=', 'i').test(x.raw));
    if (l) l.raw = l.raw.replace(/(=\s*)\d*/, '$1' + v);
    else insertAt(S.lines.findIndex(x => x.el) + (k === 'minor' ? 2 : 1), rawLine(k + ' = ' + v));
  }
}
/* ----- references ----- */
function resolve(ref, types) {
  ref = (ref || '').trim(); if (!ref) return null;
  const ok = e => !types || types.includes(e.type), hits = (cache().name.get(low(ref)) || []).filter(ok);
  if (hits.length) return hits.find(e => get(e, 'Name') === ref) || hits[0];
  const m = /^([a-z]+)\.(\d+)$/i.exec(ref), pick = f => cache().all.find(e => ok(e) && f(e)) || null;
  if (m) return pick(e => e.type === m[1].toLowerCase() && e.index === +m[2]);
  if (/^\d+$/.test(ref) && types && types.length === 1) return pick(e => e.index === +ref);
  return null;
}
function conn(line) {
  const v = get(line, 'Connection') || '';
  let m = /^([^(),]*)\(([^,()]*),([^,()]*)\)$/.exec(v); if (m) return { tpl: m[1].trim(), a: m[2].trim(), b: m[3].trim() };
  m = /^([^,()]*),([^,()]*)$/.exec(v); return m ? { tpl: '', a: m[1].trim(), b: m[2].trim() } : { tpl: '', a: '', b: '', bad: 1 };
}
const setConn = (l, c) => set(l, 'Connection', c.tpl ? c.tpl + '(' + c.a + ',' + c.b + ')' : c.a + ',' + c.b);
const listv = v => (v || '').split(',').map(s => s.trim()).filter(Boolean);
/* Rewrite every reference to target. fn(ref) returns the new text, or null to drop it. */
function mapRefs(target, fn) {
  const hit = (ref, types) => resolve(ref, types) === target, plan = [];
  for (const e of entries()) {
    if (e.type === 'line') {
      const c = conn(e), n = Object.assign({}, c); let ch = 0;
      if (target.type === 'connection' && hit(c.tpl, ['connection'])) { n.tpl = fn(c.tpl) || ''; ch = 1; }
      if (TYPES[target.type].node) for (const k of ['a', 'b']) if (hit(c[k], NODET)) { n[k] = fn(c[k]) || ''; ch = 1; }
      if (ch) plan.push(() => setConn(e, n));
    }
    for (const f of fieldsOf(e.type)) {
      const v = get(e, f.k); if (v == null || !f.to || !f.to.includes(target.type)) continue;
      if (f.t === 'ref' && hit(v, f.to)) plan.push(() => set(e, f.k, fn(v) || ''));
      if (f.t === 'reflist') { const a = listv(v); if (a.some(x => hit(x, f.to))) { const out = a.map(x => hit(x, f.to) ? fn(x) : x).filter(Boolean).join(','); plan.push(() => set(e, f.k, out)); } }
    }
    if (target.type === 'curve') for (const s of e.segs) if (s.raw == null && /\[\s*curve\./i.test(s.value)) {
      const out = s.value.replace(/(\[\s*curve\.)(\w+)/gi, (x, p, q) => hit(q, ['curve']) ? p + (fn(q) || q) : x); if (out !== s.value) plan.push(() => set(e, s.key, out));
    }
  }
  plan.forEach(p => p()); return plan.length;
}
function users(target) {
  const out = [];
  for (const e of entries()) {
    if (e.type === 'line' && target.type === 'connection' && resolve(conn(e).tpl, ['connection']) === target) out.push(e);
    for (const f of fieldsOf(e.type)) { if (!f.to || !f.to.includes(target.type)) continue; const v = get(e, f.k); if (v == null) continue; for (const r of (f.t === 'reflist' ? listv(v) : [v])) if (resolve(r, f.to) === target) out.push(e); }
    if (target.type === 'curve') for (const s of e.segs) if (s.raw == null) for (const m of s.value.matchAll(/\[\s*curve\.(\w+)/gi)) if (resolve(m[1], ['curve']) === target) out.push(e);
  }
  return out;
}
/* Returns an error string if the name is taken, so references can never silently change owner. */
function rename(e, to) {
  to = to.trim().replace(/\W/g, '_'); if (!to) return 'A name is required.'; if (to === get(e, 'Name')) return '';
  if (entries().some(x => x !== e && low(get(x, 'Name')) === low(to))) return '"' + to + '" is already in use.';
  mapRefs(e, () => to); set(e, 'Name', to); return '';
}
function uniqueName(base) {
  base = base.replace(/\W/g, '_'); const u = cache().name; if (!u.has(low(base))) return base;
  const b = base.replace(/_?\d+$/, ''); let i = 1; while (u.has(low(b + '_' + i))) i++; return b + '_' + i;
}
const lineEnds = l => { cache(); return C.ends.get(l.id); };
const linesOf = node => { cache(); return C.adj.get(node.id) || []; };
function removeEntry(e) {
  if (!S.lines.includes(e)) return;
  if (TYPES[e.type].node) linesOf(e).slice().forEach(dropLine);
  else if (e.type !== 'line') mapRefs(e, () => null);
  dropLine(e);
}
function dropLine(e) { const i = S.lines.indexOf(e); if (i < 0) return; if (i === S.lines.length - 1 && !e.eol && i > 0) S.lines[i - 1].eol = ''; S.lines.splice(i, 1); delete S.pos[e.id]; touch(); }
function chain(line) {
  const c = conn(line), t = c.tpl ? resolve(c.tpl, ['connection']) : null, o = [];
  if (t) listv(get(t, 'Components')).forEach(r => { const x = resolve(r, COMPS.to); if (x) o.push({ e: x, via: t }); });
  listv(get(line, 'Components')).forEach(r => { const x = resolve(r, COMPS.to); if (x) o.push({ e: x, via: null }); });
  return o;
}
/* ----- electrical values ----- */
const supplyOf = e => (e.type === 'supplier' ? null : resolve(get(e, 'SupplierCfg'), ['supplier'])) || e;
function supplyType(e) { const s = supplyOf(e), v = low(get(s, 'SType')); return v === 'dc' ? 'DC' : v === 'battery' ? 'Battery' : 'AC'; }
const consumerOf = e => resolve(get(e, 'ConsumerCfg'), ['consumer']) || e;
function load(e) { // design values; the missing ones inferred the way the SDK lists
  const c = consumerOf(e), V0 = num(c, 'Voltage'), I0 = num(c, 'Amperage'), P0 = num(c, 'Wattage'), R0 = num(c, 'Resistance', num(c, 'ResistanceMin'));
  const given = [V0, I0, P0, R0].filter(x => x !== undefined).length;
  let V = V0, I = I0, P = P0, R = R0;
  if (V === undefined) V = I0 !== undefined && R0 !== undefined ? I0 * R0 : P0 !== undefined && I0 ? P0 / I0 : P0 !== undefined && R0 !== undefined ? Math.sqrt(P0 * R0) : undefined;
  if (I === undefined) I = V !== undefined && R0 ? V / R0 : P0 !== undefined && V ? P0 / V : undefined;
  if (P === undefined) P = V !== undefined && I !== undefined ? V * I : undefined;
  if (R === undefined) R = V !== undefined && I ? V / I : undefined;
  return { V, I, P, R, given, min: num(c, 'MinVoltage', V === undefined ? 0 : V / 2) };
}
function sourceVolts(e) { if (e.type === 'battery') return load(e).V; const t = supplyType(e), s = supplyOf(e); return t === 'DC' ? num(s, 'Voltage') : t === 'AC' ? num(s, 'Vrms') : undefined; }

/* ===== Trace: which components are live, at roughly what voltage ===== */
let simOff = new Set(), simOpen = new Set(); // "type:name" of sources switched off / lines opened by hand
const key = e => e.type + ':' + low(nm(e));
function pass(V, comps, rev, ver) {
  if (!(V > 0)) return 0;
  let v = V; const seq = rev ? comps.slice().reverse() : comps;
  for (const { e } of seq) {
    if (e.type === 'diode') { if (!rev) v = Math.max(0, v - num(e, 'ForwardVoltage', 0)); else { const r = num(e, 'ReverseVoltage'); v = r === undefined ? 0 : Math.max(0, v - r); } }
    else if (e.type === 'transformer' && (v > 0 || ver < 203)) v = num(e, 'TargetVoltage', v); // before 2.3 a transformer regenerates a killed voltage
  }
  return v;
}
function trace(all) {
  const ver = version().n, nodes = NODET.flatMap(t => entries(t)), carry = n => n.type === 'bus' || TYPES[n.type].src;
  const L = entries('line').map(l => Object.assign({ l, comps: chain(l) }, lineEnds(l))).filter(x => x.a && x.b && x.a !== x.b);
  const relays = entries('relay').map(r => ({ r, line: resolve(get(r, 'ManagedLine'), ['line']), thr: num(r, 'TensionThreshold', 0.1), dwp: boolv(get(r, 'DisconnectWhenPowered'), true) }));
  const pow = new Map(relays.map(x => [x.r.id, false])); let V, closed, stable = false;
  for (let it = 0; it < 16 && !stable; it++) {
    closed = new Map(L.map(x => [x.l.id, all || !simOpen.has(key(x.l))]));
    if (!all) for (const x of relays) if (x.line) { const p = pow.get(x.r.id); if (x.dwp ? p : !p) closed.set(x.line.id, false); }
    V = new Map(nodes.map(n => [n.id, TYPES[n.type].src && (all || !simOff.has(key(n))) ? (sourceVolts(n) || 0) : 0]));
    for (let k = 0, ch = true; ch && k < nodes.length + 5; k++) {
      ch = false;
      for (const x of L) if (closed.get(x.l.id)) for (const [p, q, rev] of [[x.a, x.b, false], [x.b, x.a, true]]) {
        if (!carry(p) || TYPES[q.type].src) continue;
        const v = pass(V.get(p.id), x.comps, rev, ver); if (v > V.get(q.id) + 1e-6) { V.set(q.id, v); ch = true; }
      }
    }
    stable = true;
    for (const x of relays) { const p = V.get(x.r.id) >= x.thr && V.get(x.r.id) > 0; if (p !== pow.get(x.r.id)) { pow.set(x.r.id, p); stable = false; } }
  }
  return { V, closed, stable, pow };
}

/* ===== Checks ===== */
const r3 = x => +x.toPrecision(3);
function check() {
  const out = [], add = (sev, e, rule, msg) => out.push({ sev, id: e ? e.id : 0, rule, msg: (e ? nm(e) + ': ' : '') + msg });
  if (!S || !hasSection()) return out;
  const ver = version(), es = entries(), idx = {};
  if (ver.major !== 2) add('error', null, 'Version', 'major is ' + (ver.major === undefined ? 'missing' : ver.major) + '. These components need major = 2.');
  else if (ver.minor === undefined) add('error', null, 'Version', 'minor is missing. Both major and minor are required.');
  for (const e of es) (idx[e.type + '.' + e.index] = idx[e.type + '.' + e.index] || []).push(e);
  for (const a of cache().name.values()) a.slice(1).forEach(e => add(a.some(x => x !== e && x.type === e.type) ? 'error' : 'warn', e, 'Duplicate name', e.type + '.' + e.index + ' shares its name with ' + a.filter(x => x !== e).map(x => x.type + '.' + x.index).join(', ')));
  for (const [k, a] of Object.entries(idx)) a.slice(1).forEach(e => add('error', e, 'Duplicate index', k + ' is defined ' + a.length + ' times'));
  for (const t of ORDER) {
    const n = new Set(entries(t).map(e => e.index)), max = Math.max(0, ...n), gap = []; for (let i = 1; i < max; i++) if (!n.has(i)) gap.push(i);
    if (gap.length) add('info', null, 'Index gap', t + ' skips ' + gap.slice(0, 6).join(', ') + (gap.length > 6 ? '…' : '') + '. The SDK does not say whether gaps are safe.');
  }
  for (const e of es) {
    const fs = fieldsOf(e.type), known = new Map(); for (const f of fs) if (!known.has(low(f.k))) known.set(low(f.k), f);
    for (const f of fs) if (f.req && !get(e, f.k) && f.t !== 'conn') add('error', e, 'Missing key', e.type + '.' + e.index + ' needs ' + f.k);
    const n = get(e, 'Name'), seen = new Set(); if (n && /\W/.test(n)) add('error', e, 'Invalid name', 'names cannot contain spaces or special characters');
    for (const s of e.segs) {
      if (s.raw != null) { if (s.raw.trim()) add('warn', e, 'Unparsed text', '"' + s.raw.trim().slice(0, 40) + '" is not a Key:Value pair'); continue; }
      const f = known.get(low(s.key)), v = s.value.trim();
      if (seen.has(low(s.key))) add('warn', e, 'Repeated key', s.key + ' appears twice'); seen.add(low(s.key));
      if (!f) { add('info', e, 'Undocumented key', s.key + ' is not documented for ' + e.type); continue; }
      if (f.k !== s.key) add('info', e, 'Key spelling', s.key + ' is documented as ' + f.k);
      if (v === '') { add('warn', e, 'Empty value', s.key + ' has no value'); continue; }
      if (f.t === 'num') {
        if (Number.isNaN(numv(v)) && !/^\[.*\]$/.test(v)) add('error', e, 'Not a number', s.key + ' = "' + v + '" is neither a number nor a [data…]/[curve…] expression');
        else if ((v.match(/[[(]/g) || []).length !== (v.match(/[\])]/g) || []).length) add('error', e, 'Expression', s.key + ' has unbalanced brackets');
      }
      if (f.t === 'bool' && !/^(0|1|true|false)$/i.test(v)) add('warn', e, 'Boolean', s.key + ' = "' + v + '"');
      if (f.t === 'enum' && !f.opts.includes(v)) { const m = f.opts.find(o => low(o) === low(v)); add(m ? 'warn' : 'error', e, m ? 'Value spelling' : 'Unknown value', m ? v + ' is documented as ' + m : s.key + ' = "' + v + '" is not a documented value'); }
      if (f.t === 'ref' && !resolve(v, f.to)) add('error', e, 'Broken reference', f.k + ' points at "' + v + '", which is not a ' + f.to.join('/'));
      if (f.t === 'reflist') for (const r of listv(v)) if (!resolve(r, f.to)) { const w = resolve(r); add('error', e, 'Broken reference', f.k + ' lists "' + r + '", ' + (w ? 'which is a ' + w.type : 'which does not exist')); }
      if (f.t === 'points') {
        const p = listv(v).map(x => x.split(':').map(Number));
        if (p.some(q => q.length !== 2 || q.some(Number.isNaN))) add('error', e, 'Curve', 'points must be x:y pairs');
        else for (let i = 1; i < p.length; i++) if (p[i][0] <= p[i - 1][0]) { add('error', e, 'Curve', 'x values must ascend (' + p[i - 1][0] + ' then ' + p[i][0] + ')'); break; }
      }
      for (const m of v.matchAll(/\[\s*curve\.(\w+)/gi)) if (!resolve(m[1], ['curve'])) add('error', e, 'Broken reference', s.key + ' uses curve "' + m[1] + '", which does not exist');
    }
    if (['circuit', 'battery', 'consumer'].includes(e.type)) {
      const c = e.type === 'consumer' ? null : resolve(get(e, 'ConsumerCfg'), ['consumer']);
      if (c) {
        const ig = e.segs.filter(s => s.raw == null && CONSKEYS.includes(low(s.key))).map(s => s.key); if (ig.length) add('warn', e, 'Ignored keys', ig.join(', ') + ' ignored because ConsumerCfg is set');
        if (e.type === 'battery' && low(get(c, 'CType')) !== 'battery') add('error', e, 'Consumer type', nm(c) + ' must be CType:Battery');
      } else if (!get(e, 'ConsumerCfg')) {
        const d = load(e), mn = seg(e, 'ResistanceMin'), mx = seg(e, 'ResistanceMax');
        const off = (a, b) => Math.abs(a - b) > 0.05 * Math.max(Math.abs(a), Math.abs(b), 1e-9);
        if (d.given < 2) add('error', e, 'Consumption', 'needs at least two of Voltage, Amperage, Wattage, Resistance');
        if (seg(e, 'Resistance') && (mn || mx)) add('error', e, 'Consumption', 'Resistance cannot be combined with ResistanceMin/Max');
        if (!!mn !== !!mx) add('error', e, 'Consumption', 'ResistanceMin and ResistanceMax go together');
        if (d.given > 2 && !mn) {
          const V = num(e, 'Voltage'), I = num(e, 'Amperage'), P = num(e, 'Wattage'), R = num(e, 'Resistance'), D = x => x !== undefined;
          const why = D(V) && D(I) && R && off(I, V / R) ? V + ' V / ' + R + ' Ω = ' + r3(V / R) + ' A, but Amperage is ' + I
            : D(V) && D(I) && D(P) && off(P, V * I) ? V + ' V × ' + I + ' A = ' + r3(V * I) + ' W, but Wattage is ' + P
            : D(V) && R && D(P) && off(P, V * V / R) ? V + '² / ' + R + ' Ω = ' + r3(V * V / R) + ' W, but Wattage is ' + P : '';
          if (why) add('warn', e, 'Contradicting consumption', why);
        }
        if ((e.type === 'battery' || low(get(e, 'CType')) === 'battery') && !get(e, 'Capacity')) add('error', e, 'Missing key', 'a battery consumer needs Capacity');
      }
    }
    if (['generator', 'externalpower', 'battery', 'supplier'].includes(e.type)) {
      const t = supplyType(e), s = supplyOf(e);
      if (s !== e) { const ig = e.segs.filter(x => x.raw == null && [...ACK, STYPE, BTY].some(f => low(f.k) === low(x.key))).map(x => x.key); if (ig.length) add('warn', e, 'Ignored keys', ig.join(', ') + ' ignored because SupplierCfg is set'); }
      if (e.type === 'battery' && t !== 'Battery') add('error', e, 'Supply type', 'a battery needs SType:Battery');
      if ((e.type === 'generator' || e.type === 'externalpower') && t === 'Battery') add('error', e, 'Supply type', 'must be AC or DC, not Battery');
      if (s === e && t === 'AC' && e.type !== 'battery') {
        const miss = ACK.filter(f => f.reqAC && !get(e, f.k)).map(f => f.k); if (miss.length) add(miss.includes('Vrms') ? 'error' : 'warn', e, 'Missing key', 'AC supply needs ' + miss.join(', '));
        if (get(e, 'TensionDropRPM')) { const x = ['Frequency', 'Phase', 'ReferenceFrequency', 'ReferenceRPM', 'NumberOfPoles'].filter(k => get(e, k)); if (x.length) add('info', e, 'Ignored keys', x.join(', ') + ' unused because TensionDropRPM is set'); }
        if (Number.isFinite(numv(get(e, 'GovernedRPM')))) add('info', e, 'Infinite supply', 'GovernedRPM is a fixed value, so this source never drops out');
      }
      if (s === e && t === 'DC' && !get(e, 'Voltage')) add('error', e, 'Missing key', 'DC supply needs Voltage');
    }
    if (e.type === 'line') {
      const { c, a, b } = lineEnds(e), ch = chain(e);
      if (c.bad) add('error', e, 'Broken line', 'Connection must be A,B or Template(A,B)');
      else {
        for (const [r, x] of [[c.a, a], [c.b, b]]) if (!x) { const w = resolve(r); add('error', e, 'Broken line', 'endpoint "' + r + '" ' + (w ? 'is a ' + w.type + ', not something a line can end on' : 'does not exist')); }
        if (a && a === b) add('error', e, 'Broken line', 'both ends are ' + nm(a));
        if (c.tpl && !resolve(c.tpl, ['connection'])) add('error', e, 'Broken reference', 'connection "' + c.tpl + '" does not exist');
      }
      const di = ch.findIndex(x => x.e.type === 'diode'), ti = ch.findIndex((x, i) => x.e.type === 'transformer' && di >= 0 && i !== di);
      if (ti >= 0 && ver.major === 2 && ver.n < 203) add('warn', e, 'Phantom transformer voltage', 'before 2.3 a transformer outputs its target voltage even when a diode ahead of it blocks. minor = 3 fixes this.');
      for (const x of ch) if (x.e.type === 'breaker') { const l = [a, b].find(n => n && n.type === 'circuit'); if (l) { const I = load(l).I, r = num(x.e, 'RatedCurrent'); if (I > r) add('warn', e, 'Breaker too small', nm(l) + ' draws ' + r3(I) + ' A through ' + nm(x.e) + ' (' + r + ' A)'); } }
    }
    if (TYPES[e.type].node) {
      const ls = linesOf(e);
      if (!ls.length) add(e.type === 'circuit' || e.type === 'relay' ? 'warn' : 'info', e, 'Not connected', e.type + ' has no line');
      else if (e.type !== 'bus' && ls.length > 1) add('error', e, 'Too many lines', 'only a bus can have more than one line (has ' + ls.length + ': ' + ls.map(nm).join(', ') + ')');
    }
    if (TYPES[e.type].lib && !users(e).length) add('info', e, 'Unused', e.type + ' is never used');
  }
  const seenL = {};
  for (const l of entries('line')) { const { a, b } = lineEnds(l); if (!a || !b) continue; const k = [a.id, b.id].sort().join(); if (seenL[k]) add('warn', l, 'Parallel line', 'joins the same two components as ' + nm(seenL[k])); else seenL[k] = l; }
  const t = trace(true);
  for (const e of es) {
    if (!TYPES[e.type].node || !linesOf(e).length || TYPES[e.type].src) continue; const v = t.V.get(e.id);
    if (!(v > 0)) add('warn', e, 'No power path', 'never receives power, even with every source on and every line closed');
    else if (e.type === 'circuit') { const d = load(e); if (d.V > 0 && v > d.V * 1.25) add('warn', e, 'Voltage mismatch', 'designed for ' + r3(d.V) + ' V, fed about ' + r3(v) + ' V with all sources on'); else if (v < d.min) add('warn', e, 'Voltage mismatch', 'needs ' + r3(d.min) + ' V, gets at most ' + r3(v) + ' V'); }
  }
  const rank = { error: 0, warn: 1, info: 2 }; return out.sort((a, b) => rank[a.sev] - rank[b.sev]);
}
function changes() { // ordered diff of the opened file against the current document
  const o = S.orig, cur = new Set(S.lines.map(l => l.id)), om = new Map(o.map(x => [x.id, x.text])), out = []; let i = 0;
  for (const l of S.lines) {
    const t = lineText(l); if (!om.has(l.id)) { out.push(['+', t]); continue; }
    while (i < o.length && o[i].id !== l.id) { if (!cur.has(o[i].id)) out.push(['-', o[i].text]); i++; }
    i++; if (t !== om.get(l.id)) out.push(['-', om.get(l.id)], ['+', t]);
  }
  for (; i < o.length; i++) if (!cur.has(o[i].id)) out.push(['-', o[i].text]);
  return out;
}
