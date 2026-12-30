// Periodontograma: datos, recorrido del sondaje e intérprete de comandos dictados.
// Todo es puro (sin React ni navegador) para poder probarlo con texto.

export const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
export const SIDES = { V: 'vestibular', L: 'palatino/lingual' };
export const SITE_NAMES = ['distal', 'medio', 'mesial'];
const MOLARS = new Set([18, 17, 16, 28, 27, 26, 48, 47, 46, 38, 37, 36]);
export const hasFurcation = (n) => MOLARS.has(n) || n === 14 || n === 24;
export const isUpper = (n) => n < 30;
const sideLabel = (n, side) => (side === 'V' ? 'vestibular' : isUpper(n) ? 'palatino' : 'lingual');

// Los sitios se guardan en orden anatómico [distal, medio, mesial].
// En el gráfico, los cuadrantes 1 y 4 (a la izquierda) se dibujan distal→mesial y los 2 y 3 al revés.
export const drawOrder = (n) => ([1, 4].includes(Math.floor(n / 10)) ? [0, 1, 2] : [2, 1, 0]);

// Recorrido habitual del sondaje: superior vestibular 18→28, superior palatino 28→18,
// inferior lingual 38→48 e inferior vestibular 48→38.
export const PATH = [
  ...UPPER.map((tooth) => ({ tooth, side: 'V', dir: 1 })),
  ...[...UPPER].reverse().map((tooth) => ({ tooth, side: 'L', dir: -1 })),
  ...[...LOWER].reverse().map((tooth) => ({ tooth, side: 'L', dir: -1 })),
  ...LOWER.map((tooth) => ({ tooth, side: 'V', dir: 1 })),
];
// Orden en que se dictan los tres sitios de una pieza en ese tramo del recorrido
export const siteOrder = (step) => (step.dir === 1 ? drawOrder(step.tooth) : [...drawOrder(step.tooth)].reverse());

const emptySite = () => ({ pd: null, mg: null, bop: false, sup: false, plq: false });
const emptyTooth = () => ({ absent: false, implant: false, mobility: null, furcation: { V: 0, L: 0 }, V: [emptySite(), emptySite(), emptySite()], L: [emptySite(), emptySite(), emptySite()] });

export function newChart(date = new Date().toISOString().slice(0, 10)) {
  return { date, teeth: Object.fromEntries([...UPPER, ...LOWER].map((n) => [n, emptyTooth()])) };
}

// Completa un periodontograma que llegue incompleto (datos viejos, importados o editados a mano)
export function normalizeChart(chart, date) {
  const base = newChart(chart?.date || date);
  const teeth = chart && typeof chart.teeth === 'object' && chart.teeth ? chart.teeth : {};
  for (const n of Object.keys(base.teeth)) {
    const t = teeth[n];
    if (!t || typeof t !== 'object') continue;
    const e = base.teeth[n];
    const sites = (list) => [0, 1, 2].map((i) => ({ ...emptySite(), ...(Array.isArray(list) && list[i] && typeof list[i] === 'object' ? list[i] : {}) }));
    base.teeth[n] = { ...e, ...t, furcation: { ...e.furcation, ...(t.furcation || {}) }, V: sites(t.V), L: sites(t.L) };
  }
  return { ...(chart || {}), date: base.date, teeth: base.teeth };
}

// Estado de la sesión de dictado: dónde está el cursor y qué se está cargando
export function newSession(chart) {
  return { chart, mode: 'pd', step: firstStep(chart, 0), site: 0, last: null, history: [] };
}

function firstStep(chart, from, dir = 1) {
  for (let i = from; i >= 0 && i < PATH.length; i += dir) if (!chart.teeth[PATH[i].tooth].absent) return i;
  return dir === 1 ? PATH.length : 0;
}

export const cursorOf = (s) => {
  if (s.step >= PATH.length) return null;
  const step = PATH[s.step];
  return { tooth: step.tooth, side: step.side, site: siteOrder(step)[s.site] };
};

export function describeCursor(s) {
  const c = cursorOf(s);
  if (!c) return s.mode === 'pd' ? 'Sondaje completo' : 'Margen completo';
  return `Pieza ${c.tooth} · ${sideLabel(c.tooth, c.side)} · ${SITE_NAMES[c.site]}`;
}

// ---------- Interpretación del texto dictado ----------
const WORDS = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 };
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[,.;:!?¿¡]/g, ' ');

