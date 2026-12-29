import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar } from '../components/Layout.jsx';
import PatientModal from '../components/PatientModal.jsx';
import ImportModal from '../components/ImportModal.jsx';
import { ageOf, initials, useStore } from '../store.jsx';

export default function Patients() {
  const { state, base, mode } = useStore();
  const showDx = mode === 'demo';
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const t = q.toLowerCase();
  const rows = state.patients
    .filter((p) => !t || [p.name, p.mrn, p.phone, p.insurance, p.dni].some((f) => (f || '').toLowerCase().includes(t)))
    .sort((x, y) => x.name.localeCompare(y.name));

  return (
    <>
      <div className="page-head">
        <div><h1>Pacientes</h1><p className="muted">{state.patients.length} pacientes registrados</p></div>
        <div className="row">
          <div className="search search-inline"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar por nombre, DNI, HC, obra social…" /></div>
          <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" size={15} /> Importar desde Excel</button>
          <button className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" size={15} /> Nuevo paciente</button>
        </div>
      </div>
      <section className="card table-card">
        <table className="table hover">
          <thead><tr><th>Paciente</th><th>HC</th><th>Edad</th><th>Cobertura</th><th>Teléfono</th>{showDx && <th>Diagnósticos</th>}</tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={6} className="muted empty-row">{state.patients.length ? 'Ningún paciente coincide con la búsqueda.' : 'Todavía no hay pacientes. Registralos con «Nuevo paciente».'}</td></tr>}
            {rows.map((p) => (
              <tr key={p.id} onClick={() => nav(`${base}/pacientes/${p.id}`)}>
                <td><span className="row"><Avatar text={initials(p.name)} size="sm" /> <strong>{p.name}</strong></span></td>
                <td className="mono">{p.mrn || '…'}</td>
                <td>{ageOf(p.birth).long}</td>
                <td>{p.insurance}</td>
                <td className="nowrap">{p.phone || '—'}</td>
                {showDx && <td>{p.conditions.map((c) => c.name).join(', ') || <span className="muted">—</span>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {importing && <ImportModal initial="patients" onClose={() => setImporting(false)} />}
      {adding && <PatientModal onClose={() => setAdding(false)} onSaved={(id) => nav(`${base}/pacientes/${id}`)} />}
    </>
  );
}
