import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { apptsForDay, findClash, nowTime, todayISO, toMin, uid, useStore } from '../store.jsx';
import { BOT_DEFAULTS, DENTAL_BOT_SERVICES, MEDICAL_BOT_SERVICES, createBot } from '../../supabase/functions/_shared/bot.js';
import { normalizePhone } from '../../supabase/functions/_shared/phone.js';
import { COVERAGES } from '../data/coverage.js';

const WD = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const NEW_PHONE = '5491160001234';

// Adaptador de la demo: el bot lee y escribe la agenda de ejemplo del navegador
function useDemoAdapter(onHandoff) {
  const { state, dispatch } = useStore();
  const ref = useRef(state);
  ref.current = state;
  return useMemo(() => {
    const st = () => ref.current;
    const allAppts = () => [...st().appointments.map((a) => ({ ...a, day: a.day || todayISO() })), ...(st().upcoming || [])];
    const patientOut = (p) => ({ id: p.id, name: p.name, insurance: p.insurance });
    return {
      now: async () => ({ day: todayISO(), time: nowTime() }),
      findPatient: async ({ phone, dni }) => {
        const p = st().patients.find((x) => (phone && normalizePhone(x.phone) === phone) || (dni && String(x.dni || '').replace(/\D/g, '') === dni));
        return p ? patientOut(p) : null;
      },
      createPatient: async ({ name, dni, birth, insurance, phone }) => {
        const id = uid();
        const local = phone.startsWith('549') ? `${phone.slice(3, 5)} ${phone.slice(5, 9)}-${phone.slice(9)}` : phone;
        dispatch({ type: 'ADD_PATIENT', patient: {
          id, name, dni, birth, sex: 'X', phone: local, email: '', insurance, coverage: { name: insurance, plan: '', member: '' },
          mrn: `HC-${String(st().patients.length + 1000).padStart(5, '0')}`, fromBot: true,
          blood: null, conditions: [], allergies: [], meds: [], vitals: null, hba1c: [], labs: [], lastVisit: null, clinicalLoaded: true, teeth: {}, plan: [], studies: [],
        } });
        return { id, name, insurance };
      },
      busy: async (doctorId, day) => apptsForDay(st(), day).filter((a) => a.doctorId === doctorId && a.status !== 'cancelled' && a.status !== 'no_show').map((a) => ({ start: a.start, end: a.end })),
      book: async ({ patientId, doctorId, day, start, end, reason }) => {
        if (findClash(st(), { day, doctorId, start, end })) return { taken: true };
        const id = uid();
        dispatch({ type: 'ADD_APPOINTMENT', appt: { id, doctorId, patientId, day, start, end, reason, status: 'booked', mode: 'presencial', checkIn: null, ticket: null, source: 'bot' } });
        return { id };
      },
      upcoming: async (patientId) => {
        const today = todayISO(); const now = toMin(nowTime());
        return allAppts().filter((a) => a.patientId === patientId && a.status === 'booked' && (a.day > today || (a.day === today && toMin(a.start) > now)))
          .sort((x, y) => (x.day + x.start).localeCompare(y.day + y.start));
      },
      cancel: async (id) => { dispatch({ type: 'SET_STATUS', id, status: 'cancelled' }); return true; },
      handoff: async (h) => onHandoff(h),
    };
  }, [dispatch, onHandoff]);
}

