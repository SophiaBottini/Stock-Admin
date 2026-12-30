import { createContext, useContext, useEffect, useReducer, useState } from 'react';
import { APPOINTMENTS, CLINIC, CURRENT_DOCTOR_ID, DOCTORS, LAB_ORDERS, NOTES, PATIENTS, PRESCRIPTIONS, UPCOMING } from './data/seed.js';
import {
  DENTAL_APPOINTMENTS, DENTAL_CLINIC, DENTAL_CURRENT_DOCTOR_ID, DENTAL_DOCTORS, DENTAL_LABS, DENTAL_NOMENCLADOR, DENTAL_NOTES,
  DENTAL_PATIENTS, DENTAL_PRESCRIPTIONS, DENTAL_UPCOMING,
} from './data/dental.js';
import { DREYER, dreyerData } from './data/dreyer.js';

// Demos: clínica médica (/demo) y consultorio odontológico (/odonto)
const VARIANTS = {
  medical: {
    key: 'alivia-demo-v3', base: '/demo', doctorId: CURRENT_DOCTOR_ID,
    data: { clinic: CLINIC, doctors: DOCTORS, patients: PATIENTS, appointments: APPOINTMENTS, upcoming: UPCOMING, notes: NOTES, prescriptions: PRESCRIPTIONS, labs: LAB_ORDERS },
  },
  dental: {
    key: 'alivia-odonto-v3', base: '/odonto', doctorId: DENTAL_CURRENT_DOCTOR_ID,
    data: { clinic: DENTAL_CLINIC, doctors: DENTAL_DOCTORS, patients: DENTAL_PATIENTS, appointments: DENTAL_APPOINTMENTS, upcoming: DENTAL_UPCOMING, notes: DENTAL_NOTES, prescriptions: DENTAL_PRESCRIPTIONS, labs: DENTAL_LABS, nomenclador: DENTAL_NOMENCLADOR },
  },
};
// Demo personalizada para un consultorio (VITE_CLINIC=dreyer): mismos datos de ejemplo, con su nombre y su equipo
if (DREYER) VARIANTS.dental = { ...VARIANTS.dental, key: 'alivia-dreyer-v1', data: dreyerData(VARIANTS.dental.data) };

// ---------- Reloj ----------
// La demo usa un reloj fijo (la agenda de ejemplo está armada alrededor de las 10:24).
// La app real usa la hora actual en la zona horaria de la clínica (no la de la computadora).
export const DEMO_CLOCK = '10:24';
let realClock = false;
let clockTz;
export const useRealClock = (on, tz) => { realClock = on; clockTz = tz; };

