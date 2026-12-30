import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import {
  LOWER, PATH, SITE_NAMES, UPPER, applyText, cursorOf, describeCursor, drawOrder, editTooth, hasFurcation, isUpper, moveTo, newSession, summary,
} from '../lib/perio.js';

// Cada arcada se muestra en dos tramos enfrentados: arriba la cara externa con las raíces hacia arriba
// y abajo la interna con las raíces hacia abajo, de modo que las coronas quedan en el centro.
const BANDS = [
  { teeth: UPPER, side: 'V', title: 'Superior · vestibular', rootsUp: true },
  { teeth: UPPER, side: 'L', title: 'Superior · palatino', rootsUp: false },
  { teeth: LOWER, side: 'L', title: 'Inferior · lingual', rootsUp: true },
  { teeth: LOWER, side: 'V', title: 'Inferior · vestibular', rootsUp: false },
];
const TW = 48; // ancho de cada pieza en el gráfico
const SITE_X = [10, 24, 38];
const MM = 4.6; // píxeles por milímetro
const R = 62; // largo de la raíz dibujada
const C = 32; // alto de la corona
const PAD = 6;
const CEJ = PAD + R; // unión amelocementaria (con las raíces hacia arriba)
const GH = PAD + R + C + PAD;

// Dibujo de cada tipo de pieza, con las raíces hacia arriba: raíz de 0 a R y corona de R a R + C
const kindOf = (n) => { const d = n % 10; return d <= 2 ? 'incisivo' : d === 3 ? 'canino' : d <= 5 ? 'premolar' : 'molar'; };
function toothPaths(n) {
  const k = kindOf(n); const up = isUpper(n); const B = R + C;
  if (k === 'incisivo') return {
    roots: [`M12 ${R} C12 ${R * 0.5} 18 4 24 3 C30 4 36 ${R * 0.5} 36 ${R} Z`],
    crown: `M11 ${R} L37 ${R} C40 ${R + 12} 39 ${B - 6} 37 ${B - 1} Q24 ${B + 2} 11 ${B - 1} C9 ${B - 6} 8 ${R + 12} 11 ${R} Z`,
  };
  if (k === 'canino') return {
    roots: [`M12 ${R} C11 ${R * 0.45} 18 -3 24 -4 C30 -3 37 ${R * 0.45} 36 ${R} Z`],
    crown: `M11 ${R} L37 ${R} C42 ${R + 10} 40 ${B - 9} 35 ${B - 5} L24 ${B + 2} L13 ${B - 5} C8 ${B - 9} 6 ${R + 10} 11 ${R} Z`,
  };
  if (k === 'premolar') return {
    roots: up && (n === 14 || n === 24)
      ? [`M10 ${R} C9 ${R * 0.5} 13 8 17 7 C21 8 24 ${R * 0.55} 24 ${R} Z`, `M24 ${R} C24 ${R * 0.55} 27 8 31 7 C35 8 39 ${R * 0.5} 38 ${R} Z`, `M10 ${R} L38 ${R} L35 ${R - 14} Q24 ${R - 9} 13 ${R - 14} Z`]
      : [`M11 ${R} C11 ${R * 0.5} 17 6 24 5 C31 6 37 ${R * 0.5} 37 ${R} Z`],
    crown: `M9 ${R} L39 ${R} C44 ${R + 10} 42 ${B - 4} 38 ${B} Q31 ${B - 5} 24 ${B - 1} Q17 ${B - 5} 10 ${B} C6 ${B - 4} 4 ${R + 10} 9 ${R} Z`,
  };
  const apex = up ? 9 : 5;
  return {
    back: up ? `M17 ${R} C16 ${R * 0.5} 20 4 24 3 C28 4 32 ${R * 0.5} 31 ${R} Z` : null, // raíz palatina, detrás
    roots: [
      `M5 ${R} C3 ${R * 0.55} 7 ${apex + 1} 12 ${apex} C17 ${apex + 1} 21 ${R * 0.6} 22 ${R} Z`,
      `M26 ${R} C27 ${R * 0.6} 31 ${apex + 1} 36 ${apex} C41 ${apex + 1} 45 ${R * 0.55} 43 ${R} Z`,
      `M5 ${R} L43 ${R} L41 ${R - 15} Q24 ${R - 8} 7 ${R - 15} Z`,
    ],
    crown: `M3 ${R} L45 ${R} C49 ${R + 11} 47 ${B - 4} 43 ${B} Q37 ${B - 5} 31 ${B - 1} Q24 ${B - 6} 17 ${B - 1} Q11 ${B - 5} 5 ${B} C1 ${B - 4} -1 ${R + 11} 3 ${R} Z`,
  };
}

