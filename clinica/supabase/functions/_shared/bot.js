// Bot de WhatsApp que da turnos. Sin dependencias: lo usan la demo (navegador) y la Edge Function (Deno).
//
// Cada mensaje del paciente entra por step(): recibe la sesión guardada y lo que escribió o tocó,
// y devuelve la sesión nueva y los mensajes para responder. Los datos (pacientes, agenda) los
// resuelve un "adaptador" distinto en la demo y en el servidor, con estas funciones:
//
//   now()                                  → { day: 'AAAA-MM-DD', time: 'HH:MM' } en la zona de la clínica
//   findPatient({ phone, dni })            → { id, name, insurance } | null
//   createPatient({ name, dni, birth, insurance, phone }) → { id, name, insurance }
//   busy(doctorId, day)                    → [{ start: 'HH:MM', end: 'HH:MM' }]   (turnos, bloqueos y almuerzo)
//   book({ patientId, doctorId, day, start, end, reason }) → { id } | { taken: true }
//   upcoming(patientId)                    → [{ id, day, start, doctorId, reason }]
//   cancel(appointmentId)                  → true
//   handoff({ phone, name, text })         → avisa a recepción que alguien quiere hablar con una persona
//
// Mensajes de salida: { text, buttons?: [{ id, title }] (hasta 3), list?: { button, rows: [{ id, title, description }] } (hasta 10) }

export const BOT_DEFAULTS = {
  days: [1, 2, 3, 4, 5], // 0 = domingo … 6 = sábado
  open: '09:00',
  close: '20:00',
  lunch: ['13:00', '14:00'],
  step: 30, // cada cuántos minutos se ofrece un horario
  leadMinutes: 120, // no ofrecer turnos que empiecen en menos de 2 horas
  horizonDays: 21,
  sessionMinutes: 30, // pasado este tiempo sin mensajes, la charla empieza de cero
  humanHours: 4, // después de "hablar con recepción", el bot se calla este tiempo
};

// Qué se puede reservar por el bot y cuánto dura (minutos). specialty: solo profesionales con esa especialidad.
export const DENTAL_BOT_SERVICES = [
  { id: 'consulta', name: 'Consulta', minutes: 30 },
  { id: 'limpieza', name: 'Limpieza', minutes: 45 },
  { id: 'obturacion', name: 'Arreglo (caries)', minutes: 45 },
  { id: 'ortodoncia', name: 'Control de ortodoncia', minutes: 30, specialty: 'Ortodoncia' },
  { id: 'urgencia', name: 'Dolor o urgencia', minutes: 30, urgent: true },
  { id: 'blanqueamiento', name: 'Blanqueamiento', minutes: 60 },
];
export const MEDICAL_BOT_SERVICES = [
  { id: 'consulta', name: 'Consulta', minutes: 30 },
  { id: 'control', name: 'Control', minutes: 20 },
  { id: 'resultados', name: 'Ver resultados', minutes: 20 },
  { id: 'certificado', name: 'Certificado o apto', minutes: 20 },
];

const WD = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const WD_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const addDays = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const dm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export const slotTitle = (day, start) => `${WD_SHORT[weekday(day)]} ${dm(day)} · ${start}`;
const longDay = (day, today) => (day === today ? 'hoy' : day === addDays(today, 1) ? 'mañana' : `el ${WD[weekday(day)]} ${dm(day)}`);
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\s/.-]/g, ' ').replace(/\s+/g, ' ').trim();
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || '';
const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));

