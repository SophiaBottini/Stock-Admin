import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ageOf, apptsForDay, fmtDate, isChild, nowTime, todayISO, todayLabel, toMin, toTime, useStore } from '../store.jsx';
import { Avatar } from './Layout.jsx';
import AppointmentModal from './AppointmentModal.jsx';

const PPM = 1.55; // píxeles por minuto

// Agenda en columnas. Por defecto, una columna por profesional para `day`.
// Con `days`, una columna por día para el único profesional de `doctors` (vista semanal).
export default function Schedule({ from, to, doctors: only, day, days, title = 'Agenda', action }) {
  const { state, base, mode, can } = useStore();
  const [editing, setEditing] = useState(null);
  const today = todayISO();
  const doctors = only || state.doctors;
  const columns = days
    ? days.map((d) => ({ key: d, doctor: doctors[0], day: d }))
    : doctors.map((d) => ({ key: d.id, doctor: d, day: day || today }));
  const all = columns.flatMap((c) => apptsForDay(state, c.day).filter((a) => a.doctorId === c.doctor?.id));
  // Rango visible: de la demo, fijo; en la app, ajustado a los turnos
  const mins = all.flatMap((a) => [toMin(a.start), toMin(a.end)]);
  if (mode === 'app') mins.push(toMin(nowTime()), toMin(nowTime()) + 30);
  from = from || toTime(Math.min(8 * 60, ...mins.map((m) => Math.floor(m / 60) * 60)));
  to = to || toTime(Math.max(13 * 60 + 30, ...mins.map((m) => Math.ceil(m / 60) * 60)));
  const nav = useNavigate();
  const start = toMin(from);
  const end = toMin(to);
  const now = toMin(nowTime());
  const hours = [];
  for (let m = Math.ceil(start / 60) * 60; m < end; m += 60) hours.push(m);
  const height = (end - start) * PPM;
  const patient = (id) => state.patients.find((p) => p.id === id);
  const label = days ? `${doctors[0]?.name || ''} · semana del ${fmtDate(days[0], { day: 'numeric', month: 'short' })}` : (day && day !== today ? fmtDate(day, { weekday: 'short', day: 'numeric', month: 'short' }) : todayLabel());

  const open = (a, p) => {
    if (!p) return;
    // El profesional va directo a la ficha; recepción abre el turno para editarlo
    if (can.clinical) nav(`${base}/pacientes/${p.id}`);
    else setEditing(a);
  };

  return (
    <section className="card schedule">
      <div className="card-head">
        <h2>{title}</h2>
        <span className={`pill ${days ? 'pill-plain' : ''}`}>{label}</span>
        <div className="spacer" />
        {action}
      </div>
      <div className="schedule-scroll">
        <div className={`schedule-inner ${days ? 'is-week' : ''}`} style={{ '--cols': columns.length }}>
          <div className="sched-head">
            <div />
            {columns.map((c) => (
              <div key={c.key} className={`sched-doc ${days && c.day === today ? 'is-today' : ''}`}>
                {days ? (
                  <div><strong>{fmtDate(c.day, { weekday: 'long' })}</strong><small>{fmtDate(c.day, { day: 'numeric', month: 'short' })}{c.day === today ? ' · hoy' : ''}</small></div>
                ) : (
                  <>
                    <Avatar text={c.doctor.initials} color={c.doctor.color} />
                    <div><strong>{c.doctor.name}</strong><small>{c.doctor.specialty} · {c.doctor.room}</small></div>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="sched-body" style={{ height }}>
            {hours.map((m) => (
              <div key={m} className="hour-line" style={{ top: (m - start) * PPM }}><span>{toTime(m)}</span></div>
            ))}
            {columns.map((c, i) => (
              <div key={c.key} className="sched-col" style={{ gridColumn: i + 2 }}>
                {apptsForDay(state, c.day)
                  .filter((a) => a.doctorId === c.doctor?.id && toMin(a.end) > start && toMin(a.start) < end)
                  .map((a) => {
                    const top = (Math.max(toMin(a.start), start) - start) * PPM;
                    const h = (Math.min(toMin(a.end), end) - Math.max(toMin(a.start), start)) * PPM - 4;
                    const p = patient(a.patientId);
                    const tone = a.mode === 'break' ? 'break' : a.mode === 'tele' ? 'amber' : c.doctor.color;
                    const name = a.mode === 'break' ? a.reason : p ? `${p.name}${isChild(p) ? `, ${ageOf(p.birth).label}` : ''}` : '—';
                    return (
                      <button key={a.id} type="button"
                        className={`appt tone-${tone} st-${a.status}`}
                        style={{ top, height: h }}
                        disabled={!p}
                        onClick={() => open(a, p)}
                        title={p ? `${name} · ${a.start}–${a.end} · ${a.reason}` : a.reason}>
                        <strong>{name}{a.status === 'no_show' && <em> · ausente</em>}{a.status === 'cancelled' && <em> · cancelado</em>}</strong>
                        {h > 34 && <small>{a.start}–{a.end} · {a.mode === 'tele' ? 'Teleconsulta' : a.mode === 'break' ? '' : a.reason}</small>}
                      </button>
                    );
                  })}
              </div>
            ))}
            {!days && (day || today) === today && now > start && now < end && (
              <div className="now-line" style={{ top: (now - start) * PPM }}><span>{nowTime()}</span></div>
            )}
          </div>
        </div>
      </div>
      {editing && <AppointmentModal appt={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