function ToothDrawing({ n, t, side, x, rootsUp }) {
  const flip = rootsUp ? `translate(${x} 0)` : `translate(${x} ${GH}) scale(1 -1)`;
  if (t.absent) return <g transform={flip}><rect x="8" y={PAD + R - 4} width="32" height={C + 4} rx="10" className="g-absent" /></g>;
  const d = toothPaths(n);
  const furc = t.furcation[side] || 0;
  return (
    <g transform={`${flip} translate(0 ${PAD})`}>
      {t.implant ? (
        <g className="g-implant">
          <path d={`M17 ${R} L19 6 Q24 0 29 6 L31 ${R} Z`} />
          {[12, 22, 32, 42, 52].map((y) => <line key={y} x1="16" x2="32" y1={y} y2={y + 3} />)}
        </g>
      ) : (
        <>
          {d.back && <path d={d.back} className="g-root g-root-back" />}
          {d.roots.map((r, i) => <path key={i} d={r} className="g-root" />)}
        </>
      )}
      <path d={d.crown} className="g-crown" />
      {furc > 0 && (
        <path d={`M24 ${R - 16} L18 ${R - 4} L30 ${R - 4} Z`} className={`g-furc g-furc-${furc}`} />
      )}
    </g>
  );
}

// Dictado con el reconocimiento de voz del navegador (Chrome, Edge y Safari)
function useDictation(onText) {
  const Rec = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  const [on, setOn] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const rec = useRef(null); const want = useRef(false); const cb = useRef(onText);
  cb.current = onText;
  useEffect(() => () => { want.current = false; rec.current?.abort(); }, []);
  const start = () => {
    if (!Rec) return;
    setError('');
    const r = new Rec();
    r.lang = 'es-AR'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const txt = e.results[i][0].transcript;
        if (e.results[i].isFinal) { setHeard(txt); cb.current(txt); } else setHeard(`${txt}…`);
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { want.current = false; setOn(false); setError('El navegador no tiene permiso para usar el micrófono. Habilitalo en el candado de la barra de direcciones.'); }
    };
    // El navegador corta el dictado cada tanto: si seguimos escuchando, lo retomamos solo
    r.onend = () => { if (want.current) { try { r.start(); } catch { /* ya arrancó */ } } else setOn(false); };
    rec.current = r; want.current = true;
    try { r.start(); setOn(true); } catch { setError('No se pudo iniciar el micrófono.'); }
  };
  const stop = () => { want.current = false; rec.current?.stop(); setOn(false); };
  return { supported: !!Rec, on, heard, error, start, stop };
}