export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const toTime = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
// Fecha de hoy (AAAA-MM-DD) en la zona de la clínica; addDays(hoy, 1) = mañana
export const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: realClock ? clockTz : undefined }).format(new Date());
export const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const nowTime = () => {
  if (!realClock) return DEMO_CLOCK;
  return new Intl.DateTimeFormat('en-GB', { timeZone: clockTz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
};
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`);

// Turnos de un día: hoy están en `appointments`, los demás días en `upcoming`
export const apptsForDay = (state, day) => (day === todayISO() ? state.appointments : (state.upcoming || []).filter((a) => a.day === day));
// Turno del mismo profesional que se superpone (sin contar cancelados, ausentes ni el propio turno)
export const findClash = (state, { day, doctorId, start, end, id }) => apptsForDay(state, day).find((a) =>
  a.id !== id && a.doctorId === doctorId && a.status !== 'no_show' && a.status !== 'cancelled' && toMin(a.start) < toMin(end) && toMin(start) < toMin(a.end));

// ---------- Reducer compartido por la demo y la app real ----------
export const nextTicket = (state, doctorId) => {
  const prefix = state.doctors.find((d) => d.id === doctorId)?.prefix || 'A';
  const nums = state.appointments
    .filter((a) => a.doctorId === doctorId && a.ticket?.startsWith(`${prefix}-`))
    .map((a) => Number(a.ticket.split('-')[1]));
  return `${prefix}-${String(Math.max(0, ...nums) + 1).padStart(3, '0')}`;
};

export function reducer(state, action) {
  const upd = (id, fn) => state.appointments.map((a) => (a.id === id ? fn(a) : a));
  const updBoth = (id, fn) => ({
    appointments: state.appointments.map((a) => (a.id === id ? fn(a) : a)),
    upcoming: (state.upcoming || []).map((a) => (a.id === id ? fn(a) : a)),
  });
  switch (action.type) {
    case 'LOAD':
      return { ...state, ...action.data };
    case 'ADD_PATIENT':
      return { ...state, patients: [...state.patients, action.patient] };
    case 'IMPORT_PATIENTS':
      return { ...state, patients: [...state.patients, ...action.patients] };
    case 'IMPORT_APPOINTMENTS': {
      const today = todayISO();
      const appts = action.appts.map((a) => (a.day === today ? { ...a, day: undefined } : a));
      return { ...state, patients: [...state.patients, ...action.patients], appointments: [...state.appointments, ...appts.filter((a) => !a.day)], upcoming: [...(state.upcoming || []), ...appts.filter((a) => a.day)] };
    }
    case 'MERGE_PATIENT':
      return { ...state, patients: state.patients.map((p) => (p.id === action.id ? { ...p, ...action.data } : p)) };
    case 'ADD_APPOINTMENT':
      // Un turno de otro día no va a la agenda de hoy
      if (action.appt.day && action.appt.day !== todayISO()) return { ...state, upcoming: [...(state.upcoming || []), action.appt] };
      return { ...state, appointments: [...state.appointments, action.appt] };
    case 'SET_REMINDER':
      return { ...state, ...updBoth(action.id, (a) => ({ ...a, reminder: action.reminder, reminderError: null })) };
    case 'SET_CONFIRMATION':
      return {
        ...state,
        ...updBoth(action.id, (a) => ({
          ...a,
          confirmation: action.value,
          status: action.value === 'cancelled' && a.status === 'booked' ? 'cancelled' : action.value !== 'cancelled' && a.status === 'cancelled' ? 'booked' : a.status,
        })),
      };
    case 'UPDATE_PATIENT':
      return { ...state, patients: state.patients.map((p) => (p.id === action.id ? { ...p, ...action.data } : p)) };
    case 'SAVE_CLINIC':
      return { ...state, clinic: { ...state.clinic, ...action.data } };
    case 'CHECK_IN':
      return {
        ...state,
        appointments: upd(action.id, (a) => ({
          ...a, status: 'waiting', checkIn: nowTime(), ticket: a.ticket || nextTicket(state, a.doctorId),
          ...(action.auth ? { auth: action.auth } : {}),
        })),
      };
    case 'SET_STATUS':
      return { ...state, ...updBoth(action.id, (a) => ({ ...a, status: action.status })) };
    case 'UPDATE_APPOINTMENT': {
      // Puede cambiar de día: sale de la lista donde estaba y entra en la que corresponde
      const old = [...state.appointments, ...(state.upcoming || [])].find((a) => a.id === action.id);
      if (!old) return state;
      const appt = { ...old, ...action.data, day: action.data.day || old.day || todayISO() };
      const rest = { appointments: state.appointments.filter((a) => a.id !== action.id), upcoming: (state.upcoming || []).filter((a) => a.id !== action.id) };
      return appt.day === todayISO()
        ? { ...state, ...rest, appointments: [...rest.appointments, appt] }
        : { ...state, ...rest, upcoming: [...rest.upcoming, appt] };
    }
    case 'ADD_STUDY':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, studies: [action.study, ...(p.studies || [])] } : p)) };
    case 'REMOVE_STUDY':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, studies: (p.studies || []).filter((x) => x.id !== action.id) } : p)) };
    case 'CALL_NEXT': {
      const mine = state.appointments.filter((a) => a.doctorId === action.doctorId);
      const current = mine.find((a) => a.status === 'in_progress');
      const next = mine.filter((a) => a.status === 'waiting').sort((x, y) => toMin(x.checkIn) - toMin(y.checkIn))[0];
      return {
        ...state,
        appointments: state.appointments.map((a) => {
          if (current && a.id === current.id) return { ...a, status: 'done' };
          if (next && a.id === next.id) return { ...a, status: 'in_progress' };
          return a;
        }),
      };
    }
    case 'SAVE_NOTE':
      return { ...state, notes: { ...state.notes, [action.patientId]: action.note } };
    case 'SAVE_CLINICAL':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, ...action.data } : p)) };
    case 'ADD_PRESCRIPTION':
      return { ...state, prescriptions: [action.rx, ...state.prescriptions] };
    case 'SET_RX_STATUS':
      return { ...state, prescriptions: state.prescriptions.map((r) => (r.id === action.id ? { ...r, status: action.status } : r)) };
    // Periodontograma: la lista de exámenes del paciente
    case 'SET_PERIO':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, perios: action.perios } : p)) };
    // Odontograma: cambia una cara o el estado de toda la pieza
    case 'SET_TOOTH':
      return {
        ...state,
        patients: state.patients.map((p) => {
          if (p.id !== action.patientId) return p;
          const teeth = { ...(p.teeth || {}) };
          const t = { faces: {}, ...(teeth[action.tooth] || {}) };
          if (action.face) {
            const faces = { ...t.faces };
            if (action.value) faces[action.face] = action.value; else delete faces[action.face];
            teeth[action.tooth] = { ...t, faces };
          } else if (action.clear) {
            delete teeth[action.tooth];
          } else {
            teeth[action.tooth] = { ...t, state: action.value || undefined };
          }
          return { ...p, teeth };
        }),
      };
    case 'SET_NOMENCLADOR':
      return { ...state, nomenclador: { ...(state.nomenclador || {}), [action.coverage]: action.items } };
    case 'ADD_TREATMENT':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, plan: [...(p.plan || []), action.item] } : p)) };
    case 'REMOVE_TREATMENT':
      return { ...state, patients: state.patients.map((p) => (p.id === action.patientId ? { ...p, plan: (p.plan || []).filter((i) => i.id !== action.id) } : p)) };
    case 'SET_TREATMENT': {
      // Al marcar como realizado, el odontograma pasa de "a realizar" (rojo) a "realizado" (azul)
      const DONE = { obturacion: ['restauracion'], sellante: ['sellante'], conducto: [null, 'endodoncia'], extraccion: [null, 'ausente'], corona: [null, 'corona'], implante: [null, 'implante'] };
      return {
        ...state,
        patients: state.patients.map((p) => {
          if (p.id !== action.patientId) return p;
          const item = (p.plan || []).find((i) => i.id === action.id);
          const plan = (p.plan || []).map((i) => (i.id === action.id ? { ...i, status: action.status, doneAt: action.status === 'realizado' ? todayISO() : null } : i));
          if (!item || action.status !== 'realizado' || !item.tooth || !DONE[item.service]) return { ...p, plan };
          const [faceValue, toothState] = DONE[item.service];
          const teeth = { ...(p.teeth || {}) };
          const t = { faces: {}, ...(teeth[item.tooth] || {}) };
          const faces = { ...t.faces };
          if (faceValue) (item.faces || []).forEach((f) => { faces[f] = faceValue; });
          teeth[item.tooth] = { ...t, faces, ...(toothState ? { state: toothState } : {}) };
          return { ...p, plan, teeth };
        }),
      };
    }
    case 'REVIEW_LAB':
      return { ...state, labs: state.labs.map((l) => (l.id === action.id ? { ...l, status: 'Revisado' } : l)) };
    default:
      return state;
  }
}

// ---------- Contexto ----------
// Forma del valor: { state, dispatch, me, myDoctor, doctorById, base, mode, can, loadRecord }
export const StoreContext = createContext(null);
export const useStore = () => useContext(StoreContext);

const demoInitial = ({ data: d }) => ({
  ...d,
  patients: d.patients.map((p) => ({ ...p, clinicalLoaded: true })),
  upcoming: d.upcoming.map((a) => ({ ...a, day: addDays(todayISO(), a.offset || 1) })),
});

// Roles que se pueden probar en la demo, para mostrar qué ve cada uno
export const DEMO_ROLES = {
  profesional: { label: 'Profesional', can: { clinical: true, admin: false, billing: true } },
  recepcion: { label: 'Recepción', can: { clinical: false, admin: false, billing: true } },
};

export function DemoStoreProvider({ children, variant = 'medical' }) {
  useRealClock(false); // la demo siempre usa el reloj fijo
  const v = VARIANTS[variant];
  const KEY = v.key;
  const [role, setRole] = useState(() => { try { return sessionStorage.getItem(`${KEY}-role`) || 'profesional'; } catch { return 'profesional'; } });
  const [state, dispatch] = useReducer(reducer, null, () => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) {
        const st = JSON.parse(saved);
        if (st.upcomingFor === todayISO()) return st;
      }
    } catch { /* sin almacenamiento disponible */ }
    return { ...demoInitial(v), upcomingFor: todayISO() };
  });
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignorar */ }
  }, [state, KEY]);
  useEffect(() => { try { sessionStorage.setItem(`${KEY}-role`, role); } catch { /* ignorar */ } }, [role, KEY]);
  const myDoctor = state.doctors.find((d) => d.id === v.doctorId);
  const value = {
    state, dispatch, mode: 'demo', base: v.base,
    me: role === 'recepcion' ? { name: 'Paula Giménez', initials: 'PG', subtitle: 'Recepción' } : { name: myDoctor.name, initials: myDoctor.initials, subtitle: myDoctor.specialty },
    myDoctor,
    doctorById: (id) => state.doctors.find((d) => d.id === id),
    can: DEMO_ROLES[role].can,
    role, setRole,
    reset: () => { try { localStorage.removeItem(KEY); } catch { /* ignorar */ } dispatch({ type: 'LOAD', data: { ...demoInitial(v), upcomingFor: todayISO() } }); },
    loadRecord: async () => {},
    loadDay: async () => {},
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

// ---------- Utilidades de presentación ----------
export function ageOf(birth) {
  if (!birth) return { n: null, label: '—', long: 'Sin fecha de nac.' };
  const b = new Date(`${birth}T12:00:00`);
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  months = Math.max(0, months);
  return months < 24
    ? { n: months, label: `${months} m`, long: `${months} meses` }
    : { n: Math.floor(months / 12), label: `${Math.floor(months / 12)} a`, long: `${Math.floor(months / 12)} años` };
}

export const isChild = (p) => !!p.birth && (ageOf(p.birth).n < 14 || ageOf(p.birth).label.endsWith('m'));

export const initials = (name) => name.replace(/^(Dra?\.)\s*/, '').split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// "Dra. Sofía Benítez" -> "Dra. Sofía"; "Carla Gómez" -> "Carla"
export const greetName = (name) => {
  const w = name.trim().split(/\s+/);
  return /^dra?\.?$/i.test(w[0]) ? w.slice(0, 2).join(' ') : w[0];
};

export const fmtDate = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-AR', opts);

export const todayLabel = () =>
  new Date().toLocaleDateString('es-AR', { timeZone: realClock ? clockTz : undefined, weekday: 'short', day: 'numeric', month: 'short' });

export const money = (n) => n.toLocaleString('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
