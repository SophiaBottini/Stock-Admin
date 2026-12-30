import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { planStatus } from './lib/plans.js';
import { errorMessage, supabase } from './lib/supabase.js';
import { useAuth } from './auth.jsx';
import { initials, reducer, StoreContext, useRealClock } from './store.jsx';

const IDLE_LIMIT_MS = 30 * 60 * 1000; // cierra la sesión tras 30 minutos sin uso

const todayIn = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
const hhmm = (t) => (t ? t.slice(0, 5) : null);
const stamp = (iso, tz) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  const time = d.toLocaleTimeString('es-AR', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  return day === todayIn(tz) ? `Hoy ${time}` : `${d.toLocaleDateString('es-AR', { timeZone: tz, day: 'numeric', month: 'short' })} ${time}`;
};

const mapDoctor = (r) => ({ id: r.id, name: r.name, initials: initials(r.name), specialty: r.specialty, room: r.room, color: r.color, prefix: r.prefix });
const mapPatient = (r) => ({
  id: r.id, name: r.name, sex: r.sex, birth: r.birth, insurance: r.insurance, phone: r.phone, mrn: r.mrn,
  dni: r.dni || '', email: r.email || '',
  coverage: r.coverage && r.coverage.name ? r.coverage : { name: (r.insurance || 'Particular').replace(/ \d+$/, ''), plan: '', member: '' },
  remindersOff: !!r.reminders_off,
  blood: null, conditions: [], allergies: [], meds: [], vitals: null, hba1c: [], labs: [], lastVisit: null, clinicalLoaded: false,
  teeth: {}, plan: [], studies: [], perios: [],
});
// Datos de la ficha que se cargan al abrirla: una recarga de la lista de pacientes no los pisa
const CLINICAL_KEYS = ['clinicalLoaded', 'blood', 'conditions', 'allergies', 'meds', 'vitals', 'hba1c', 'labs', 'lastVisit', 'history', 'teeth', 'plan', 'studies', 'perios'];
const keepClinical = (fresh, old) => (old?.clinicalLoaded ? { ...fresh, ...Object.fromEntries(CLINICAL_KEYS.map((k) => [k, old[k]])) } : fresh);
const mapStudy = (r) => ({
  id: r.id, type: r.kind, date: r.day, tooth: r.tooth, note: r.note, name: r.name, mime: r.mime, size: r.size, fileKey: r.path, by: r.created_by_name || '',
});
const patientRow = (p) => ({
  name: p.name, sex: p.sex || 'X', birth: p.birth || null, insurance: p.insurance || 'Particular', phone: p.phone === '—' ? '' : (p.phone || ''),
  dni: p.dni || null, email: p.email || null, coverage: p.coverage || {},
});
const mapAppt = (r) => ({
  id: r.id, day: r.day, doctorId: r.professional_id, patientId: r.patient_id, start: hhmm(r.start_time), end: hhmm(r.end_time),
  reason: r.reason, status: r.status, mode: r.mode, checkIn: hhmm(r.check_in), ticket: r.ticket,
  reminder: r.reminder, reminderError: r.reminder_error, confirmation: r.confirmation, auth: r.auth || undefined,
});
const mapClinic = (c) => ({
  id: c.id, name: c.name, city: c.city, address: c.address || '', phone: c.phone || '',
  remindersAuto: !!c.reminders_auto, reminderHours: c.reminder_hours || 24, reminderText: c.reminder_text || '',
  specialty: c.specialty || 'medicina',
  planStatus: planStatus(c.plan, c.active_until),
  bookingBot: false, // el bot real atiende en el WhatsApp de la clínica; el simulador es solo para la demo
});

const EMPTY = { clinic: null, doctors: [], patients: [], appointments: [], upcoming: [], notes: {}, prescriptions: [], labs: [] };