// Convierte el texto en una lista de palabras y números. Los reconocedores suelen escribir
// "tres dos tres" como "323": cada cifra cuenta como un valor (salvo 10, que es "diez").
export function tokenize(text) {
  const out = [];
  for (const w of norm(text).split(/\s+/).filter(Boolean)) {
    if (/^-?\d+$/.test(w)) {
      const neg = w.startsWith('-'); const d = w.replace('-', '');
      if (d === '10' || d.length === 1) out.push({ n: (neg ? -1 : 1) * Number(d) });
      else d.split('').forEach((c, i) => out.push({ n: (neg && i === 0 ? -1 : 1) * Number(c) }));
    } else if (w in WORDS) out.push({ n: WORDS[w] });
    else out.push({ w });
  }
  return out;
}

const is = (tok, ...words) => tok && tok.w && words.some((x) => tok.w === x || tok.w.startsWith(x));

function clone(s) { return { ...s, chart: structuredClone(s.chart), history: s.history.slice(-200) }; }

function setValue(s, value) {
  const c = cursorOf(s);
  if (!c) return { s, msg: 'Ya se completaron todas las piezas' };
  const site = s.chart.teeth[c.tooth][c.side][c.site];
  s.history.push({ step: s.step, site: s.site, tooth: c.tooth, side: c.side, idx: c.site, field: s.mode, prev: site[s.mode], last: s.last });
  site[s.mode] = value;
  s.last = { tooth: c.tooth, side: c.side, site: c.site };
  advance(s);
  return { s, msg: `${c.tooth} ${SITE_NAMES[c.site]}: ${value}` };
}

function advance(s) {
  if (s.site < 2) { s.site += 1; return; }
  s.site = 0; s.step = firstStep(s.chart, s.step + 1);
}

function undo(s) {
  const h = s.history.pop();
  if (!h) return { s, msg: 'No hay nada para borrar' };
  s.chart.teeth[h.tooth][h.side][h.idx][h.field] = h.prev;
  s.step = h.step; s.site = h.site; s.last = h.last; s.mode = h.field;
  return { s, msg: `Borrado: ${h.tooth} ${SITE_NAMES[h.idx]}` };
}

// Marca sangrado, supuración o placa: en el último sitio cargado, o en los tres sitios de esa cara con "todos"
function flag(s, key, all, label) {
  const target = s.last || (cursorOf(s) && { ...cursorOf(s) });
  if (!target) return { s, msg: 'Primero dictá una profundidad' };
  const sites = s.chart.teeth[target.tooth][target.side];
  if (all) sites.forEach((x) => { x[key] = true; }); else sites[target.site][key] = !sites[target.site][key];
  return { s, msg: `${label} en ${target.tooth} ${all ? sideLabel(target.tooth, target.side) : SITE_NAMES[target.site]}` };
}

const lastTooth = (s) => (s.last ? s.last.tooth : cursorOf(s)?.tooth);

