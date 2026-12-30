import { useEffect, useRef, useState } from 'react';
import Periodontogram from './Periodontogram.jsx';
import Icon from './Icon.jsx';
import { newChart, summary } from '../lib/perio.js';
import { uid } from '../store.jsx';

const fmt = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('es-AR', { day: '2-digit', month: 'short', year: 'numeric' });

// Lista de periodontogramas de un paciente: elegir fecha, crear uno nuevo y ver la evolución
// canHistory=false: un solo examen por paciente (onLimit avisa); onPrint reemplaza la impresión; printHeader va arriba al imprimir
export default function PerioExams({ exams = [], onChange, title, today, canHistory = true, onLimit, onPrint, printHeader }) {
  const [sel, setSel] = useState(exams[0]?.id || null);
  const timer = useRef(null); const pending = useRef(null);
  const list = exams;
  const current = list.find((e) => e.id === sel) || list[0];
  // Guarda con una pequeña demora para no mandar un cambio por cada número dictado
  const save = (next) => { pending.current = next; clearTimeout(timer.current); timer.current = setTimeout(() => { onChange(pending.current); pending.current = null; }, 700); };
  const changeRef = useRef(onChange); changeRef.current = onChange;
  const flush = () => { clearTimeout(timer.current); if (pending.current) { const p = pending.current; pending.current = null; changeRef.current(p); } };
  useEffect(() => {
    // Si se cierra o se oculta la pestaña, se guarda lo último dictado sin esperar
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', onHide);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', onHide); flush(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const create = () => {
    if (!canHistory && list.length >= 1) { onLimit?.('historial'); return; }
    const ex = { id: uid(), date: today || new Date().toISOString().slice(0, 10), chart: newChart(today) };
    // Las piezas ausentes y los implantes del último examen se copian al nuevo
    if (list[0]) for (const [n, t] of Object.entries(list[0].chart.teeth)) { ex.chart.teeth[n].absent = t.absent; ex.chart.teeth[n].implant = t.implant; }
    onChange([ex, ...list]); setSel(ex.id);
  };
  const remove = () => {
    if (!current || !window.confirm(`¿Borrar el periodontograma del ${fmt(current.date)}?`)) return;
    const next = list.filter((e) => e.id !== current.id); onChange(next); setSel(next[0]?.id || null);
  };
  const header = (
    <div className="perio-top">
      <div><h3>{title || 'Periodontograma'}</h3>{current && <span className="muted">Examen del {fmt(current.date)}</span>}</div>
      <div className="spacer" />
      {list.length > 1 && (
        <select className="select" value={current?.id} onChange={(e) => setSel(e.target.value)} aria-label="Fecha del examen">
          {list.map((e) => <option key={e.id} value={e.id}>{fmt(e.date)}</option>)}
        </select>
      )}
      <button type="button" className="btn btn-sm" onClick={create}><Icon name="plus" size={13} /> Nuevo periodontograma</button>
      {current && <button type="button" className="btn btn-sm btn-ghost" onClick={remove}>Borrar</button>}
    </div>
  );
  if (!current) {
    return (
      <section className="card perio-empty">
        <Icon name="mic" size={22} />
        <div><h3>{title || 'Periodontograma'}</h3><p className="muted">Cargá el sondaje dictando en voz alta: profundidades, sangrado, supuración, movilidad y furcación. El gráfico se arma mientras hablás.</p></div>
        <button type="button" className="btn btn-primary" onClick={create}><Icon name="plus" size={14} /> Empezar periodontograma</button>
      </section>
    );
  }
  return (
    <>
      {printHeader && <div className="perio-print-head">{printHeader}</div>}
      <Periodontogram key={current.id} chart={current.chart} header={header} onPrint={onPrint}
        onChange={(chart) => save(list.map((e) => (e.id === current.id ? { ...e, chart } : e)))} />
      {list.length > 1 && (
        <section className="card card-pad perio-evo">
          <div className="card-head"><h3>Evolución</h3></div>
          <table className="table">
            <thead><tr><th>Fecha</th><th>Sangrado</th><th>Placa</th><th>Sitios ≥ 4 mm</th><th>Sitios ≥ 6 mm</th><th>Prof. media</th><th>NIC medio</th></tr></thead>
            <tbody>{list.map((e) => { const s = summary(e.chart); return (
              <tr key={e.id} className={e.id === current.id ? 'row-on' : ''}><td>{fmt(e.date)}</td><td>{s.bopPct}%</td><td>{s.plqPct}%</td><td>{s.pd4}</td><td>{s.pd6}</td><td>{s.pdMean} mm</td><td>{s.calMean} mm</td></tr>
            ); })}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
