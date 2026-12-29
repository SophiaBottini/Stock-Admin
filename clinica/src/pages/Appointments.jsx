import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Schedule from '../components/Schedule.jsx';
import AppointmentModal from '../components/AppointmentModal.jsx';
import ImportModal from '../components/ImportModal.jsx';
import { useArrival } from '../components/ArrivalModal.jsx';
import { needsToken } from '../data/coverage.js';
import { addDays, apptsForDay, fmtDate, todayISO, toMin, useStore } from '../store.jsx';
import { STATUS, StatusChip } from './PatientRecord.jsx';

// Lunes de la semana del día dado
const mondayOf = (iso) => { const wd = (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7; return addDays(iso, -wd); };

export default function Appointments() {
  const [importing, setImporting] = useState(false);
  const { state, dispatch, base, doctorById, mode, loadDay } = useStore();
  const today = todayISO();
  const DOCTORS = state.doctors;
  const [doc, setDoc] = useState('all');
  const [day, setDay] = useState(today);
  const [view, setView] = useState('day');
  const [status, setStatus] = useState('all');
  const [editing, setEditing] = useState(null);
  const [arrive, tokenModal] = useArrival();
  const week = view === 'week' && doc !== 'all';
  const doctors = doc === 'all' ? DOCTORS : DOCTORS.filter((d) => d.id === doc);
  const weekDays = Array.from({ length: 6 }, (_, i) => addDays(mondayOf(day), i));
  const listDays = week ? weekDays : [day];
  const rows = listDays.flatMap((d) => apptsForDay(state, d).map((a) => ({ ...a, day: a.day || d })))
    .filter((a) => a.mode !== 'break' && (doc === 'all' || a.doctorId === doc) && (status === 'all' || a.status === status))
    .sort((x, y) => x.day.localeCompare(y.day) || toMin(x.start) - toMin(y.start));
  const patient = (id) => state.patients.find((p) => p.id === id);
  const step = week ? 7 : 1;
  // En la versión con servidor, trae los turnos del día elegido
  useEffect(() => { if (day !== today) loadDay?.(day)?.catch?.(() => {}); }, [day, today, loadDay]);

  return (
    <>
      <div className="page-head">
        <div><h1>Turnos</h1><p className="muted">Agenda por profesional. Tocá un turno para editarlo, reprogramarlo o cancelarlo.</p></div>
        <button className="btn" onClick={() => setImporting(true)}><Icon name="upload" size={15} /> Importar agenda</button>
      </div>
      {importing && <ImportModal initial="appointments" onClose={() => setImporting(false)} />}

      <div className="agenda-bar">
        <div className="tabs" role="tablist" aria-label="Profesional">
          <button role="tab" aria-selected={doc === 'all'} className={doc === 'all' ? 'active' : ''} onClick={() => { setDoc('all'); setView('day'); }}>Todos</button>
          {DOCTORS.map((d) => (
            <button key={d.id} role="tab" aria-selected={doc === d.id} className={doc === d.id ? 'active' : ''} onClick={() => setDoc(d.id)}>
              <i className={`dot tone-${d.color}`} />{d.name}
            </button>
          ))}
        </div>
        <div className="row day-nav">
          <button className="icon-btn" aria-label={week ? 'Semana anterior' : 'Día anterior'} onClick={() => setDay(addDays(day, -step))}><Icon name="left" size={16} /></button>
          <input type="date" className="select" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Día" />
          <button className="icon-btn" aria-label={week ? 'Semana siguiente' : 'Día siguiente'} onClick={() => setDay(addDays(day, step))}><Icon name="right" size={16} /></button>
          {day !== today && <button className="btn btn-sm" onClick={() => setDay(today)}>Hoy</button>}
          <div className="seg">
            <button className={!week ? 'active' : ''} onClick={() => setView('day')}>Día</button>
            <button className={week ? 'active' : ''} onClick={() => setView('week')} disabled={doc === 'all'} title={doc === 'all' ? 'Elegí un profesional para ver su semana' : ''}>Semana</button>
          </div>
        </div>
      </div>

      <Schedule from={mode === 'demo' ? '08:00' : undefined} to={mode === 'demo' ? '14:00' : undefined}
        doctors={doctors} day={day} days={week ? weekDays : undefined} />

      <section className="card table-card">
        <div className="card-head card-pad-x">
          <h3>{week ? `Semana del ${fmtDate(weekDays[0], { day: 'numeric', month: 'short' })}` : day === today ? 'Turnos de hoy' : `Turnos del ${fmtDate(day, { weekday: 'long', day: 'numeric', month: 'short' })}`}</h3>
          <div className="spacer" />
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
            <option value="all">Todos los estados</option>
            {Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div className="table-scroll">
          <table className="table">
            <thead><tr>{week && <th>Día</th>}<th>Hora</th><th>Paciente</th><th>Profesional</th><th>Motivo</th><th>Cobertura</th><th>Estado</th><th /></tr></thead>
            <tbody>
              {!rows.length && <tr><td colSpan={8} className="muted empty-row">No hay turnos para mostrar. Cargá uno con «Nuevo turno».</td></tr>}
              {rows.map((a) => {
                const p = patient(a.patientId);
                if (!p) return null;
                return (
                  <tr key={a.id} className={a.status === 'cancelled' ? 'row-done' : ''}>
                    {week && <td className="nowrap">{fmtDate(a.day, { weekday: 'short', day: 'numeric' })}</td>}
                    <td className="nowrap">{a.start}–{a.end}</td>
                    <td><Link className="link" to={`${base}/pacientes/${p.id}`}>{p.name}</Link></td>
                    <td className="nowrap">{doctorById(a.doctorId)?.name || '—'}</td>
                    <td>{a.mode === 'tele' ? `Teleconsulta · ${a.reason}` : a.reason}{a.source === 'bot' && <span className="chip chip-green small-chip" title="Lo reservó el paciente por WhatsApp">Bot</span>}</td>
                    <td>{p.insurance}{a.auth?.status === 'cargado' && <span className="chip chip-green chip-xs" title={`Token ${a.auth.token} · ${a.auth.at}`}>token ✓</span>}{a.auth?.status === 'pendiente' && <span className="chip chip-amber chip-xs">falta token</span>}{!a.auth && needsToken(p) && a.status === 'booked' && <span className="muted small"> · pide token</span>}</td>
                    <td><StatusChip status={a.status} /></td>
                    <td className="right nowrap">
                      {a.day === today && a.status === 'booked' && a.mode === 'presencial' && <button className="btn btn-sm" onClick={() => arrive(a)}>Llegó</button>}
                      {a.day === today && a.status === 'booked' && <button className="btn btn-sm btn-ghost" onClick={() => dispatch({ type: 'SET_STATUS', id: a.id, status: 'no_show' })}>Ausente</button>}
                      {a.status !== 'done' && <button className="btn btn-sm btn-ghost" onClick={() => setEditing(a)}><Icon name="edit" size={13} /> Editar</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {editing && <AppointmentModal appt={editing} onClose={() => setEditing(null)} />}
      {tokenModal}
    </>
  );
}