// Aplica un texto dictado (o escrito). Devuelve la sesión nueva y los mensajes para mostrar.
export function applyText(session, text) {
  let s = clone(session);
  const msgs = [];
  const toks = tokenize(text);
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i]; const next = toks[i + 1];
    const say = (r) => { s = r.s; if (r.msg) msgs.push(r.msg); };
    if (t.n !== undefined) {
      if (s.mode === 'pd' && (t.n < 0 || t.n > 15)) { msgs.push(`Valor fuera de rango: ${t.n}`); continue; }
      say(setValue(s, t.n));
    } else if (is(t, 'menos') && next?.n !== undefined) {
      say(setValue(s, s.mode === 'mg' ? -next.n : next.n)); i += 1;
    } else if (is(t, 'atras', 'borra', 'corregi', 'corrige', 'volver')) {
      say(undo(s));
    } else if (is(t, 'sangr', 'sangrado')) {
      const all = is(next, 'todo', 'toda'); if (all) i += 1; say(flag(s, 'bop', all, 'Sangrado'));
    } else if (is(t, 'supur', 'pus')) {
      const all = is(next, 'todo', 'toda'); if (all) i += 1; say(flag(s, 'sup', all, 'Supuración'));
    } else if (is(t, 'placa')) {
      const all = is(next, 'todo', 'toda'); if (all) i += 1; say(flag(s, 'plq', all, 'Placa'));
    } else if (is(t, 'movil')) {
      const n = lastTooth(s);
      if (next?.n !== undefined && n) { s.chart.teeth[n].mobility = Math.min(3, Math.max(0, next.n)); msgs.push(`Movilidad ${next.n} en ${n}`); i += 1; }
      else msgs.push('Decí "movilidad" y el grado (0 a 3)');
    } else if (is(t, 'furca')) {
      const target = s.last || cursorOf(s);
      if (next?.n !== undefined && target) {
        if (!hasFurcation(target.tooth)) msgs.push(`La pieza ${target.tooth} no tiene furcación`);
        else { s.chart.teeth[target.tooth].furcation[target.side] = Math.min(3, Math.max(0, next.n)); msgs.push(`Furcación ${next.n} en ${target.tooth} ${sideLabel(target.tooth, target.side)}`); }
        i += 1;
      } else msgs.push('Decí "furcación" y el grado (1 a 3)');
    } else if (is(t, 'ausente', 'falta')) {
      const c = cursorOf(s);
      if (c) { s.chart.teeth[c.tooth].absent = true; s.site = 0; s.step = firstStep(s.chart, s.step + 1); msgs.push(`Pieza ${c.tooth} ausente`); }
    } else if (is(t, 'implante')) {
      const n = cursorOf(s)?.tooth || lastTooth(s);
      if (n) { s.chart.teeth[n].implant = !s.chart.teeth[n].implant; msgs.push(`Implante en ${n}`); }
    } else if (is(t, 'siguiente', 'salta', 'saltar', 'proxim')) {
      s.site = 0; s.step = firstStep(s.chart, s.step + 1); msgs.push(describeCursor(s));
    } else if (is(t, 'margen', 'recesion')) {
      s.mode = 'mg'; s.step = firstStep(s.chart, 0); s.site = 0; s.last = null; msgs.push('Cargando margen gingival');
    } else if (is(t, 'profundidad', 'sondaje', 'bolsa')) {
      s.mode = 'pd'; s.step = firstStep(s.chart, 0); s.site = 0; s.last = null; msgs.push('Cargando profundidad de sondaje');
    } else if (is(t, 'pieza', 'diente') && next?.n !== undefined) {
      // "pieza tres seis" o "pieza 36"
      let num = next.n; let used = 1;
      if (toks[i + 2]?.n !== undefined && num < 10) { num = num * 10 + toks[i + 2].n; used = 2; }
      const at = PATH.findIndex((p, k) => p.tooth === num && k >= 0 && (PATH[s.step]?.side ? p.side === PATH[s.step].side : true));
      const idx = at >= 0 ? at : PATH.findIndex((p) => p.tooth === num);
      if (idx >= 0) { s.step = idx; s.site = 0; msgs.push(describeCursor(s)); } else msgs.push(`No encontré la pieza ${num}`);
      i += used;
    }
    // Las demás palabras (por ejemplo "y", "milímetros" o charla de fondo) se ignoran
  }
  return { session: s, msgs };
}

// ---------- Índices ----------
export function summary(chart) {
  let sites = 0, bop = 0, plq = 0, pd4 = 0, pd6 = 0, pdSum = 0, pdN = 0, calSum = 0, calN = 0, present = 0;
  for (const n of [...UPPER, ...LOWER]) {
    const t = chart.teeth[n];
    if (t.absent) continue;
    present += 1;
    for (const side of ['V', 'L']) {
      for (const x of t[side]) {
        if (x.pd == null) continue;
        sites += 1; pdSum += x.pd; pdN += 1;
        if (x.bop) bop += 1; if (x.plq) plq += 1;
        if (x.pd >= 4) pd4 += 1; if (x.pd >= 6) pd6 += 1;
        calSum += x.pd + (x.mg || 0); calN += 1;
      }
    }
  }
  const pct = (a) => (sites ? Math.round((a / sites) * 100) : 0);
  return {
    present, sites, bopPct: pct(bop), plqPct: pct(plq), pd4, pd6,
    pdMean: pdN ? Math.round((pdSum / pdN) * 10) / 10 : 0,
    calMean: calN ? Math.round((calSum / calN) * 10) / 10 : 0,
  };
}

// Lleva el cursor a un sitio elegido con clic
export function moveTo(session, tooth, side, site, mode = session.mode) {
  const step = PATH.findIndex((p) => p.tooth === tooth && p.side === side);
  if (step < 0) return session;
  return { ...session, mode, step, site: siteOrder(PATH[step]).indexOf(site) };
}

// Cambia a mano un dato de una pieza (clic en sangrado, placa, movilidad, etc.)
export function editTooth(session, tooth, fn) {
  const chart = structuredClone(session.chart);
  fn(chart.teeth[tooth]);
  let s = { ...session, chart };
  if (chart.teeth[tooth].absent && cursorOf(s)?.tooth === tooth) s = { ...s, site: 0, step: firstStep(chart, s.step + 1) };
  return s;
}