function Graph({ teeth, side, chart, rootsUp }) {
  // Con las raíces hacia arriba, lo apical está arriba (y menor); en el tramo enfrentado se invierte
  const yOf = (mm) => { const y = Math.min(GH - 2, Math.max(2, CEJ - mm * MM)); return rootsUp ? y : GH - y; };
  const series = (key) => {
    const out = []; let cur = [];
    teeth.forEach((n, i) => {
      const t = chart.teeth[n];
      if (t.absent) { if (cur.length) out.push(cur); cur = []; return; }
      drawOrder(n).forEach((site, k) => {
        const x = t[side][site]; const mg = x.mg || 0;
        const has = key === 'mg' ? x.mg != null || x.pd != null : x.pd != null;
        cur.push({ x: i * TW + SITE_X[k], y: yOf(key === 'mg' ? mg : mg + (x.pd || 0)), has });
      });
    });
    if (cur.length) out.push(cur);
    return out;
  };
  const W = teeth.length * TW;
  const draw = (key, cls) => series(key).map((seg, k) => (
    <g key={`${key}${k}`} className={cls}>
      <polyline points={seg.map((p) => `${p.x},${p.y}`).join(' ')} />
      {seg.filter((p) => p.has).map((p, j) => <circle key={j} cx={p.x} cy={p.y} r="2.9" />)}
    </g>
  ));
  return (
    <svg className="perio-graph" width={W} height={GH} viewBox={`0 0 ${W} ${GH}`}>
      {[3, 6, 9, 12].map((m) => <line key={m} x1="0" x2={W} y1={yOf(m)} y2={yOf(m)} className="g-grid" />)}
      {teeth.map((n, i) => <ToothDrawing key={n} n={n} t={chart.teeth[n]} side={side} x={i * TW} rootsUp={rootsUp} />)}
      <line x1="0" x2={W} y1={yOf(0)} y2={yOf(0)} className="g-cej" />
      {draw('mg', 'g-mg')}
      {draw('pd', 'g-pd')}
    </svg>
  );
}

