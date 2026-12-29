import { useState } from 'react';
import { Link } from 'react-router-dom';
import Modal from './Modal.jsx';
import PatientModal from './PatientModal.jsx';
import { addDays, findClash, nowTime, todayISO, toMin, toTime, uid, useStore } from '../store.jsx';

// Nuevo turno, o edición de uno existente (`appt`): cambiar día, hora, profesional o motivo, o cancelarlo
export default function AppointmentModal({ onClose, preset = {}, appt }) {
  const { state, dispatch, myDoctor, mode, base } = useStore();
  const today = todayISO();
  const editing = !!appt;
  const nextSlot = mode === 'demo' ? '13:30' : toTime(Math.min(23 * 60, Math.ceil((toMin(nowTime()) + 1) / 15) * 15));
  const [f, setF] = useState(() => (editing ? {
    day: appt.day || today, patientId: appt.patientId, doctorId: appt.doctorId, start: appt.start,
    duration: toMin(appt.end) - toMin(appt.start), reason: appt.reason, mode: appt.mode,
  } : {
    day: preset.day || today, patientId: preset.patientId || '', doctorId: preset.doctorId || myDoctor?.id || state.doctors[0]?.id || '',
    start: preset.start || nextSlot, duration: 30, reason: '', mode: 'presencial',
  }));
  const [error, setError] = useState('');
  const [newPatient, setNewPatient] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const patient = state.patients.find((p) => p.id === f.patientId);
  const durations = [...new Set([15, 20, 30, 40, 45, 60, 90, 120, Number(f.duration)])].sort((a, b) => a - b);

  const submit = (e) => {
    e.preventDefault();
    if (!f.doctorId) return setError('Primero cargá al menos un profesional en Equipo.');
    if (!f.patientId) return setError('Elegí un paciente.');
    if (!/^\d{2}:\d{2}$/.test(f.start)) return setError('Hora inválida.');
    const s = toMin(f.start); const en = s + Number(f.duration);
    if (en > 24 * 60) return setError('El turno tiene que terminar antes de la medianoche.');
    if (f.day < today) return setError('No se pueden dar turnos en días que ya pasaron.');
    const clash = findClash(state, { day: f.day, doctorId: f.doctorId, start: f.start, end: toTime(en), id: appt?.id });
    if (clash) return setError(`Se superpone con un turno de ${clash.start} a ${clash.end}.`);
    const data = { day: f.day, doctorId: f.doctorId, patientId: f.patientId, start: f.start, end: toTime(en), reason: f.reason.trim() || 'Consulta', mode: f.mode };
    if (editing) {
      const moved = data.day !== (appt.day || today) || data.start !== appt.start || data.doctorId !== appt.doctorId;
      // Si se reprograma, vuelve a quedar reservado y hay que avisarle de nuevo al paciente
      dispatch({ type: 'UPDATE_APPOINTMENT', id: appt.id, data: moved && appt.status !== 'done' ? { ...data, status: 'booked', reminder: null, confirmation: null, checkIn: null } : data });
    } else {
      dispatch({ type: 'ADD_APPOINTMENT', appt: { id: uid(), ...data, status: 'booked', checkIn: null, ticket: null } });
    }
    onClose();
  };

  const cancelAppt = () => { dispatch({ type: 'SET_STATUS', id: appt.id, status: 'cancelled' }); onClose(); };

  if (newPatient) {
    return <PatientModal onClose={() => setNewPatient(false)} onSaved={(id) => setF((x) => ({ ...x, patientId: id }))} />;
  }

  const footer = editing ? (
    <>
      {appt.status !== 'cancelled' && appt.status !== 'done' && (confirmCancel
        ? <span className="row confirm-cancel"><span className="small">¿Cancelar el turno?</span><button className="btn btn-danger btn-sm" onClick={cancelAppt}>Sí, cancelar</button><button className="btn btn-sm" onClick={() => setConfirmCancel(false)}>No</button></span>
        : <button className="btn btn-ghost-danger" onClick={() => setConfirmCancel(true)}>Cancelar turno</button>)}
      <div className="spacer" />
      <button className="btn" onClick={onClose}>Cerrar</button>
      <button className="btn btn-primary" form="appt-form">Guardar cambios</button>
    </>
  ) : <><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" form="appt-form">Guardar turno</button></>;

  return (
    <Modal title={editing ? 'Editar turno' : 'Nuevo turno'} onClose={onClose} footer={footer} width={520}>
      <form id="appt-form" className="form" onSubmit={submit}>
        {editing && appt.status === 'cancelled' && <p className="note-warn">Este turno está cancelado. Si lo guardás con otro día u horario, vuelve a quedar reservado.</p>}
        <label>Paciente
          <span className="row">
            <select value={f.patientId} onChange={set('patientId')} autoFocus={!editing} disabled={editing} style={{ flex: 1 }}>
              <option value="">Seleccionar…</option>
              {[...state.patients].sort((x, y) => x.name.localeCompare(y.name)).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.insurance}</option>)}
            </select>
            {!editing && <button type="button" className="btn" onClick={() => setNewPatient(true)}>+ Paciente nuevo</button>}
          </span>
        </label>
        {editing && patient && <p className="small"><Link className="link" to={`${base}/pacientes/${patient.id}`} onClick={onClose}>Abrir la ficha de {patient.name.split(' ')[0]} →</Link></p>}
        <div className="form-grid">
          <label>Profesional
            <select value={f.doctorId} onChange={set('doctorId')}>{state.doctors.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.specialty}</option>)}</select>
          </label>
          <label>Modalidad
            <select value={f.mode} onChange={set('mode')}><option value="presencial">Presencial</option><option value="tele">Teleconsulta</option></select>
          </label>
          <label>Día<input type="date" min={today} max={addDays(today, 365)} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value, start: e.target.value === today ? f.start : (f.start < '08:00' ? '09:00' : f.start) })} /></label>
          <label>Hora<input type="time" step="300" value={f.start} onChange={set('start')} /></label>
          <label>Duración
            <select value={f.duration} onChange={set('duration')}>{durations.map((m) => <option key={m} value={m}>{m} min</option>)}</select>
          </label>
        </div>
        <label>Motivo<input value={f.reason} onChange={set('reason')} placeholder={state.clinic.specialty === 'odontologia' ? 'Ej.: limpieza, arreglo, control' : 'Ej.: control, fiebre, vacunación'} /></label>
        {f.day !== today && <p className="muted small">Le llega un recordatorio por WhatsApp antes del turno (ver Recordatorios).</p>}
        {error && <p className="error">{error}</p>}
      </form>
    </Modal>
  );
}
