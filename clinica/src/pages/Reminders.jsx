import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { addDays, fmtDate, todayISO, toMin, useStore } from '../store.jsx';
import { DEFAULT_REMINDER_TEXT, normalizePhone, reminderText, waLink } from '../../supabase/functions/_shared/phone.js';
import { Stat } from './Today.jsx';

const REMINDER = {
  sending: ['Enviando…', 'blue'], sent: ['Enviado', 'blue'], delivered: ['Entregado', 'blue'], read: ['Leído', 'violet'],
  manual: ['Enviado a mano', 'blue'], failed: ['No se pudo enviar', 'red'],
};
const SENT = ['sent', 'delivered', 'read', 'manual'];

function ReminderChip({ row, patient }) {
  if (!patient?.phone || patient.phone === '—') return <span className="chip chip-amber">Sin celular</span>;
  if (patient.remindersOff) return <span className="chip">Pidió no recibir</span>;
  if (!row.reminder) return <span className="chip">Pendiente</span>;
  const [l, t] = REMINDER[row.reminder] || [row.reminder, ''];
  return <span className={`chip chip-${t}`} title={row.reminderError || ''}>{l}</span>;
}

function AnswerChip({ row }) {
  if (row.confirmation === 'confirmed') return <span className="chip chip-green"><Icon name="check" size={12} /> Confirmó</span>;
  if (row.confirmation === 'cancelled' || row.status === 'cancelled') return <span className="chip chip-red">Canceló</span>;
  return <span className="muted small">Sin respuesta</span>;
}

// Vista previa del mensaje y botón para abrir WhatsApp con el texto escrito
function SendModal({ row, patient, onClose }) {
  const { state, dispatch, doctorById, mode } = useStore();
  const c = state.clinic;
  const phone = normalizePhone(patient.phone);
  const [text, setText] = useState(() => reminderText(c.reminderText || DEFAULT_REMINDER_TEXT, {
    patient: patient.name, clinic: c.name, day: row.day, time: row.start, professional: doctorById(row.doctorId)?.name, address: c.address,
  }));
  const mark = () => { dispatch({ type: 'SET_REMINDER', id: row.id, reminder: 'manual', body: text }); onClose(); };
  return (
    <Modal title={`Recordatorio · ${patient.name}`} onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>Cancelar</button>
        {mode === 'demo'
          ? <button className="btn btn-primary" onClick={mark}><Icon name="chat" size={15} /> Marcar como enviado</button>
          : <a className="btn btn-primary" href={phone ? waLink(phone, text) : undefined} target="_blank" rel="noreferrer" onClick={mark} aria-disabled={!phone}><Icon name="chat" size={15} /> Abrir WhatsApp</a>}
      </>}>
      <div className="form">
        <label>Mensaje<textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <p className="muted small">
          {phone ? <>Se abre WhatsApp con este texto para <strong>{patient.phone}</strong>. Mandalo desde el WhatsApp de la clínica.</> : <>El celular «{patient.phone}» no parece válido. Corregilo con código de área, por ejemplo 11 5555-0000.</>}
          {mode === 'demo' && ' En la demo no se abre WhatsApp.'}
        </p>
      </div>
    </Modal>
  );
}

