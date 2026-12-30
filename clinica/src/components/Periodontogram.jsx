import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import {
  LOWER, PATH, SITE_NAMES, UPPER, applyText, cursorOf, describeCursor, drawOrder, editTooth, hasFurcation, moveTo, newSession, summary,
} from '../lib/perio.js';

const BANDS = [
  { teeth: UPPER, side: 'V', title: 'Superior · vestibular' },
  { teeth: UPPER, side: 'L', title: 'Superior · palatino' },
  { teeth: LOWER, side: 'L', title: 'Inferior · lingual' },
  { teeth: LOWER, side: 'V', title: 'Inferior · vestibular' },
];
const TW = 48; // ancho de cada pieza en el gráfico
const SITE_X = [8, 24, 40];
const MM = 4; // píxeles por milímetro
const CEJ = 18;
const GH = CEJ + 14 * MM;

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

function Graph({ teeth, side, chart }) {
  // Una línea por tramo de piezas presentes: se corta en cada ausencia
  const segments = (key) => {
    const out = []; let cur = [];
    teeth.forEach((n, i) => {
      const t = chart.teeth[n];
      if (t.absent) { if (cur.length) out.push(cur); cur = []; return; }
      drawOrder(n).forEach((site, k) => {
        const x = t[side][site]; const mg = x.mg || 0;
        const y = key === 'mg' ? CEJ + mg * MM : CEJ + (mg + (x.pd || 0)) * MM;
        cur.push(`${i * TW + SITE_X[k]},${Math.min(GH - 1, Math.max(1, y))}`);
      });
    });
    if (cur.length) out.push(cur);
    return out.map((pts) => pts.join(' '));
  };
  const mg = segments('mg');
  const pd = segments('pd');
  return (
    <svg className="perio-graph" width={teeth.length * TW} height={GH} viewBox={`0 0 ${teeth.length * TW} ${GH}`}>
      {[0, 3, 6, 9, 12].map((m) => <line key={m} x1="0" x2={teeth.length * TW} y1={CEJ + m * MM} y2={CEJ + m * MM} className={m === 0 ? 'g-cej' : 'g-grid'} />)}
      {teeth.map((n, i) => {
        const t = chart.teeth[n];
        return (
          <g key={n}>
            <line x1={i * TW} x2={i * TW} y1="0" y2={GH} className="g-sep" />
            {t.absent && <rect x={i * TW + 2} y="2" width={TW - 4} height={GH - 4} className="g-absent" />}
            {t.implant && <text x={i * TW + TW / 2} y="12" className="g-impl">implante</text>}
          </g>
        );
      })}
      {pd.map((d, k) => <polyline key={`p${k}`} points={d} className="g-pd" />)}
      {mg.map((d, k) => <polyline key={`m${k}`} points={d} className="g-mg" />)}
    </svg>
  );
}

function Band({ band, session, setSession }) {
  const { chart } = session;
  const cur = cursorOf(session);
  const { teeth, side } = band;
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
      <button key={site} type="button" className={`pf pf-${key} ${x[key] ? 'pf-on' : ''} ${key === 'bop' && x.sup ? 'pf-sup' : ''}`} title={`${n} ${SITE_NAMES[site]}`}
        onClick={() => setSession((s) => editTooth(s, n, (t) => { t[side][site][key] = !t[side][site][key]; }))} />
    );
  };
  const row = (label, render, cls = '') => (
    <div className={`perio-row ${cls}`}>
      <span className="perio-label">{label}</span>
      {teeth.map((n) => <div key={n} className={`perio-tooth ${chart.teeth[n].absent ? 'is-absent' : ''}`}>{chart.teeth[n].absent ? null : render(n)}</div>)}
    </div>
  );
  return (
    <section className="perio-band">
      <h4>{band.title}</h4>
      <div className="perio-row perio-head">
        <span className="perio-label">Pieza</span>
        {teeth.map((n) => {
          const t = chart.teeth[n];
          return (
            <div key={n} className={`perio-tooth ${t.absent ? 'is-absent' : ''}`}>
              <button type="button" className={`ptn ${cur?.tooth === n && cur.side === side ? 'ptn-on' : ''}`} title="Tocá para marcarla ausente o presente"
                onClick={() => setSession((s) => editTooth(s, n, (x) => { x.absent = !x.absent; }))}>{n}</button>
            </div>
          );
        })}
      </div>
      {side === 'V' && row('Movilidad', (n) => (
        <select className="psel" value={chart.teeth[n].mobility ?? ''} onChange={(e) => { const v = e.target.value; setSession((s) => editTooth(s, n, (t) => { t.mobility = v === '' ? null : Number(v); })); }}>
          <option value="">–</option><option>0</option><option>1</option><option>2</option><option>3</option>
        </select>
      ))}
      {row('Furcación', (n) => (hasFurcation(n) ? (
        <select className="psel" value={chart.teeth[n].furcation[side] || 0} onChange={(e) => { const v = Number(e.target.value); setSession((s) => editTooth(s, n, (t) => { t.furcation[side] = v; })); }}>
          <option value={0}>–</option><option value={1}>I</option><option value={2}>II</option><option value={3}>III</option>
        </select>
      ) : null))}
      {row('Sangrado', (n) => drawOrder(n).map((site) => flagCell(n, site, 'bop')))}
      {row('Placa', (n) => drawOrder(n).map((site) => flagCell(n, site, 'plq')))}
      {row('Margen', (n) => drawOrder(n).map((site) => cell(n, site, 'mg')))}
      {row('Prof. sondaje', (n) => drawOrder(n).map((site) => cell(n, site, 'pd')), 'perio-row-pd')}
      <div className="perio-row perio-graph-row">
        <span className="perio-label">Gráfico</span>
        <Graph teeth={teeth} side={side} chart={chart} />
      </div>
    </section>
  );
}

const HELP = [
  ['tres dos tres', 'carga tres sitios seguidos'],
  ['atrás', 'borra el último valor para volver a dictarlo'],
  ['sangrado · supuración · placa', 'en el último sitio (agregá “todo” para los tres)'],
  ['movilidad 2 · furcación 1', 'en la pieza que estás cargando'],
  ['ausente · implante', 'marca la pieza actual'],
  ['siguiente · pieza 36', 'saltea o va a una pieza'],
  ['margen · profundidad', 'cambia qué se carga (margen: menos 2 si cubre la unión)'],
];

export default function Periodontogram({ chart, onChange, header }) {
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
          <button type="button" className="btn btn-sm" onClick={() => window.print()}><Icon name="printer" size={13} /> Imprimir o PDF</button>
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
        {BANDS.map((b) => <Band key={b.title} band={b} session={session} setSession={setSession} />)}
        <p className="perio-legend">
          <span><i className="lg lg-pd" /> Fondo de bolsa</span><span><i className="lg lg-mg" /> Margen gingival</span>
          <span><i className="lg lg-bop" /> Sangrado</span><span><i className="lg lg-sup" /> Supuración</span><span><i className="lg lg-plq" /> Placa</span>
          <span className="muted">Margen: positivo si hay recesión, negativo si la encía cubre la unión. NIC = profundidad + margen.</span>
        </p>
      </div>
    </div>
  );
}

export { PATH };