// ---------- Horarios libres ----------
// Devuelve los primeros `limit` horarios libres desde `fromDay`, para un profesional o para cualquiera.
export async function freeSlots({ cfg, doctors, adapter, minutes, doctorId, fromDay, limit = 8, perDay = 3 }) {
  const now = await adapter.now();
  const docs = doctorId ? doctors.filter((d) => d.id === doctorId) : doctors;
  const out = [];
  const start = fromDay && fromDay > now.day ? fromDay : now.day;
  for (let i = 0; i <= cfg.horizonDays && out.length < limit; i += 1) {
    const day = addDays(start, i);
    if (!cfg.days.includes(weekday(day))) continue;
    const earliest = day === now.day ? toMin(now.time) + cfg.leadMinutes : 0;
    const dayOut = [];
    for (const d of docs) {
      const busy = [...(await adapter.busy(d.id, day))];
      if (cfg.lunch) busy.push({ start: cfg.lunch[0], end: cfg.lunch[1] });
      for (let m = toMin(cfg.open); m + minutes <= toMin(cfg.close); m += cfg.step) {
        if (m < earliest) continue;
        if (busy.some((b) => toMin(b.start) < m + minutes && m < toMin(b.end))) continue;
        dayOut.push({ day, start: toTime(m), end: toTime(m + minutes), doctorId: d.id });
      }
    }
    // Ordenado por hora; sin repetir el mismo horario con dos profesionales; algunos por día para dar variedad
    dayOut.sort((a, b) => toMin(a.start) - toMin(b.start));
    const seen = new Set();
    const picked = [];
    for (const s of dayOut) {
      if (seen.has(s.start)) continue;
      seen.add(s.start);
      picked.push(s);
      if (picked.length >= perDay) break;
    }
    out.push(...picked.slice(0, limit - out.length));
  }
  return out;
}

// ---------- Interpretación del texto libre ----------
export function intent(text) {
  const t = plain(text);
  if (!t) return null;
  if (/^(menu|inicio|empezar|volver)\b/.test(t)) return 'menu';
  if (/(recepcion|secretari|humano|persona|hablar con|operador|llamen|llamar)/.test(t)) return 'human';
  if (/(cancel|anular|no voy|no puedo ir|cambiar|reprogram|mover el turno|pasar el turno)/.test(t)) return 'cancel';
  if (/(mis turnos|tengo turno|cuando es mi turno|a que hora es mi turno|mi turno)/.test(t)) return 'mine';
  if (/(dolor|urgen|me duele|se me rompio|hinchad|sangr)/.test(t)) return 'urgent';
  if (/(turno|reservar|sacar|agendar|cita|atender|atienden|disponib|lugar)/.test(t)) return 'book';
  if (/(horario|direccion|donde|ubicacion|como llego|abren|cierran|queda)/.test(t)) return 'info';
  if (/(obra social|obras sociales|prepaga|osde|swiss|galeno|medife|sancor|omint|pami|ioma|cobertura|particular)/.test(t)) return 'coverage';
  if (/(precio|cuanto sale|cuanto cuesta|valor|costo)/.test(t)) return 'price';
  if (/^(hola|buenas|buen dia|buenas tardes|buenas noches|hi|holis)\b/.test(t)) return 'menu';
  if (/^(gracias|muchas gracias|ok|dale|listo|genial|perfecto|buenisimo)\b/.test(t)) return 'thanks';
  return null;
}

// "15/03/1988", "15-3-88", "15 3 1988" → "1988-03-15"
export function parseBirth(text, today) {
  const m = plain(text).match(/(\d{1,2})[\s/.-]+(\d{1,2})[\s/.-]+(\d{2,4})/);
  if (!m) return null;
  let [, d, mo, y] = m.map(Number);
  if (y < 100) y += y > Number(today.slice(2, 4)) ? 1900 : 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900) return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (new Date(`${iso}T12:00:00Z`).getUTCDate() !== d || iso > today) return null;
  return iso;
}

