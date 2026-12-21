import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Schedule from '../components/Schedule.jsx';
import Queue from '../components/Queue.jsx';
import CheckInModal from '../components/CheckInModal.jsx';
import { greetName, nowTime, toMin, useStore } from '../store.jsx';

const greeting = () => {
  const h = Number(nowTime().slice(0, 2));
  return h < 12 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
};

export function Stat({ icon, tone, label, value, unit, hint }) {
  return (
    <div className="card stat">
      <div className="stat-label"><span className={`stat-icon tone-${tone}`}><Icon name={icon} size={14} /></span>{label}</div>
      <div className="stat-value">{value}{unit && <small>{unit}</small>}</div>
      <div className="stat-hint">{hint}</div>
    </div>
  );
}

export default function Today() {
  const { state, me, base, mode } = useStore();
  const demo = mode === 'demo';
  const [checkIn, setCheckIn] = useState(false);
  const now = toMin(nowTime());
  const appts = state.appointments.filter((a) => a.mode !== 'break');
  const seen = appts.filter((a) => a.status === 'done').length;
  const waiting = appts.filter((a) => a.status === 'waiting');
  const noShows = appts.filter((a) => a.status === 'no_show').length;
  const avgWait = waiting.length ? Math.round(waiting.reduce((s, a) => s + (now - toMin(a.checkIn)), 0) / waiting.length) : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting()}, {greetName(me.name)}</h1>
          <p className="muted">{appts.length} {appts.length === 1 ? 'paciente' : 'pacientes'} con turno hoy · {waiting.length} en sala de espera</p>
        </div>
        <button className="btn" onClick={() => setCheckIn(true)}><Icon name="usercheck" size={15} /> Registrar llegada</button>
      </div>

      <div className="stats">
        <Stat icon="calendar" tone="blue" label="Turnos" value={appts.length} hint={demo ? '+4 sin turno previo' : `${appts.filter((a) => a.status === 'booked').length} por llegar`} />
        <Stat icon="check" tone="green" label="Atendidos" value={seen} hint={`${appts.length ? Math.round((seen / appts.length) * 100) : 0} % del día`} />
        <Stat icon="sofa" tone="amber" label="Esperando" value={waiting.length} hint="en la sala ahora" />
        <Stat icon="timer" tone="violet" label="Espera promedio" value={avgWait} unit="min" hint="objetivo: menos de 20" />
        <Stat icon="usermiss" tone="red" label="Ausentes" value={noShows} hint={demo ? 'recordatorio por WhatsApp enviado' : 'no vinieron hoy'} />
      </div>

      <div className="today-grid">
        <Schedule action={<Link to={`${base}/turnos`} className="link">{demo ? 'Ver semana' : 'Ver todos'}</Link>} />
        <Queue />
      </div>
      {checkIn && <CheckInModal onClose={() => setCheckIn(false)} />}
    </>
  );
}