function Band({ band, session, setSession }) {
  const { chart } = session;
  const cur = cursorOf(session);
  const { teeth, side, rootsUp } = band;
  const cell = (n, site, field) => {
    const v = chart.teeth[n][side][site][field];
    const active = cur && cur.tooth === n && cur.side === side && cur.site === site && session.mode === field;
    const cls = ['pv', active && 'pv-on', field === 'pd' && v >= 6 && 'pv-hi', field === 'pd' && v >= 4 && v < 6 && 'pv-mid'].filter(Boolean).join(' ');
    return (
      <button key={site} type="button" className={cls} title={`${n} ${SITE_NAMES[site]} · ${field === 'pd' ? 'profundidad' : 'margen'}`}
        onClick={() => setSession((s) => moveTo(s, n, side, site, field))}>{v ?? ''}</button>
    );
  };
  const flagCell = (n, site, key) => {
    const x = chart.teeth[n][side][site];
    return (
      <button key={site} type="button" className={`pf pf-${key} ${x[key] ? 'pf-on' : ''}`} title={`${n} ${SITE_NAMES[site]}`}
        onClick={() => setSession((s) => editTooth(s, n, (t) => { t[side][site][key] = !t[side][site][key]; }))} />
    );
  };
  const row = (key, label, render, cls = '') => (
    <div key={key} className={`perio-row ${cls}`}>
      <span className="perio-label">{label}</span>
      {teeth.map((n) => <div key={n} className={`perio-tooth ${chart.teeth[n].absent ? 'is-absent' : ''}`}>{chart.teeth[n].absent ? null : render(n)}</div>)}
    </div>
  );
  const badge = (value, options, onPick, title) => (
    <select className={`psel ${value ? 'psel-on' : ''}`} value={value ?? ''} title={title} onChange={(e) => onPick(e.target.value)}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const rows = [
    rootsUp && row('mob', 'Movilidad', (n) => badge(chart.teeth[n].mobility, [['', '–'], ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3']],
      (v) => setSession((s) => editTooth(s, n, (t) => { t.mobility = v === '' ? null : Number(v); })), `Movilidad ${n}`)),
    row('fur', 'Furcación', (n) => (hasFurcation(n) ? badge(chart.teeth[n].furcation[side] || 0, [[0, '–'], [1, 'I'], [2, 'II'], [3, 'III']],
      (v) => setSession((s) => editTooth(s, n, (t) => { t.furcation[side] = Number(v); })), `Furcación ${n}`) : null)),
    row('bop', 'Sangrado', (n) => drawOrder(n).map((site) => flagCell(n, site, 'bop'))),
    row('plq', 'Placa', (n) => drawOrder(n).map((site) => flagCell(n, site, 'plq'))),
    row('sup', 'Supuración', (n) => drawOrder(n).map((site) => flagCell(n, site, 'sup'))),
    row('mg', 'Margen', (n) => drawOrder(n).map((site) => cell(n, site, 'mg')), 'perio-row-box perio-row-mg'),
    row('pd', 'Prof. sondaje', (n) => drawOrder(n).map((site) => cell(n, site, 'pd')), 'perio-row-box perio-row-pd'),
  ].filter(Boolean);
  const numbers = (
    <div key="num" className="perio-row perio-head">
      <span className="perio-label" />
      {teeth.map((n) => (
        <div key={n} className={`perio-tooth ${chart.teeth[n].absent ? 'is-absent' : ''}`}>
          <button type="button" className={`ptn ${cur?.tooth === n ? 'ptn-on' : ''}`} title="Tocá para marcarla ausente o presente"
            onClick={() => setSession((s) => editTooth(s, n, (x) => { x.absent = !x.absent; }))}>{n}</button>
        </div>
      ))}
    </div>
  );
  const graph = (
    <div key="graph" className="perio-row perio-graph-row">
      <span className="perio-label">{SIDES_LABEL[side](teeth)}</span>
      <Graph teeth={teeth} side={side} chart={chart} rootsUp={rootsUp} />
    </div>
  );
  // Tramo de arriba: datos, dibujo y números; tramo de abajo: números, dibujo y datos (en espejo)
  return (
    <section className={`perio-band ${rootsUp ? 'perio-band-top' : 'perio-band-bottom'}`}>
      {rootsUp ? <>{rows}{graph}{numbers}</> : <>{graph}{[...rows].reverse()}</>}
    </section>
  );
}

const SIDES_LABEL = {
  V: () => 'Vestibular',
  L: (teeth) => (teeth[0] < 30 ? 'Palatino' : 'Lingual'),
};

const HELP = [
  ['tres dos tres', 'carga tres sitios seguidos'],
  ['atrás', 'borra el último valor para volver a dictarlo'],
  ['sangrado · supuración · placa', 'en el último sitio (agregá “todo” para los tres)'],
  ['movilidad 2 · furcación 1', 'en la pieza que estás cargando'],
  ['ausente · implante', 'marca la pieza actual'],
  ['siguiente · pieza 36', 'saltea o va a una pieza'],
  ['margen · profundidad', 'cambia qué se carga (margen: menos 2 si cubre la unión)'],
];

export default function Periodontogram({ chart, onChange, header, onPrint }) {
  const [session, setSessionRaw] = useState(() => newSession(chart));
  const latest = useRef(session);
  const [log, setLog] = useState([]);
  const [typed, setTyped] = useState('');
  const [help, setHelp] = useState(false);
  const boxRef = useRef(null);
  const changed = useRef(onChange); changed.current = onChange;
  const setSession = (fn) => { const next = typeof fn === 'function' ? fn(latest.current) : fn; latest.current = next; setSessionRaw(next); };
  useEffect(() => { if (session.chart !== chart) changed.current?.(session.chart); }, [session.chart]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (text) => {
    const r = applyText(latest.current, text);
    setSession(r.session);
    if (r.msgs.length) setLog((l) => [...r.msgs.reverse(), ...l].slice(0, 6));
  };
  const mic = useDictation(run);
  const sum = useMemo(() => summary(session.chart), [session.chart]);

  const onKey = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    const map = { Backspace: 'atrás', b: 'sangrado', s: 'supuración', p: 'placa', ArrowRight: 'siguiente' };
    if (/^\d$/.test(e.key)) { e.preventDefault(); run(e.key); } else if (map[e.key]) { e.preventDefault(); run(map[e.key]); }
  };

  return (
    <div className="perio" ref={boxRef} tabIndex={-1} onKeyDown={onKey}>
      <section className="card perio-controls">
        {header}
        <div className="perio-bar">
          <div className="seg">
            <button type="button" className={session.mode === 'pd' ? 'active' : ''} onClick={() => run('profundidad')}>Profundidad</button>
            <button type="button" className={session.mode === 'mg' ? 'active' : ''} onClick={() => run('margen')}>Margen</button>
          </div>
          {mic.supported ? (
            <button type="button" className={`btn ${mic.on ? 'btn-rec' : 'btn-primary'}`} onClick={mic.on ? mic.stop : mic.start}>
              <Icon name="mic" size={15} /> {mic.on ? 'Escuchando… tocá para pausar' : 'Dictar'}
            </button>
          ) : <span className="chip chip-amber">Para dictar abrilo en Chrome, Edge o Safari</span>}
          <div className="perio-now"><small>Ahora</small><strong>{describeCursor(session)}</strong></div>
          <div className="spacer" />
          <button type="button" className="btn btn-sm" onClick={() => setHelp((h) => !h)}>Comandos</button>
          <button type="button" className="btn btn-sm" onClick={onPrint || (() => window.print())}><Icon name="printer" size={13} /> Imprimir o PDF</button>
        </div>
        {mic.error && <p className="form-error">{mic.error}</p>}
        <form className="perio-type" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) { run(typed); setTyped(''); } boxRef.current?.focus(); }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder='También podés escribir: "3 2 3 sangrado" o usar el teclado (números, Borrar, b, s, p)' aria-label="Escribir comando" />
          <button className="btn btn-sm" type="submit">Cargar</button>
        </form>
        <div className="perio-log">
          {mic.heard && <span className="perio-heard">Escuché: “{mic.heard}”</span>}
          {log.map((m, i) => <span key={i} className={i === 0 ? 'perio-last' : ''}>{m}</span>)}
        </div>
        {help && (
          <div className="perio-help">
            {HELP.map(([cmd, what]) => <div key={cmd}><b>{cmd}</b><span>{what}</span></div>)}
            <p className="muted">Con mucho ruido de fondo el dictado entiende peor: decí “atrás” y repetí. Cada número se toma como un sitio.</p>
          </div>
        )}
      </section>

      <section className="perio-stats">
        <div><small>Sangrado al sondaje</small><strong>{sum.bopPct}%</strong></div>
        <div><small>Placa</small><strong>{sum.plqPct}%</strong></div>
        <div><small>Sitios ≥ 4 mm</small><strong>{sum.pd4}</strong></div>
        <div><small>Sitios ≥ 6 mm</small><strong>{sum.pd6}</strong></div>
        <div><small>Prof. media</small><strong>{sum.pdMean} mm</strong></div>
        <div><small>NIC medio</small><strong>{sum.calMean} mm</strong></div>
        <div><small>Piezas presentes</small><strong>{sum.present}</strong></div>
      </section>

      <div className="card perio-chart">
        {[['Arcada superior', BANDS.slice(0, 2)], ['Arcada inferior', BANDS.slice(2)]].map(([title, pair]) => (
          <div key={title} className="perio-arch">
            <h4>{title}</h4>
            {pair.map((b) => <Band key={b.title} band={b} session={session} setSession={setSession} />)}
          </div>
        ))}
        <p className="perio-legend">
          <span><i className="lg lg-pd" /> Fondo de bolsa</span><span><i className="lg lg-mg" /> Margen gingival</span><span><i className="lg lg-cej" /> Unión amelocementaria</span>
          <span><i className="lg lg-bop" /> Sangrado</span><span><i className="lg lg-sup" /> Supuración</span><span><i className="lg lg-plq" /> Placa</span>
          <span className="muted">Margen: positivo si hay recesión, negativo si la encía cubre la unión. NIC = profundidad + margen.</span>
        </p>
      </div>
    </div>
  );
}

export { PATH };