// ---------- Conversación ----------
export function createBot({ clinic, doctors, services, coverages = [], config = {}, adapter }) {
  const cfg = { ...BOT_DEFAULTS, ...config };
  const docById = (id) => doctors.find((d) => d.id === id);
  const svcById = (id) => services.find((s) => s.id === id);
  const hoursText = () => {
    const ds = cfg.days.slice().sort();
    const range = ds.length > 1 && ds[ds.length - 1] - ds[0] === ds.length - 1 ? `de ${WD[ds[0]]} a ${WD[ds[ds.length - 1]]}` : ds.map((d) => WD[d]).join(', ');
    return `Atendemos ${range} de ${cfg.open} a ${cfg.close}.`;
  };

  const MENU = (name) => ({
    text: `¡Hola${name ? ` ${firstName(name)}` : ''}! Soy el asistente de ${clinic.name}. ¿En qué te puedo ayudar?`,
    list: {
      button: 'Ver opciones',
      rows: [
        { id: 'm:book', title: 'Pedir un turno', description: 'Elegís el día y el horario' },
        { id: 'm:mine', title: 'Mis turnos', description: 'Ver los turnos que tenés' },
        { id: 'm:cancel', title: 'Cancelar o cambiar', description: 'Si no podés venir' },
        { id: 'm:info', title: 'Horarios y dirección' },
        { id: 'm:coverage', title: 'Obras sociales' },
        { id: 'm:human', title: 'Hablar con recepción' },
      ],
    },
  });
  const footer = { buttons: [{ id: 'm:book', title: 'Pedir un turno' }, { id: 'm:menu', title: 'Volver al menú' }] };

  async function servicesMsg() {
    return {
      text: '¿Para qué es el turno?',
      list: { button: 'Elegir', rows: services.slice(0, 10).map((s) => ({ id: `s:${s.id}`, title: cut(s.name, 24), description: `${s.minutes} minutos` })) },
    };
  }

  function doctorsFor(svc) {
    return svc?.specialty ? doctors.filter((d) => d.specialty === svc.specialty) : doctors;
  }

  async function slotsMsg(s, fromDay) {
    const svc = svcById(s.data.service);
    const docs = doctorsFor(svc);
    const slots = await freeSlots({ cfg, doctors: docs, adapter, minutes: svc.minutes, doctorId: s.data.doctorId, fromDay, limit: svc.urgent ? 6 : 8, perDay: svc.urgent ? 6 : 3 });
    if (!slots.length) {
      return { session: { ...s, state: 'idle' }, msgs: [{ text: `No encontré horarios libres en las próximas semanas. Te paso con recepción para buscarte un lugar.` }, ...(await humanMsg(s))] };
    }
    const now = await adapter.now();
    const last = slots[slots.length - 1].day;
    const rows = slots.map((x) => ({ id: `t:${x.day}|${x.start}|${x.doctorId}`, title: slotTitle(x.day, x.start), description: cut(docById(x.doctorId)?.name || '', 72) }));
    rows.push({ id: `more:${addDays(last, 1)}`, title: 'Ver más adelante', description: `Desde el ${WD[weekday(addDays(last, 1))]} ${dm(addDays(last, 1))}` });
    const who = s.data.doctorId ? ` con ${docById(s.data.doctorId)?.name}` : '';
    const intro = svc.urgent
      ? `Lamento que estés con dolor. Estos son los primeros horarios libres${who}. Si es muy fuerte, llamanos${clinic.phone ? ` al ${clinic.phone}` : ''} y te hacemos un lugar.`
      : `Estos son los próximos horarios para ${svc.name.toLowerCase()}${who}${fromDay && fromDay > now.day ? '' : ''}. Elegí el que te quede mejor:`;
    return { session: { ...s, state: 'slot' }, msgs: [{ text: intro, list: { button: 'Ver horarios', rows } }] };
  }

  async function humanMsg(s, text = '') {
    await adapter.handoff({ phone: s.phone, name: s.data.patientName || '', text });
    const until = new Date(Date.now() + cfg.humanHours * 3600e3).toISOString();
    return [{ text: `Listo, le avisé a recepción y te van a responder por acá en el horario de atención. ${hoursText()}${clinic.phone ? ` Si es urgente, llamá al ${clinic.phone}.` : ''}\n\nCuando quieras volver al asistente, escribí *menú*.` }, { _human: until }];
  }

  async function confirmMsg(s) {
    const d = s.data;
    const svc = svcById(d.service);
    const now = await adapter.now();
    return {
      text: `Revisá tu turno:\n\n*${svc.name}*\n${longDay(d.day, now.day).replace(/^el /, '')[0].toUpperCase() + longDay(d.day, now.day).replace(/^el /, '').slice(1)} a las ${d.start}\n${docById(d.doctorId)?.name}\n${d.patientName}${d.insurance ? ` · ${d.insurance}` : ''}\n\n¿Lo confirmo?`,
      buttons: [{ id: 'c:yes', title: 'Confirmar' }, { id: 'c:other', title: 'Otro horario' }, { id: 'm:menu', title: 'Cancelar' }],
    };
  }

  async function afterSlot(s) {
    // ¿Ya lo conocemos por el celular?
    const p = s.data.patientId ? { id: s.data.patientId, name: s.data.patientName, insurance: s.data.insurance } : await adapter.findPatient({ phone: s.phone });
    if (p) {
      const next = { ...s, state: 'confirm', data: { ...s.data, patientId: p.id, patientName: p.name, insurance: p.insurance } };
      return { session: next, msgs: [await confirmMsg(next)] };
    }
    return { session: { ...s, state: 'ask_name' }, msgs: [{ text: 'Para reservarlo necesito unos datos. ¿Cuál es tu *nombre y apellido*?' }] };
  }

  async function coverageAsk(s) {
    const rows = coverages.slice(0, 9).map((c) => ({ id: `o:${c}`, title: cut(c, 24) }));
    rows.push({ id: 'o:Particular', title: 'Particular (sin cobertura)' });
    return { session: { ...s, state: 'ask_coverage' }, msgs: [{ text: '¿Tenés obra social o prepaga?', list: { button: 'Elegir', rows } }] };
  }

  async function mineMsg(s, forCancel) {
    const p = s.data.patientId ? { id: s.data.patientId } : await adapter.findPatient({ phone: s.phone });
    const list = p ? await adapter.upcoming(p.id) : [];
    const now = await adapter.now();
    if (!list.length) {
      return { session: { ...s, state: 'idle' }, msgs: [{ text: p ? 'No tenés turnos próximos.' : 'No encontré turnos con este número de celular. Si sacaste el turno con otro número, escribinos desde ese.', ...footer }] };
    }
    if (forCancel) {
      return {
        session: { ...s, state: 'cancel_pick', data: { ...s.data, patientId: p.id } },
        msgs: [{ text: '¿Qué turno querés cancelar o cambiar?', list: { button: 'Elegir turno', rows: list.slice(0, 10).map((a) => ({ id: `x:${a.id}`, title: slotTitle(a.day, a.start), description: cut(`${docById(a.doctorId)?.name || ''} · ${a.reason || ''}`, 72) })) } }],
      };
    }
    const lines = list.map((a) => `• ${longDay(a.day, now.day)} a las ${a.start} con ${docById(a.doctorId)?.name || ''}${a.reason ? ` (${a.reason})` : ''}`);
    return { session: { ...s, state: 'idle', data: { ...s.data, patientId: p.id } }, msgs: [{ text: `Tus próximos turnos:\n${lines.join('\n')}`, buttons: [{ id: 'm:cancel', title: 'Cancelar o cambiar' }, { id: 'm:menu', title: 'Volver al menú' }] }] };
  }

  async function startBooking(s, serviceId) {
    const base = { ...s, data: { patientId: s.data.patientId, patientName: s.data.patientName, insurance: s.data.insurance } };
    if (!serviceId) return { session: { ...base, state: 'service' }, msgs: [await servicesMsg()] };
    return chooseService(base, serviceId);
  }

  async function chooseService(s, serviceId) {
    const svc = svcById(serviceId);
    if (!svc) return { session: { ...s, state: 'service' }, msgs: [await servicesMsg()] };
    const next = { ...s, data: { ...s.data, service: svc.id, doctorId: null } };
    const docs = doctorsFor(svc);
    if (svc.urgent || docs.length <= 1) return slotsMsg({ ...next, data: { ...next.data, doctorId: docs.length === 1 ? docs[0].id : null } });
    const rows = docs.slice(0, 9).map((d) => ({ id: `d:${d.id}`, title: cut(d.name, 24), description: cut(d.specialty || '', 72) }));
    rows.unshift({ id: 'd:any', title: 'Me da igual', description: 'El primer horario libre' });
    return { session: { ...next, state: 'doctor' }, msgs: [{ text: '¿Con quién querés atenderte?', list: { button: 'Elegir', rows } }] };
  }

  // Un paso de la conversación
  async function step(session, input) {
    const nowIso = new Date().toISOString();
    let s = session && session.state ? session : { phone: session?.phone, state: 'new', data: {} };
    const stale = s.updatedAt && Date.now() - Date.parse(s.updatedAt) > cfg.sessionMinutes * 60e3;
    if (stale && s.state !== 'new') s = { ...s, state: 'new', data: { patientId: s.data.patientId, patientName: s.data.patientName, insurance: s.data.insurance } };
    const id = input?.id || '';
    const text = input?.text || '';
    const said = intent(text);

    // Charlando con una persona: el bot no interviene hasta que escriban "menú"
    if (s.humanUntil && Date.parse(s.humanUntil) > Date.now() && id !== 'm:menu' && !/\bmenu\b/.test(plain(text))) {
      return { session: { ...s, updatedAt: nowIso }, msgs: [] };
    }
    if (s.humanUntil) s = { ...s, humanUntil: null };

    const r = await route(s, id, text, said);
    const msgs = [];
    let humanUntil = r.session.humanUntil || null;
    for (const m of r.msgs) { if (m._human) humanUntil = m._human; else msgs.push(m); }
    return { session: { ...r.session, humanUntil, updatedAt: nowIso }, msgs };
  }

  async function route(s, id, text, said) {
    // Botones y opciones del menú funcionan en cualquier momento
    if (id === 'm:menu' || (said === 'menu' && !['ask_name', 'ask_dni', 'ask_birth'].includes(s.state))) {
      const p = s.data.patientName ? { name: s.data.patientName } : await adapter.findPatient({ phone: s.phone });
      return { session: { ...s, state: 'idle', data: { patientId: s.data.patientId || p?.id, patientName: s.data.patientName || p?.name, insurance: s.data.insurance || p?.insurance } }, msgs: [MENU(p?.name)] };
    }
    if (id === 'm:book') return startBooking(s);
    if (id === 'm:mine') return mineMsg(s, false);
    if (id === 'm:cancel') return mineMsg(s, true);
    if (id === 'm:info') return { session: { ...s, state: 'idle' }, msgs: [{ text: `${hoursText()}${clinic.address ? `\n📍 ${clinic.address}` : ''}${clinic.phone ? `\n📞 ${clinic.phone}` : ''}`, ...footer }] };
    if (id === 'm:coverage') return { session: { ...s, state: 'idle' }, msgs: [{ text: coverages.length ? `Atendemos: ${coverages.join(', ')} y particulares.\n\nSi tu prepaga pide token, traelo el día del turno (lo sacás en su app).` : 'Atendemos particulares. Para consultar por tu obra social, escribí *recepción*.', ...footer }] };
    if (id === 'm:human') return { session: { ...s, state: 'idle' }, msgs: await humanMsg(s, text) };

    switch (s.state) {
      case 'service':
        if (id.startsWith('s:')) return chooseService(s, id.slice(2));
        break;
      case 'doctor':
        if (id === 'd:any') return slotsMsg({ ...s, data: { ...s.data, doctorId: null } });
        if (id.startsWith('d:') && docById(id.slice(2))) return slotsMsg({ ...s, data: { ...s.data, doctorId: id.slice(2) } });
        break;
      case 'slot':
        if (id.startsWith('more:')) return slotsMsg(s, id.slice(5));
        if (id.startsWith('t:')) {
          const [day, start, doctorId] = id.slice(2).split('|');
          const svc = svcById(s.data.service);
          return afterSlot({ ...s, data: { ...s.data, day, start, end: toTime(toMin(start) + svc.minutes), doctorId } });
        }
        break;
      case 'ask_name': {
        const name = String(text).trim().replace(/\s+/g, ' ');
        if (name.split(' ').length < 2 || name.length < 5 || /\d/.test(name)) return { session: s, msgs: [{ text: 'Escribime tu *nombre y apellido*, por favor. Por ejemplo: María González.' }] };
        const pretty = name.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
        return { session: { ...s, state: 'ask_dni', data: { ...s.data, patientName: pretty } }, msgs: [{ text: `Gracias, ${firstName(pretty)}. ¿Cuál es tu *DNI*? (solo números)` }] };
      }
      case 'ask_dni': {
        const dni = String(text).replace(/\D/g, '');
        if (dni.length < 7 || dni.length > 9) return { session: s, msgs: [{ text: 'El DNI tiene que tener entre 7 y 9 números. Probá de nuevo.' }] };
        const known = await adapter.findPatient({ dni });
        if (known) {
          const next = { ...s, state: 'confirm', data: { ...s.data, dni, patientId: known.id, patientName: known.name, insurance: known.insurance } };
          return { session: next, msgs: [{ text: `¡Ya te teníamos registrado, ${firstName(known.name)}!` }, await confirmMsg(next)] };
        }
        return { session: { ...s, state: 'ask_birth', data: { ...s.data, dni } }, msgs: [{ text: '¿Cuál es tu *fecha de nacimiento*? Por ejemplo: 15/03/1988.' }] };
      }
      case 'ask_birth': {
        const now = await adapter.now();
        const birth = parseBirth(text, now.day);
        if (!birth) return { session: s, msgs: [{ text: 'No la entendí. Escribila así: día/mes/año, por ejemplo 15/03/1988.' }] };
        return coverageAsk({ ...s, data: { ...s.data, birth } });
      }
      case 'ask_coverage': {
        let cov = id.startsWith('o:') ? id.slice(2) : '';
        if (!cov) {
          const t = plain(text);
          cov = coverages.find((c) => t.includes(plain(c))) || (/(particular|no tengo|ninguna|sin obra)/.test(t) ? 'Particular' : '');
        }
        if (!cov) return coverageAsk(s);
        const next = { ...s, state: 'confirm', data: { ...s.data, insurance: cov } };
        return { session: next, msgs: [await confirmMsg(next)] };
      }
      case 'confirm':
        if (id === 'c:other') return slotsMsg(s);
        if (id === 'c:yes' || /^(si|sí|confirm|dale|ok|listo)/.test(plain(text))) {
          const d = s.data;
          let patientId = d.patientId;
          if (!patientId) {
            const p = await adapter.createPatient({ name: d.patientName, dni: d.dni, birth: d.birth, insurance: d.insurance || 'Particular', phone: s.phone });
            patientId = p.id;
          }
          const svc = svcById(d.service);
          const res = await adapter.book({ patientId, doctorId: d.doctorId, day: d.day, start: d.start, end: d.end, reason: svc.name });
          const base = { ...s, data: { ...d, patientId } };
          if (res?.taken) {
            const r = await slotsMsg(base);
            return { session: r.session, msgs: [{ text: 'Uy, ese horario se acaba de ocupar. Te muestro los que siguen libres:' }, ...r.msgs.map((m) => ({ ...m, text: m.text }))] };
          }
          const now = await adapter.now();
          const cov = d.insurance && d.insurance !== 'Particular' ? `\n\nTraé la credencial de ${d.insurance}${/osde|swiss/i.test(d.insurance) ? ' y el token del día (lo sacás en su app)' : ''}.` : '';
          return {
            session: { ...base, state: 'idle', data: { patientId, patientName: d.patientName, insurance: d.insurance } },
            msgs: [{ text: `¡Listo, ${firstName(d.patientName)}! Te esperamos ${longDay(d.day, now.day)} a las ${d.start} con ${docById(d.doctorId)?.name}.${clinic.address ? `\n📍 ${clinic.address}` : ''}${cov}\n\nEl día anterior te mandamos un recordatorio. Si no podés venir, escribinos por acá.`, buttons: [{ id: 'm:mine', title: 'Mis turnos' }, { id: 'm:menu', title: 'Volver al menú' }] }],
          };
        }
        break;
      case 'cancel_pick':
        if (id.startsWith('x:')) {
          const a = (await adapter.upcoming(s.data.patientId)).find((x) => x.id === id.slice(2));
          if (!a) return mineMsg(s, true);
          const now = await adapter.now();
          return { session: { ...s, state: 'cancel_confirm', data: { ...s.data, cancelId: a.id, cancelReason: a.reason, cancelDoctor: a.doctorId } }, msgs: [{ text: `¿Cancelamos tu turno de ${longDay(a.day, now.day)} a las ${a.start} con ${docById(a.doctorId)?.name}?`, buttons: [{ id: 'k:cancel', title: 'Sí, cancelar' }, { id: 'k:move', title: 'Cambiar de día' }, { id: 'm:menu', title: 'No, dejarlo' }] }] };
        }
        break;
      case 'cancel_confirm':
        if (id === 'k:cancel' || id === 'k:move') {
          await adapter.cancel(s.data.cancelId);
          if (id === 'k:move') {
            const svc = services.find((x) => plain(x.name) === plain(s.data.cancelReason)) || services[0];
            // Mismo tratamiento y mismo profesional: directo a los horarios
            const r = await slotsMsg({ ...s, data: { patientId: s.data.patientId, patientName: s.data.patientName, insurance: s.data.insurance, service: svc.id, doctorId: s.data.cancelDoctor || null } });
            return { session: r.session, msgs: [{ text: 'Listo, liberé ese horario. Elegí uno nuevo:' }, ...r.msgs] };
          }
          return { session: { ...s, state: 'idle' }, msgs: [{ text: 'Listo, cancelamos tu turno. ¡Gracias por avisar!', ...footer }] };
        }
        break;
      default:
        break;
    }

    // Texto libre fuera de un paso esperado
    if (said === 'book') return startBooking(s);
    if (said === 'urgent') return startBooking(s, services.find((x) => x.urgent)?.id);
    if (said === 'mine') return mineMsg(s, false);
    if (said === 'cancel') return mineMsg(s, true);
    if (said === 'info') return route(s, 'm:info', text, null);
    if (said === 'coverage') return route(s, 'm:coverage', text, null);
    if (said === 'human') return route(s, 'm:human', text, null);
    if (said === 'price') return { session: { ...s, state: 'idle' }, msgs: [{ text: 'Los valores dependen del tratamiento y de tu cobertura. En la consulta te pasamos el presupuesto. Si querés, te reservo una:', buttons: [{ id: 'm:book', title: 'Pedir un turno' }, { id: 'm:human', title: 'Hablar con recepción' }] }] };
    if (said === 'thanks' && s.state === 'idle') return { session: s, msgs: [{ text: '¡De nada! Cualquier cosa, escribime.' }] };
    if (s.state !== 'new' && s.state !== 'idle') {
      // Estaba en medio de un paso y escribió algo que no corresponde: repetimos la pregunta
      const again = { service: servicesMsg, doctor: null, slot: null }[s.state];
      if (s.state === 'service') return { session: s, msgs: [{ text: 'Elegí una opción de la lista 👇' }, await again()] };
      return { session: s, msgs: [{ text: 'Tocá una de las opciones de arriba, o escribí *menú* para empezar de nuevo.' }] };
    }
    const p = await adapter.findPatient({ phone: s.phone });
    return { session: { ...s, state: 'idle', data: { ...s.data, patientId: p?.id, patientName: p?.name, insurance: p?.insurance } }, msgs: [MENU(p?.name)] };
  }

  return { step, config: cfg };
}