function PhoneModal({ patient, onClose }) {
  const { dispatch } = useStore();
  const [phone, setPhone] = useState(patient.phone === '—' ? '' : patient.phone || '');
  const ok = !!normalizePhone(phone);
  const save = (e) => { e.preventDefault(); if (!ok) return; dispatch({ type: 'UPDATE_PATIENT', id: patient.id, data: { phone: phone.trim() } }); onClose(); };
  return (
    <Modal title={`Celular · ${patient.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-dark" form="phone-form" disabled={!ok}>Guardar</button></>}>
      <form id="phone-form" className="form" onSubmit={save}>
        <label>Celular con código de área<input type="tel" autoFocus value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11 5555-0000" /></label>
        {phone && !ok && <p className="error"><Icon name="alert" size={14} /> Revisá el número: código de área + número, sin 0 ni 15 si querés (los sacamos solos).</p>}
      </form>
    </Modal>
  );
}

function Settings() {
  const { state, dispatch, can, mode } = useStore();
  const c = state.clinic;
  const editable = can.admin || mode === 'demo';
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ remindersAuto: c.remindersAuto, reminderHours: c.reminderHours, reminderText: c.reminderText || DEFAULT_REMINDER_TEXT, address: c.address || '', phone: c.phone || '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : k === 'reminderHours' ? Number(e.target.value) : e.target.value });
  const save = (e) => { e.preventDefault(); dispatch({ type: 'SAVE_CLINIC', data: f }); setOpen(false); };
  const preview = reminderText(f.reminderText, { patient: 'Rosa Acosta', clinic: c.name, day: addDays(todayISO(), 1), time: '09:30', professional: 'Dra. Sofía Benítez', address: f.address });

  return (
    <section className="card card-pad reminder-settings">
      <div className="card-head">
        <h3>Envío automático</h3>
        <span className={`chip ${c.remindersAuto ? 'chip-green' : ''}`}>{c.remindersAuto ? 'Activado' : 'Desactivado'}</span>
        <div className="spacer" />
        {editable && <button className="link" onClick={() => setOpen(!open)}>{open ? 'Cerrar' : 'Configurar'}</button>}
      </div>
      <p className="muted small">
        {c.remindersAuto
          ? <>Alivia manda el recordatorio solo, {c.reminderHours} h antes de cada turno, con botones <strong>Confirmo</strong> y <strong>No puedo ir</strong>. Si el paciente cancela, el turno se libera en la agenda.</>
          : <>Mientras esté desactivado, mandá los recordatorios desde la lista con el botón de WhatsApp.</>}
      </p>
      {open && (
        <form className="form" onSubmit={save}>
          <label className="check"><input type="checkbox" checked={f.remindersAuto} onChange={set('remindersAuto')} /> Mandar recordatorios automáticos por WhatsApp</label>
          <div className="form-grid">
            <label>Cuándo
              <select className="select" value={f.reminderHours} onChange={set('reminderHours')}>
                {[2, 4, 12, 24, 48].map((h) => <option key={h} value={h}>{h} horas antes</option>)}
              </select>
            </label>
            <label>Teléfono de la clínica<input value={f.phone} onChange={set('phone')} placeholder="11 4822-1100" /></label>
          </div>
          <label>Dirección<input value={f.address} onChange={set('address')} placeholder="Av. Santa Fe 3200, CABA" /></label>
          <label>Texto para enviar a mano <small className="muted">({'{paciente} {clinica} {fecha} {hora} {profesional} {direccion}'})</small>
            <textarea rows={3} value={f.reminderText} onChange={set('reminderText')} />
          </label>
          <div className="wa-preview"><span className="muted small">Vista previa</span><p>{preview}</p></div>
          <p className="muted small">El mensaje automático usa un texto fijo aprobado por WhatsApp. El teléfono de la clínica se le pasa al paciente si quiere cambiar el turno.</p>
          <button className="btn btn-dark">Guardar</button>
        </form>
      )}
    </section>
  );
}

export default function Reminders() {
  const { state, dispatch, base, doctorById, mode, loadDay } = useStore();
  const today = todayISO();
  const [day, setDay] = useState(addDays(today, 1));
  const [send, setSend] = useState(null);
  const [phoneFor, setPhoneFor] = useState(null);

  useEffect(() => { loadDay(day); return () => { loadDay(null); }; }, [day, loadDay]);

  const patient = (id) => state.patients.find((p) => p.id === id);
  const rows = (mode === 'demo' && day === today ? state.appointments : (state.upcoming || []).filter((a) => a.day === day))
    .filter((a) => a.mode !== 'break' && a.patientId)
    .sort((x, y) => toMin(x.start) - toMin(y.start) || (doctorById(x.doctorId)?.name || '').localeCompare(doctorById(y.doctorId)?.name || ''));
  const active = rows.filter((r) => r.status !== 'cancelled' || r.confirmation === 'cancelled');
  const sent = active.filter((r) => SENT.includes(r.reminder)).length;
  const confirmed = active.filter((r) => r.confirmation === 'confirmed').length;
  const cancelled = active.filter((r) => r.confirmation === 'cancelled' || r.status === 'cancelled').length;
  const pending = active.filter((r) => !SENT.includes(r.reminder) && r.status === 'booked');

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Recordatorios</h1>
          <p className="muted">Avisos por WhatsApp para que los pacientes confirmen o liberen el turno</p>
        </div>
        <div className="row">
          <div className="seg">
            {[[addDays(today, 1), 'Mañana'], [addDays(today, 2), 'Pasado']].map(([d, l]) => (
              <button key={d} className={day === d ? 'active' : ''} onClick={() => setDay(d)}>{l}</button>
            ))}
          </div>
          <input className="select" type="date" min={today} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Elegir día" />
        </div>
      </div>

      <div className="stats stats-4">
        <Stat icon="calendar" tone="blue" label="Turnos" value={active.length} hint={fmtDate(day, { weekday: 'long', day: 'numeric', month: 'long' })} />
        <Stat icon="chat" tone="violet" label="Avisados" value={sent} hint={pending.length ? `${pending.length} por avisar` : 'todos avisados'} />
        <Stat icon="check" tone="green" label="Confirmaron" value={confirmed} hint={active.length ? `${Math.round((confirmed / active.length) * 100)} % de los turnos` : '—'} />
        <Stat icon="usermiss" tone="red" label="Cancelaron" value={cancelled} hint={cancelled ? 'turnos libres para dar' : 'ninguno'} />
      </div>

      <Settings />

      <section className="card table-card">
        <table className="table">
          <thead><tr><th>Hora</th><th>Paciente</th><th>Profesional</th><th>Recordatorio</th><th>Respuesta</th><th /></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={6} className="muted empty-row">No hay turnos ese día. Los turnos de otros días se dan desde «Nuevo turno», eligiendo la fecha.</td></tr>}
            {rows.map((r) => {
              const p = patient(r.patientId);
              if (!p) return null;
              const noPhone = !p.phone || p.phone === '—';
              const isCancelled = r.status === 'cancelled';
              return (
                <tr key={r.id} className={isCancelled ? 'row-off' : ''}>
                  <td className="nowrap">{r.start}</td>
                  <td>
                    <Link className="link" to={`${base}/pacientes/${p.id}`}>{p.name}</Link>
                    <small className="cell-sub">{noPhone ? <button className="link" onClick={() => setPhoneFor(p)}>Cargar celular</button> : p.phone}</small>
                  </td>
                  <td className="nowrap">{doctorById(r.doctorId)?.name || '—'}</td>
                  <td><ReminderChip row={r} patient={p} />{r.reminder === 'failed' && r.reminderError && <small className="cell-sub error-text">{r.reminderError}</small>}</td>
                  <td><AnswerChip row={r} /></td>
                  <td className="right nowrap">
                    {!isCancelled && !noPhone && !p.remindersOff && (
                      <button className={`btn btn-sm ${SENT.includes(r.reminder) ? 'btn-ghost' : ''}`} onClick={() => setSend({ row: r, patient: p })} title="Mandar por WhatsApp">
                        <Icon name="chat" size={14} /> {SENT.includes(r.reminder) ? 'Reenviar' : 'WhatsApp'}
                      </button>
                    )}
                    {!isCancelled && r.confirmation !== 'confirmed' && <button className="btn btn-sm btn-ghost" onClick={() => dispatch({ type: 'SET_CONFIRMATION', id: r.id, value: 'confirmed' })}>Confirmó</button>}
                    {!isCancelled && <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`¿Cancelar el turno de ${p.name} y liberar el horario?`) && dispatch({ type: 'SET_CONFIRMATION', id: r.id, value: 'cancelled' })}>Canceló</button>}
                    {isCancelled && <button className="btn btn-sm btn-ghost" onClick={() => dispatch({ type: 'SET_CONFIRMATION', id: r.id, value: null })}>Reactivar</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      {send && <SendModal row={send.row} patient={send.patient} onClose={() => setSend(null)} />}
      {phoneFor && <PhoneModal patient={phoneFor} onClose={() => setPhoneFor(null)} />}
    </>
  );
}
