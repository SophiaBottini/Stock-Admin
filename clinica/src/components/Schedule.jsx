import { useNavigate } from 'react-router-dom';
import { ageOf, isChild, nowTime, todayLabel, toMin, toTime, useStore } from '../store.jsx';
import { Avatar } from './Layout.jsx';

const PPM = 1.55; // píxeles por minuto

export default function Schedule({ from, to, doctors: only, title = 'Agenda', action }) {
  const { state, base, mode } = useStore();
  const doctors = only || state.doctors;
  // Rango visible: de la demo, fijo; en la app, ajustado a los turnos del día
  const mins = state.appointments.flatMap((a) => [toMin(a.start), toMin(a.end)]);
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

  return (
    <section className="card schedule">
      <div className="card-head">
        <h2>{title}</h2>
        <span className="pill">{todayLabel()}</span>
        <div className="spacer" />
        {action}
      </div>
      <div className="schedule-scroll">
        <div className="schedule-inner" style={{ '--cols': doctors.length }}>
          <div className="sched-head">
            <div />
            {doctors.map((d) => (
              <div key={d.id} className="sched-doc">
                <Avatar text={d.initials} color={d.color} />
                <div><strong>{d.name}</strong><small>{d.specialty} · {d.room}</small></div>
              </div>
            ))}
          </div>
          <div className="sched-body" style={{ height }}>
            {hours.map((m) => (
              <div key={m} className="hour-line" style={{ top: (m - start) * PPM }}><span>{toTime(m)}</span></div>
            ))}
            {doctors.map((d, i) => (
              <div key={d.id} className="sched-col" style={{ gridColumn: i + 2 }}>
                {state.appointments
                  .filter((a) => a.doctorId === d.id && toMin(a.end) > start && toMin(a.start) < end)
                  .map((a) => {
                    const top = (Math.max(toMin(a.start), start) - start) * PPM;
                    const h = (Math.min(toMin(a.end), end) - Math.max(toMin(a.start), start)) * PPM - 4;
                    const p = patient(a.patientId);
                    const tone = a.mode === 'break' ? 'break' : a.mode === 'tele' ? 'amber' : d.color;
                    const name = a.mode === 'break' ? a.reason : p ? `${p.name}${isChild(p) ? `, ${ageOf(p.birth).label}` : ''}` : '—';
                    return (
                      <button key={a.id} type="button"
                        className={`appt tone-${tone} st-${a.status}`}
                        style={{ top, height: h }}
                        disabled={!p}
                        onClick={() => p && nav(`${base}/pacientes/${p.id}`)}
                        title={p ? `${name} · ${a.start}–${a.end} · ${a.reason}` : a.reason}>
                        <strong>{name}{a.status === 'no_show' && <em> · ausente</em>}</strong>
                        {h > 34 && <small>{a.start}–{a.end} · {a.mode === 'tele' ? 'Teleconsulta' : a.mode === 'break' ? '' : a.reason}</small>}
                      </button>
                    );
                  })}
              </div>
            ))}
            {now > start && now < end && (
              <div className="now-line" style={{ top: (now - start) * PPM }}><span>{nowTime()}</span></div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
