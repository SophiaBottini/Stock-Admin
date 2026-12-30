import { useEffect, useState } from 'react';
import PerioExams from '../components/PerioExams.jsx';
import Icon from '../components/Icon.jsx';
import { newChart } from '../lib/perio.js';
import { todayISO, uid } from '../store.jsx';

// Alivia Perio: el periodontograma por voz como herramienta suelta, para estudiantes y odontólogos
// que todavía no usan el sistema completo. Los datos quedan guardados en este navegador.
const KEY = 'alivia-perio-v1';

function demoPatient() {
  const chart = newChart(todayISO());
  const vals = { 16: [[5, 4, 6], [4, 3, 5]], 17: [[4, 3, 4], [3, 3, 4]], 26: [[6, 5, 7], [5, 4, 6]], 36: [[5, 4, 5], [4, 3, 4]], 46: [[4, 4, 5], [3, 3, 4]] };
  for (const n of Object.keys(chart.teeth)) {
    const t = chart.teeth[n];
    const [v, l] = vals[n] || [[2, 1, 2], [2, 2, 3]];
    ['V', 'L'].forEach((side, k) => (side === 'V' ? v : l).forEach((pd, i) => { t[side][i].pd = pd; t[side][i].mg = pd >= 5 ? 1 : 0; t[side][i].bop = pd >= 4; }));
  }
  chart.teeth[18].absent = true; chart.teeth[48].absent = true;
  chart.teeth[26].furcation.V = 2; chart.teeth[16].furcation.V = 1; chart.teeth[26].mobility = 1;
  return { id: uid(), name: 'Paciente de ejemplo', note: 'Datos ficticios para probar', exams: [{ id: uid(), date: chart.date, chart }] };
}

function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(d) && d.length) return d; } catch { /* sin datos guardados */ }
  return [demoPatient()];
}

export default function PerioApp() {
  const [patients, setPatients] = useState(load);
  const [sel, setSel] = useState(() => patients[0]?.id);
  const [name, setName] = useState('');
  useEffect(() => { const t = document.title; document.title = 'Alivia Perio · Periodontograma por voz'; return () => { document.title = t; }; }, []);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(patients)); } catch { /* sin espacio */ } }, [patients]);
  const current = patients.find((p) => p.id === sel) || patients[0];
  const add = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const p = { id: uid(), name: name.trim(), exams: [] };
    setPatients((list) => [p, ...list]); setSel(p.id); setName('');
  };
  const remove = (p) => {
    if (!window.confirm(`¿Borrar a ${p.name} y sus periodontogramas?`)) return;
    setPatients((list) => list.filter((x) => x.id !== p.id));
  };

  return (
    <div className="perio-app">
      <header className="perio-app-head no-print">
        <div className="brand"><span className="brand-mark"><Icon name="tooth" size={18} /></span><strong>Alivia <span>Perio</span></strong></div>
        <p className="muted">Periodontograma por voz · tus datos quedan guardados en este navegador</p>
      </header>
      <div className="perio-app-body">
        <aside className="card perio-patients no-print">
          <form onSubmit={add} className="perio-add">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del paciente" aria-label="Nombre del paciente" />
            <button className="btn btn-primary btn-sm" type="submit"><Icon name="plus" size={13} /> Agregar</button>
          </form>
          <ul>
            {patients.map((p) => (
              <li key={p.id} className={p.id === current?.id ? 'on' : ''}>
                <button type="button" onClick={() => setSel(p.id)}><strong>{p.name}</strong><small>{p.exams.length ? `${p.exams.length} periodontograma${p.exams.length > 1 ? 's' : ''}` : 'Sin periodontograma'}</small></button>
                <button type="button" className="btn btn-ghost btn-sm" title="Borrar paciente" onClick={() => remove(p)}>×</button>
              </li>
            ))}
          </ul>
          <p className="muted small">¿Querés guardar todo en la nube, con agenda, odontograma y ficha completa? Eso es Alivia para consultorios.</p>
        </aside>
        <main>
          {current ? (
            <PerioExams key={current.id} exams={current.exams} title={current.name} today={todayISO()}
              onChange={(exams) => setPatients((list) => list.map((p) => (p.id === current.id ? { ...p, exams } : p)))} />
          ) : <div className="card perio-empty"><p>Agregá un paciente para empezar.</p></div>}
        </main>
      </div>
    </div>
  );
}