export function RemoteStoreProvider({ children }) {
  const { membership, user, signOut } = useAuth();
  const clinic = membership.clinics;
  const tz = clinic.timezone;
  const clinicId = clinic.id;
  const clinical = membership.role === 'medico';
  const [state, localRaw] = useReducer(reducer, { ...EMPTY, clinic: mapClinic(clinic), nomenclador: clinic.nomenclador || {} });
  // Copia del estado al día después de cada cambio (también las cargas), para mandar al servidor la ficha completa
  const latest = useRef(state);
  const local = useCallback((a) => { latest.current = reducer(latest.current, a); localRaw(a); }, []);
  const viewDay = useRef(null); // día que está mirando la pantalla Recordatorios
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [, tick] = useState(0);
  const queue = useRef(Promise.resolve());

  useRealClock(true, tz); // antes del primer render, para que la hora ya sea la de la clínica
  useEffect(() => () => useRealClock(false), []);

  // ---------- Lecturas ----------
  const loadAppointments = useCallback(async () => {
    const { data, error: e } = await supabase.from('appointments').select('*')
      .eq('clinic_id', clinicId).eq('day', todayIn(tz)).neq('status', 'cancelled');
    if (e) throw e;
    local({ type: 'LOAD', data: { appointments: data.map(mapAppt) } });
  }, [clinicId, tz]);

  // Turnos de un día cualquiera (para Recordatorios), incluidos los cancelados
  const loadDay = useCallback(async (day) => {
    viewDay.current = day || null;
    if (!day) return;
    const { data, error: e } = await supabase.from('appointments').select('*')
      .eq('clinic_id', clinicId).eq('day', day).neq('mode', 'break').order('start_time');
    if (e) throw e;
    if (viewDay.current === day) local({ type: 'LOAD', data: { upcoming: data.map(mapAppt) } });
  }, [clinicId]);

  const loadAll = useCallback(async () => {
    const reqs = [
      supabase.from('professionals').select('*').eq('clinic_id', clinicId).eq('active', true).order('created_at'),
      supabase.from('patients').select('*').eq('clinic_id', clinicId).order('name'),
    ];
    if (clinical) {
      reqs.push(supabase.from('prescriptions').select('*').eq('clinic_id', clinicId).order('created_at', { ascending: false }).limit(200));
      reqs.push(supabase.from('lab_orders').select('*').eq('clinic_id', clinicId).order('created_at', { ascending: false }).limit(200));
    }
    const [pros, pats, rx, labs] = await Promise.all(reqs);
    for (const r of [pros, pats, rx, labs]) if (r?.error) throw r.error;
    local({
      type: 'LOAD',
      data: {
        doctors: pros.data.map(mapDoctor),
        patients: pats.data.map((r) => keepClinical(mapPatient(r), latest.current.patients.find((x) => x.id === r.id))),
        prescriptions: (rx?.data || []).map((r) => ({ id: r.id, patientId: r.patient_id, doctorId: r.professional_id, drug: r.drug, dose: r.dose, status: r.status, date: stamp(r.created_at, tz) })),
        labs: (labs?.data || []).map((l) => ({ id: l.id, patientId: l.patient_id, test: l.test, status: l.status, flag: l.flag, date: stamp(l.created_at, tz) })),
      },
    });
    await loadAppointments();
  }, [clinicId, clinical, tz, loadAppointments]);

  useEffect(() => {
    loadAll().then(() => setReady(true)).catch((e) => { setError(errorMessage(e)); setReady(true); });
  }, [loadAll]);

  // Cambios en vivo de la agenda (otra computadora registra una llegada, etc.) y respaldo cada 30 s
  useEffect(() => {
    const ch = supabase.channel(`turnos-${clinicId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `clinic_id=eq.${clinicId}` }, () => {
        loadAppointments().catch(() => {});
        if (viewDay.current) loadDay(viewDay.current).catch(() => {});
      })
      .subscribe();
    const poll = setInterval(() => {
      loadAppointments().catch(() => {});
      if (viewDay.current) loadDay(viewDay.current).catch(() => {});
      tick((n) => n + 1);
    }, 30000);
    return () => { supabase.removeChannel(ch); clearInterval(poll); };
  }, [clinicId, loadAppointments, loadDay]);

  // Cierre de sesión por inactividad
  useEffect(() => {
    let t;
    const reset = () => { clearTimeout(t); t = setTimeout(() => signOut(), IDLE_LIMIT_MS); };
    const evs = ['pointerdown', 'keydown', 'scroll'];
    evs.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { clearTimeout(t); evs.forEach((e) => window.removeEventListener(e, reset)); };
  }, [signOut]);

  // ---------- Escrituras: se aplican al instante en pantalla y después en el servidor ----------
  const myDoctorId = membership.professional_id;
  const server = useCallback(async (a) => {
    const must = ({ error: e }) => { if (e) throw e; };
    switch (a.type) {
      case 'ADD_PATIENT': {
        const p = a.patient;
        const { data, error: e } = await supabase.from('patients')
          .insert({ id: p.id, clinic_id: clinicId, ...patientRow(p) })
          .select().single();
        if (e) throw e;
        local({ type: 'MERGE_PATIENT', id: p.id, data: { mrn: data.mrn } });
        return;
      }
      case 'IMPORT_PATIENTS':
      case 'IMPORT_APPOINTMENTS': {
        // De a 200 por vez; si un lote falla, se informa y se sigue con el resto
        const row = (p) => ({ id: p.id, clinic_id: clinicId, ...patientRow(p) });
        for (let i = 0; i < a.patients.length; i += 200) must(await supabase.from('patients').insert(a.patients.slice(i, i + 200).map(row)));
        const failed = [];
        for (const x of a.appts || []) {
          const { error: e } = await supabase.from('appointments').insert({
            id: x.id, clinic_id: clinicId, professional_id: x.doctorId, patient_id: x.patientId, day: x.day,
            start_time: x.start, end_time: x.end, reason: x.reason, mode: 'presencial', created_by: user.id,
          });
          if (e) failed.push(x);
        }
        await loadAll();
        if (failed.length) throw new Error(`${failed.length} turnos no se pudieron importar porque se superponen con otros.`);
        return undefined;
      }
      case 'ADD_APPOINTMENT': {
        const x = a.appt;
        must(await supabase.from('appointments').insert({
          id: x.id, clinic_id: clinicId, professional_id: x.doctorId, patient_id: x.patientId, day: x.day || todayIn(tz),
          start_time: x.start, end_time: x.end, reason: x.reason, mode: x.mode, created_by: user.id,
        }));
        if (x.day && x.day !== todayIn(tz)) return viewDay.current === x.day ? loadDay(x.day) : undefined;
        return loadAppointments();
      }
      case 'CHECK_IN':
        must(await supabase.rpc('check_in', { appt: a.id }));
        if (a.auth) must(await supabase.from('appointments').update({ auth: a.auth }).eq('id', a.id));
        return loadAppointments();
      // Ficha odontológica: se guarda completa (odontograma + plan) en cada cambio
      case 'SET_PERIO': {
        if (!latest.current.patients.find((x) => x.id === a.patientId)?.clinicalLoaded) throw new Error('La ficha todavía se estaba cargando. Volvé a hacer el cambio.');
        must(await supabase.rpc('save_perio', { pid: a.patientId, perios: a.perios }));
        return undefined;
      }
      case 'SET_TOOTH': case 'ADD_TREATMENT': case 'SET_TREATMENT': case 'REMOVE_TREATMENT': {
        const p = latest.current.patients.find((x) => x.id === a.patientId);
        if (!p?.clinicalLoaded) throw new Error('La ficha todavía se estaba cargando. Volvé a hacer el cambio.');
        must(await supabase.rpc('save_dental', { pid: p.id, teeth: p.teeth || {}, plan: p.plan || [] }));
        return undefined;
      }
      case 'ADD_STUDY': {
        const x = a.study;
        must(await supabase.from('studies').insert({
          id: x.id, clinic_id: clinicId, patient_id: a.patientId, kind: x.type, day: x.date, tooth: x.tooth ? String(x.tooth) : null, note: x.note || '',
          name: x.name, mime: x.mime, size: x.size, path: x.fileKey, created_by: user.id, created_by_name: x.by || '',
        }));
        return undefined;
      }
      case 'REMOVE_STUDY':
        must(await supabase.from('studies').delete().eq('id', a.id));
        return undefined;
      case 'SET_NOMENCLADOR':
        must(await supabase.rpc('set_nomenclador', { p_clinic: clinicId, p_coverage: a.coverage, p_items: a.items }));
        return undefined;
      case 'SET_STATUS':
        must(await supabase.from('appointments').update({ status: a.status }).eq('id', a.id));
        return undefined;
      case 'UPDATE_APPOINTMENT': {
        const d = a.data;
        const row = {};
        if (d.day) row.day = d.day;
        if (d.start) row.start_time = d.start;
        if (d.end) row.end_time = d.end;
        if (d.doctorId) row.professional_id = d.doctorId;
        if (d.reason !== undefined) row.reason = d.reason;
        if (d.mode) row.mode = d.mode;
        if (d.status) row.status = d.status;
        must(await supabase.from('appointments').update(row).eq('id', a.id));
        if (d.day && viewDay.current === d.day) loadDay(d.day);
        return loadAppointments();
      }
      case 'CALL_NEXT':
        must(await supabase.rpc('call_next', { prof: a.doctorId }));
        return loadAppointments();
      case 'SAVE_NOTE': {
        const n = a.note;
        must(await supabase.rpc('save_note', { pid: a.patientId, s: n.s, o: n.o, a: n.a, p: n.p, tags: n.tags || [] }));
        return undefined;
      }
      case 'SAVE_CLINICAL':
        must(await supabase.rpc('save_clinical', { pid: a.patientId, data: a.data }));
        return undefined;
      case 'ADD_PRESCRIPTION': {
        const r = a.rx;
        must(await supabase.from('prescriptions').insert({
          id: r.id, clinic_id: clinicId, patient_id: r.patientId, professional_id: myDoctorId, drug: r.drug, dose: r.dose, created_by: user.id,
        }));
        return undefined;
      }
      case 'SET_RX_STATUS':
        must(await supabase.from('prescriptions').update({ status: a.status }).eq('id', a.id));
        return undefined;
      case 'SET_REMINDER':
        must(await supabase.rpc('mark_reminder_manual', { appt: a.id, body: a.body || '' }));
        return undefined;
      case 'SET_CONFIRMATION':
        must(await supabase.rpc('set_confirmation', { appt: a.id, value: a.value }));
        return loadAppointments();
      case 'UPDATE_PATIENT': {
        const d = a.data;
        if ('remindersOff' in d) must(await supabase.rpc('set_reminders_off', { pid: a.id, off: d.remindersOff }));
        if ('name' in d || 'phone' in d || 'coverage' in d) {
          const p = latest.current.patients.find((x) => x.id === a.id);
          if (p) { const { name, sex, birth, insurance, phone, dni, email, coverage } = patientRow(p); must(await supabase.from('patients').update({ name, sex, birth, insurance, phone, dni, email, coverage }).eq('id', a.id)); }
        }
        return undefined;
      }
      case 'SAVE_CLINIC': {
        const d = a.data;
        must(await supabase.from('clinics').update({
          address: d.address, phone: d.phone, reminders_auto: d.remindersAuto, reminder_hours: d.reminderHours, reminder_text: d.reminderText,
        }).eq('id', clinicId));
        return undefined;
      }
      case 'REVIEW_LAB':
        must(await supabase.from('lab_orders').update({ status: 'Revisado' }).eq('id', a.id));
        return undefined;
      default:
        return undefined;
    }
  }, [clinicId, tz, user.id, myDoctorId, loadAppointments, loadAll]);

  const dispatch = useCallback((a) => {
    local(a);
    queue.current = queue.current.then(() => server(a)).catch(async (e) => {
      setError(errorMessage(e));
      await loadAll().catch(() => {});
    });
    return queue.current;
  }, [server, loadAll]);

  // Historia clínica: se pide al abrirla (y queda registrado quién la abrió)
  const loadRecord = useCallback(async (pid) => {
    if (!clinical) return;
    const { data, error: e } = await supabase.rpc('get_patient_record', { pid });
    if (e) { setError(errorMessage(e)); return; }
    const c = data.clinical || {};
    local({
      type: 'MERGE_PATIENT', id: pid,
      data: {
        clinicalLoaded: true, blood: c.blood || null, conditions: c.conditions || [], allergies: c.allergies || [], meds: c.meds || [],
        vitals: c.vitals || null, hba1c: c.hba1c || [], labs: c.labs || [], lastVisit: c.last_visit || null, history: data.history || [],
        teeth: c.teeth || {}, plan: c.plan || [], perios: c.perios || [],
      },
    });
    const st = await supabase.from('studies').select('*').eq('patient_id', pid).order('day', { ascending: false });
    if (!st.error) local({ type: 'MERGE_PATIENT', id: pid, data: { studies: st.data.map(mapStudy) } });
    if (data.note) local({ type: 'SAVE_NOTE', patientId: pid, note: data.note });
  }, [clinical]);

  // Archivos de estudios: bucket privado «estudios», en una carpeta por clínica y paciente
  const files = useMemo(() => ({
    put: async (key, blob, patientId) => {
      const path = `${clinicId}/${patientId}/${key}`;
      const { error: e } = await supabase.storage.from('estudios').upload(path, blob, { contentType: blob.type || 'application/octet-stream' });
      if (e) throw e;
      return path;
    },
    get: async (path) => { const { data, error: e } = await supabase.storage.from('estudios').download(path); if (e) throw e; return data; },
    del: async (path) => { await supabase.storage.from('estudios').remove([path]); },
  }), [clinicId]);

  // Liquidación: prestaciones realizadas en un mes de todos los pacientes (también para administración)
  const loadDone = useCallback(async (from, to) => {
    const { data, error: e } = await supabase.rpc('done_treatments', { p_clinic: clinicId, p_from: from, p_to: to });
    if (e) { setError(errorMessage(e)); return; }
    const byPatient = {};
    for (const r of data) (byPatient[r.patient_id] ||= []).push(r.item);
    local({ type: 'LOAD', data: { doneByPatient: byPatient } });
  }, [clinicId, local]);

  const myDoctor = state.doctors.find((d) => d.id === myDoctorId) || null;
  const name = membership.full_name || user.email;
  const roleLabel = { medico: myDoctor?.specialty || 'Médico', recepcion: 'Recepción', administracion: 'Administración' }[membership.role];
  const value = useMemo(() => ({
    state, dispatch, mode: 'app', base: '/app',
    me: { name, initials: initials(name), subtitle: roleLabel, email: user.email },
    myDoctor,
    doctorById: (id) => state.doctors.find((d) => d.id === id),
    can: { clinical, admin: membership.is_admin, billing: true },
    loadRecord, loadDay, error, clearError: () => setError(''), reload: loadAll, ready, files, loadDone,
  }), [files, loadDone, state, dispatch, name, roleLabel, user.email, myDoctor, clinical, membership.is_admin, loadRecord, loadDay, error, loadAll, ready]);

  if (!ready) return <div className="auth-screen"><div className="spinner" aria-label="Cargando" /></div>;
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
