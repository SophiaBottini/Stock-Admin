// Conecta el bot (bot.js) con la base de datos y con WhatsApp. Sin dependencias de Deno: se prueba con Node.
import { DENTAL_BOT_SERVICES, MEDICAL_BOT_SERVICES, createBot } from './bot.js';

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
const hhmm = (t) => String(t).slice(0, 5);

// Fecha y hora actual en la zona de la clínica
export function clinicNow(timezone = 'America/Argentina/Buenos_Aires', date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function dbAdapter(db, clinic) {
  const cid = clinic.id;
  return {
    now: async () => clinicNow(clinic.timezone),
    findPatient: async ({ phone, dni }) => must(await db.rpc('bot_find_patient', { p_clinic: cid, p_phone: phone || null, p_dni: dni || null }))?.[0] || null,
    createPatient: async ({ name, dni, birth, insurance, phone }) => {
      const p = must(await db.from('patients').insert({ clinic_id: cid, name, dni, birth, insurance, phone: `+${phone}` }).select('id, name, insurance').single());
      await db.from('patient_clinical').insert({ patient_id: p.id, clinic_id: cid });
      return p;
    },
    busy: async (doctorId, day) => must(await db.rpc('bot_busy', { p_clinic: cid, p_professional: doctorId, p_day: day })).map((b) => ({ start: hhmm(b.start_time), end: hhmm(b.end_time) })),
    book: async ({ patientId, doctorId, day, start, end, reason }) => {
      const id = must(await db.rpc('bot_book', { p_clinic: cid, p_patient: patientId, p_professional: doctorId, p_day: day, p_start: start, p_end: end, p_reason: reason }));
      return id ? { id } : { taken: true };
    },
    upcoming: async (patientId) => must(await db.rpc('bot_upcoming', { p_clinic: cid, p_patient: patientId }))
      .map((a) => ({ id: a.id, day: a.day, start: hhmm(a.start_time), doctorId: a.professional_id, reason: a.reason })),
    cancel: async (id) => {
      const s = clinic._session;
      return must(await db.rpc('bot_cancel', { p_clinic: cid, p_patient: s?.data?.patientId, p_appointment: id }));
    },
    handoff: async ({ phone, name, text }) => { await db.from('bot_handoffs').insert({ clinic_id: cid, phone, name: name || null, body: text || null }); },
  };
}

// Mensaje del bot → formato de la API de WhatsApp (texto, botones o lista)
export function toWhatsApp(to, m) {
  const body = { text: m.text.slice(0, 1024) };
  if (m.buttons?.length) {
    return { messaging_product: 'whatsapp', to, type: 'interactive', interactive: { type: 'button', body, action: { buttons: m.buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) } })) } } };
  }
  if (m.list?.rows?.length) {
    return { messaging_product: 'whatsapp', to, type: 'interactive', interactive: { type: 'list', body, action: { button: m.list.button.slice(0, 20), sections: [{ title: 'Opciones', rows: m.list.rows.slice(0, 10).map((r) => ({ id: r.id.slice(0, 200), title: r.title.slice(0, 24), ...(r.description ? { description: r.description.slice(0, 72) } : {}) })) }] } } };
  }
  return { messaging_product: 'whatsapp', to, type: 'text', text: { body: m.text.slice(0, 4096) } };
}

// La clínica dueña del número que recibió el mensaje
export async function clinicForNumber(db, phoneNumberId) {
  const rows = must(await db.from('clinics').select('id, name, address, phone, timezone, specialty, bot_enabled, bot_config').eq('whatsapp_phone_id', phoneNumberId).limit(1));
  return rows?.[0] || null;
}

// Si el paciente está a mitad de una charla con el bot, sus respuestas son para el bot y no para el recordatorio
export async function activeSession(db, clinicId, phone, minutes = 30) {
  const rows = must(await db.from('bot_sessions').select('session, updated_at').eq('clinic_id', clinicId).eq('phone', phone).limit(1));
  const row = rows?.[0];
  if (!row) return null;
  const fresh = Date.now() - Date.parse(row.updated_at) < minutes * 60e3;
  const busy = row.session?.state && !['new', 'idle'].includes(row.session.state);
  const human = row.session?.humanUntil && Date.parse(row.session.humanUntil) > Date.now();
  return { session: row.session, inFlow: (fresh && busy) || human };
}

// Un mensaje entrante: corre el bot y manda las respuestas
export async function runBot({ db, wa, clinic, from, input }) {
  const cfg = clinic.bot_config || {};
  const doctors = must(await db.from('professionals').select('id, name, specialty').eq('clinic_id', clinic.id).eq('active', true).order('name'));
  const prev = (await activeSession(db, clinic.id, from))?.session || { phone: from };
  clinic._session = prev;
  const bot = createBot({
    clinic: { name: clinic.name, address: clinic.address, phone: clinic.phone },
    doctors,
    services: cfg.services || (clinic.specialty === 'odontologia' ? DENTAL_BOT_SERVICES : MEDICAL_BOT_SERVICES),
    coverages: cfg.coverages || [],
    config: cfg,
    adapter: dbAdapter(db, clinic),
  });
  const r = await bot.step({ ...prev, phone: from }, input);
  must(await db.from('bot_sessions').upsert({ clinic_id: clinic.id, phone: from, session: r.session, updated_at: new Date().toISOString() }));
  for (const m of r.msgs) await wa.send(toWhatsApp(from, m));
  return r;
}
