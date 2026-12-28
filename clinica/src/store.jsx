import { createContext, useContext, useEffect, useReducer } from 'react';
import { APPOINTMENTS, CLINIC, CURRENT_DOCTOR_ID, DOCTORS, LAB_ORDERS, NOTES, PATIENTS, PRESCRIPTIONS, UPCOMING } from './data/seed.js';

const KEY = 'alivia-demo-v3';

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
        appointments: upd(action.id, (a) => ({ ...a, status: 'waiting', checkIn: nowTime(), ticket: a.ticket || nextTicket(state, a.doctorId) })),
      };
    case 'SET_STATUS':
      return { ...state, appointments: upd(action.id, (a) => ({ ...a, status: action.status })) };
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

const demoInitial = () => ({
  clinic: CLINIC,
  doctors: DOCTORS,
  patients: PATIENTS.map((p) => ({ ...p, clinicalLoaded: true })),
  appointments: APPOINTMENTS,
  upcoming: UPCOMING.map((a) => ({ ...a, day: addDays(todayISO(), 1) })),
  notes: NOTES,
  prescriptions: PRESCRIPTIONS,
  labs: LAB_ORDERS,
});

export function DemoStoreProvider({ children }) {
  useRealClock(false); // la demo siempre usa el reloj fijo
  const [state, dispatch] = useReducer(reducer, null, () => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) {
        const st = JSON.parse(saved);
        if (st.upcomingFor === todayISO()) return st;
      }
    } catch { /* sin almacenamiento disponible */ }
    return { ...demoInitial(), upcomingFor: todayISO() };
  });
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignorar */ }
  }, [state]);
  const myDoctor = state.doctors.find((d) => d.id === CURRENT_DOCTOR_ID);
  const value = {
    state, dispatch, mode: 'demo', base: '/demo',
    me: { name: myDoctor.name, initials: myDoctor.initials, subtitle: myDoctor.specialty },
    myDoctor,
    doctorById: (id) => state.doctors.find((d) => d.id === id),
    can: { clinical: true, admin: false, billing: true },
    loadRecord: async () => {},
    loadDay: async () => {},
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

// ---------- Utilidades de presentación ----------
export function ageOf(birth) {
  const b = new Date(`${birth}T12:00:00`);
  const now = new Date();
  let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
  if (now.getDate() < b.getDate()) months -= 1;
  months = Math.max(0, months);
  return months < 24
    ? { n: months, label: `${months} m`, long: `${months} meses` }
    : { n: Math.floor(months / 12), label: `${Math.floor(months / 12)} a`, long: `${Math.floor(months / 12)} años` };
}

export const isChild = (p) => ageOf(p.birth).n < 14 || ageOf(p.birth).label.endsWith('m');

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