function Bubble({ m, onPick, disabled }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`wa-msg ${m.from === 'me' ? 'wa-me' : 'wa-bot'}`}>
      <div className="wa-bubble">
        <div className="wa-text">{m.text.split(/(\*[^*]+\*)/g).map((t, i) => (t.startsWith('*') && t.endsWith('*') ? <b key={i}>{t.slice(1, -1)}</b> : t))}</div>
        <span className="wa-time">{m.time}</span>
      </div>
      {m.buttons?.length > 0 && (
        <div className="wa-buttons">
          {m.buttons.map((b) => <button key={b.id} disabled={disabled} onClick={() => onPick(b.id, b.title)}>{b.title}</button>)}
        </div>
      )}
      {m.list && (
        <>
          <div className="wa-buttons"><button disabled={disabled} onClick={() => setOpen(true)}><Icon name="grid" size={13} /> {m.list.button}</button></div>
          {open && (
            <div className="wa-sheet" role="dialog" aria-label={m.list.button}>
              <div className="wa-sheet-head"><b>{m.list.button}</b><button onClick={() => setOpen(false)} aria-label="Cerrar">×</button></div>
              {m.list.rows.map((r) => (
                <button key={r.id} className="wa-row" onClick={() => { setOpen(false); onPick(r.id, r.title); }}>
                  <span>{r.title}</span>{r.description && <small>{r.description}</small>}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function Bot() {
  const { state, base, doctorById } = useStore();
  const dental = state.clinic.specialty === 'odontologia';
  const services = state.clinic.botServices || (dental ? DENTAL_BOT_SERVICES : MEDICAL_BOT_SERVICES);
  const known = state.patients.find((p) => normalizePhone(p.phone));
  const [who, setWho] = useState('new');
  const [handoffs, setHandoffs] = useState([]);
  const [chats, setChats] = useState({ new: { session: null, msgs: [] }, known: { session: null, msgs: [] } });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef(null);
  const onHandoff = useMemo(() => (h) => setHandoffs((x) => [{ ...h, at: nowTime() }, ...x]), []);
  const adapter = useDemoAdapter(onHandoff);
  const phone = who === 'known' && known ? normalizePhone(known.phone) : NEW_PHONE;

  const bot = useMemo(() => createBot({
    clinic: { name: state.clinic.name, address: state.clinic.address, phone: state.clinic.phone },
    doctors: state.doctors.map((d) => ({ id: d.id, name: d.name, specialty: d.specialty })),
    services: dental ? services : services.map((s) => ({ ...s })),
    coverages: state.clinic.botCoverages || COVERAGES.filter((c) => !['Particular', 'Otra'].includes(c.name)).map((c) => c.name),
    adapter,
  }), [adapter, state.clinic, state.doctors, dental, services]);

  const chat = chats[who];
  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [chat.msgs.length]);

  const send = async (input, shown) => {
    if (busy) return;
    setBusy(true);
    const t = nowTime();
    setChats((c) => ({ ...c, [who]: { ...c[who], msgs: [...c[who].msgs, { from: 'me', text: shown, time: t }] } }));
    try {
      const r = await bot.step(chat.session || { phone }, input);
      await new Promise((ok) => setTimeout(ok, 450));
      setChats((c) => ({ ...c, [who]: { session: r.session, msgs: [...c[who].msgs, ...r.msgs.map((m) => ({ ...m, from: 'bot', time: t }))] } }));
    } finally { setBusy(false); }
  };
  const submit = (e) => { e.preventDefault(); const v = text.trim(); if (!v) return; setText(''); send({ text: v }, v); };
  const reset = () => setChats((c) => ({ ...c, [who]: { session: null, msgs: [] } }));

  const all = [...state.appointments.map((a) => ({ ...a, day: a.day || todayISO() })), ...(state.upcoming || [])];
  const fromBot = all.filter((a) => a.source === 'bot').sort((x, y) => (x.day + x.start).localeCompare(y.day + y.start));
  const pById = (id) => state.patients.find((p) => p.id === id);
  const lastMsg = chat.msgs[chat.msgs.length - 1];
  const cfg = BOT_DEFAULTS;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Bot de turnos por WhatsApp</h1>
          <p className="muted">Los pacientes piden, cancelan o cambian su turno solos, las 24 horas, desde el WhatsApp del consultorio. El turno entra directo a la agenda.</p>
        </div>
        <Link className="btn" to={`${base}/turnos`}><Icon name="calendar" size={15} /> Ver la agenda</Link>
      </div>

      <div className="bot-layout">
        <div className="phone-wrap">
          <div className="seg bot-who" role="tablist">
            <button className={who === 'new' ? 'active' : ''} onClick={() => setWho('new')}>Paciente nuevo</button>
            {known && <button className={who === 'known' ? 'active' : ''} onClick={() => setWho('known')}>Como {known.name.split(' ')[0]}</button>}
          </div>
          <div className="phone">
            <div className="wa-top">
              <span className="wa-avatar"><Icon name="chat" size={16} /></span>
              <div><b>{state.clinic.name}</b><small>{busy ? 'escribiendo…' : 'Cuenta de empresa'}</small></div>
              <button className="wa-reset" onClick={reset} title="Empezar de nuevo">↺</button>
            </div>
            <div className="wa-body" ref={scroller}>
              {chat.msgs.length === 0 && (
                <div className="wa-empty">
                  <p>Escribile al consultorio como si fueras {who === 'known' ? known?.name : 'un paciente nuevo'}.</p>
                  <div className="wa-buttons">
                    <button onClick={() => send({ text: 'Hola, quiero sacar un turno' }, 'Hola, quiero sacar un turno')}>Hola, quiero sacar un turno</button>
                    <button onClick={() => send({ text: 'Me duele una muela' }, 'Me duele una muela')}>{dental ? 'Me duele una muela' : 'Necesito un turno urgente'}</button>
                    <button onClick={() => send({ text: 'Necesito cancelar mi turno' }, 'Necesito cancelar mi turno')}>Necesito cancelar mi turno</button>
                  </div>
                </div>
              )}
              {chat.msgs.map((m, i) => <Bubble key={i} m={m} disabled={busy || m !== lastMsg} onPick={(id, title) => send({ id, text: title }, title)} />)}
            </div>
            <form className="wa-input" onSubmit={submit}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribí un mensaje" aria-label="Mensaje" />
              <button className="btn btn-primary" disabled={busy || !text.trim()} aria-label="Enviar"><Icon name="right" size={16} /></button>
            </form>
          </div>
          <p className="muted small center">Demo: probalo acá. En el consultorio funciona en su propio número de WhatsApp.</p>
        </div>

        <div className="bot-side">
          <div className="card card-pad">
            <div className="card-head"><h3>Turnos que dio el bot</h3><span className="count-pill">{fromBot.length}</span></div>
            {fromBot.length === 0 ? <p className="muted small">Todavía ninguno. Sacá un turno desde el celular y aparece acá y en la agenda.</p> : (
              <table className="table compact">
                <thead><tr><th>Día</th><th>Paciente</th><th>Profesional</th><th>Estado</th></tr></thead>
                <tbody>
                  {fromBot.map((a) => (
                    <tr key={a.id}>
                      <td>{WD[new Date(`${a.day}T12:00:00Z`).getUTCDay()]} {a.day.slice(8, 10)}/{a.day.slice(5, 7)} · {a.start}</td>
                      <td>{pById(a.patientId)?.name}{pById(a.patientId)?.fromBot && <span className="chip chip-blue small-chip">Nuevo</span>}<small className="muted block">{a.reason}</small></td>
                      <td>{doctorById(a.doctorId)?.name}</td>
                      <td>{a.status === 'cancelled' ? <span className="chip chip-red">Cancelado</span> : <span className="chip chip-green">Reservado</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {handoffs.length > 0 && (
            <div className="card card-pad">
              <div className="card-head"><h3>Quieren hablar con recepción</h3><span className="count-pill">{handoffs.length}</span></div>
              {handoffs.map((h, i) => <p key={i} className="small">{h.at} · {h.name || `+${h.phone}`}{h.text ? ` — "${h.text}"` : ''}</p>)}
            </div>
          )}

          <div className="card card-pad">
            <div className="card-head"><h3>Qué hace el bot</h3></div>
            <ul className="bot-list">
              <li><b>Da turnos</b> con los horarios libres reales de cada profesional, sin superponerse.</li>
              <li><b>Registra pacientes nuevos</b>: nombre, DNI, fecha de nacimiento y obra social.</li>
              <li><b>Reconoce a los pacientes</b> por su celular y no les vuelve a pedir los datos.</li>
              <li><b>Cancela y reprograma</b>: el horario se libera solo.</li>
              <li><b>Urgencias</b>: ofrece los primeros horarios del día y el teléfono del consultorio.</li>
              <li><b>Responde</b> horarios, dirección y obras sociales.</li>
              <li><b>Pasa a recepción</b> cuando el paciente lo pide, y deja de contestar para que siga una persona.</li>
            </ul>
          </div>

          <div className="card card-pad">
            <div className="card-head"><h3>Cómo está configurado</h3></div>
            <p className="small">Atiende de {WD[cfg.days[0]].toLowerCase()} a {WD[cfg.days[cfg.days.length - 1]].toLowerCase()}, de {cfg.open} a {cfg.close}, sin turnos de {cfg.lunch[0]} a {cfg.lunch[1]}. Ofrece turnos desde {cfg.leadMinutes / 60} horas después del mensaje y hasta {cfg.horizonDays} días adelante.</p>
            <table className="table compact">
              <thead><tr><th>Prestación</th><th>Duración</th><th>Con quién</th></tr></thead>
              <tbody>{services.map((s) => <tr key={s.id}><td>{s.name}</td><td>{s.minutes} min</td><td className="muted">{s.specialty || 'Cualquier profesional'}</td></tr>)}</tbody>
            </table>
            <p className="muted small">Todo esto se ajusta para cada consultorio.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
