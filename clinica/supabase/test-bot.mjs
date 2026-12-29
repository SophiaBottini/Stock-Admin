// Prueba del bot de turnos con una agenda en memoria: node supabase/test-bot.mjs
import { createBot, DENTAL_BOT_SERVICES, freeSlots, BOT_DEFAULTS, parseBirth, intent } from './functions/_shared/bot.js';

let fails = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'OK   ' : 'FALLA'} ${name}${cond ? '' : ` ${extra}`}`); if (!cond) fails += 1; };

const doctors = [
  { id: 'o1', name: 'Dra. Carolina Paz', specialty: 'Odontología general' },
  { id: 'o2', name: 'Dr. Ignacio Luna', specialty: 'Ortodoncia' },
];
const db = {
  patients: [{ id: 'p1', name: 'Martina Quiroga', dni: '30111222', insurance: 'OSDE 310', phone: '5491155550001' }],
  appts: [
    { id: 'a1', patientId: 'p1', doctorId: 'o1', day: '2026-12-30', start: '09:00', end: '09:30', reason: 'Consulta', status: 'booked' },
    { id: 'a2', patientId: null, doctorId: 'o1', day: '2026-12-29', start: '13:00', end: '14:00', reason: 'Almuerzo', status: 'booked' },
  ],
  handoffs: [],
};
let seq = 1;
const adapter = {
  now: async () => ({ day: '2026-12-29', time: '10:24' }),
  findPatient: async ({ phone, dni }) => db.patients.find((p) => (phone && p.phone === phone) || (dni && p.dni === dni)) || null,
  createPatient: async (p) => { const n = { id: `new${seq++}`, ...p }; db.patients.push(n); return n; },
  busy: async (doctorId, day) => db.appts.filter((a) => a.doctorId === doctorId && a.day === day && a.status !== 'cancelled'),
  book: async (a) => {
    const clash = db.appts.some((x) => x.doctorId === a.doctorId && x.day === a.day && x.status !== 'cancelled' && x.start < a.end && a.start < x.end);
    if (clash) return { taken: true };
    const n = { id: `b${seq++}`, status: 'booked', ...a }; db.appts.push(n); return n;
  },
  upcoming: async (pid) => db.appts.filter((a) => a.patientId === pid && a.status === 'booked' && a.day >= '2026-12-29').sort((x, y) => (x.day + x.start).localeCompare(y.day + y.start)),
  cancel: async (id) => { db.appts.find((a) => a.id === id).status = 'cancelled'; return true; },
  handoff: async (h) => { db.handoffs.push(h); },
};
const bot = createBot({
  clinic: { name: 'Consultorio Belgrano', address: 'Av. Cabildo 2150', phone: '11 4785-2200' },
  doctors, services: DENTAL_BOT_SERVICES, coverages: ['OSDE', 'Swiss Medical', 'Galeno'], adapter,
});

async function chat(phone) {
  let session = { phone };
  const say = async (input) => { const r = await bot.step(session, typeof input === 'string' ? { text: input } : input); session = r.session; return r.msgs; };
  return { say, get session() { return session; } };
}
const ids = (msgs) => msgs.flatMap((m) => [...(m.buttons || []), ...(m.list?.rows || [])]).map((x) => x.id);
const all = (msgs) => msgs.map((m) => m.text).join('\n');

// Helpers
ok('intención turno', intent('hola, quiero sacar un turno') === 'book' && intent('hola') === 'menu');
ok('intención dolor', intent('me duele mucho una muela') === 'urgent');
ok('intención cancelar', intent('no voy a poder ir, quiero cancelar') === 'cancel');
ok('fecha de nacimiento', parseBirth('15/3/88', '2026-12-29') === '1988-03-15' && parseBirth('31/02/1990', '2026-12-29') === null);
const sl = await freeSlots({ cfg: BOT_DEFAULTS, doctors: [doctors[0]], adapter, minutes: 30, limit: 6 });
ok('no ofrece antes de 2 h', sl.every((x) => x.day > '2026-12-29' || x.start >= '12:30'), JSON.stringify(sl));
ok('respeta el almuerzo', !sl.some((x) => x.start >= '13:00' && x.start < '14:00'));
ok('no ofrece lo ocupado', !sl.some((x) => x.day === '2026-12-30' && x.start === '09:00'));

// 1. Paciente nuevo saca un turno
{
  const c = await chat('5491166667777');
  let m = await c.say('Hola');
  ok('saluda con menú', ids(m).includes('m:book'));
  m = await c.say({ id: 'm:book' });
  ok('pregunta prestación', ids(m).includes('s:limpieza'));
  m = await c.say({ id: 's:limpieza' });
  ok('pregunta profesional', ids(m).includes('d:any') && ids(m).includes('d:o1'));
  m = await c.say({ id: 'd:o1' });
  const slot = ids(m).find((x) => x.startsWith('t:'));
  ok('ofrece horarios', !!slot && ids(m).some((x) => x.startsWith('more:')));
  m = await c.say({ id: slot });
  ok('pide nombre', /nombre y apellido/.test(all(m)));
  m = await c.say('juan');
  ok('valida nombre', /nombre y apellido/.test(all(m)));
  m = await c.say('juan pérez');
  ok('pide DNI', /DNI/.test(all(m)));
  m = await c.say('12.345.678');
  ok('pide nacimiento', /nacimiento/.test(all(m)));
  m = await c.say('02/05/1990');
  ok('pide cobertura', ids(m).includes('o:OSDE'));
  m = await c.say('tengo galeno');
  ok('muestra resumen', /Revisá tu turno/.test(all(m)) && /Juan Pérez · Galeno/.test(all(m)), all(m));
  m = await c.say({ id: 'c:yes' });
  ok('confirma turno', /Listo, Juan/.test(all(m)), all(m));
  const p = db.patients.find((x) => x.dni === '12345678');
  ok('crea paciente con datos', p && p.birth === '1990-05-02' && p.insurance === 'Galeno' && p.phone === '5491166667777');
  ok('crea turno de 45 min', db.appts.some((a) => a.patientId === p?.id && a.reason === 'Limpieza' && a.doctorId === 'o1'));
}

// 2. Paciente conocido: no pide datos, ve y cancela su turno
{
  const c = await chat('5491155550001');
  let m = await c.say('quiero un turno de ortodoncia');
  ok('texto libre lleva a reservar', ids(m).includes('s:ortodoncia'));
  m = await c.say({ id: 's:ortodoncia' });
  ok('ortodoncia va directo al Dr. Luna', ids(m).filter((x) => x.startsWith('t:')).every((x) => x.endsWith('|o2')));
  m = await c.say({ id: ids(m).find((x) => x.startsWith('t:')) });
  ok('conocido va directo al resumen', /Revisá tu turno/.test(all(m)) && /Martina Quiroga · OSDE 310/.test(all(m)), all(m));
  m = await c.say('si');
  ok('pide token OSDE', /token/.test(all(m)));
  m = await c.say({ id: 'm:mine' });
  ok('lista sus turnos', (all(m).match(/•/g) || []).length === 2, all(m));
  m = await c.say('necesito cancelar');
  ok('elige turno a cancelar', ids(m).includes('x:a1'));
  m = await c.say({ id: 'x:a1' });
  m = await c.say({ id: 'k:move' });
  ok('reprograma', db.appts.find((a) => a.id === 'a1').status === 'cancelled' && /Elegí uno nuevo/.test(all(m)) && ids(m).some((x) => x.startsWith('t:')));
}

// 3. Horario que se ocupa mientras tanto
{
  const c = await chat('5491100000000');
  await c.say({ id: 'm:book' });
  await c.say({ id: 's:consulta' });
  let m = await c.say({ id: 'd:o1' });
  const slot = ids(m).find((x) => x.startsWith('t:'));
  const [day, start] = slot.slice(2).split('|');
  m = await c.say({ id: slot });
  await c.say('Ana Torres'); await c.say('23111222'); await c.say('1/1/1970');
  m = await c.say({ id: 'o:Particular' });
  db.appts.push({ id: 'z', patientId: 'p1', doctorId: 'o1', day, start, end: '23:00', status: 'booked' });
  m = await c.say({ id: 'c:yes' });
  ok('avisa que se ocupó y ofrece otros', /se acaba de ocupar/.test(all(m)) && ids(m).some((x) => x.startsWith('t:')));
}

// 4. Recepción y urgencias
{
  const c = await chat('5491199998888');
  let m = await c.say('me duele mucho la muela');
  ok('urgencia ofrece los primeros horarios', /dolor/.test(all(m)) && ids(m).filter((x) => x.startsWith('t:')).length >= 3);
  m = await c.say('quiero hablar con una persona');
  ok('pasa a recepción', db.handoffs.length === 1 && /recepción/.test(all(m)));
  m = await c.say('hola?');
  ok('después se calla', m.length === 0);
  m = await c.say('menú');
  ok('vuelve con "menú"', ids(m).includes('m:book'));
}


// 5. Servidor: el webhook manda al bot lo que no es respuesta a un recordatorio
{
  const { handleWebhook } = await import('./functions/_shared/reminders.js');
  const { toWhatsApp, clinicNow } = await import('./functions/_shared/bot-server.js');
  ok('hora de la clínica', /^\d{4}-\d\d-\d\d$/.test(clinicNow('America/Argentina/Buenos_Aires').day));
  const w = toWhatsApp('549', { text: 'x', list: { button: 'Ver opciones largas de más', rows: Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, title: 'Título muy largo para WhatsApp' })) } });
  ok('lista respeta límites de WhatsApp', w.interactive.action.sections[0].rows.length === 10 && w.interactive.action.button.length <= 20 && w.interactive.action.sections[0].rows[0].title.length <= 24);
  const tables = { clinics: [{ id: 'c1', name: 'Consultorio', timezone: 'America/Argentina/Buenos_Aires', specialty: 'odontologia', bot_enabled: true, bot_config: {}, whatsapp_phone_id: 'PN1' }],
    professionals: [{ id: 'o1', name: 'Dra. Paz', specialty: '', clinic_id: 'c1', active: true }], bot_sessions: [] };
  const q = (rows) => { const b = { _r: rows, select: () => b, eq: (k, v) => { b._r = b._r.filter((r) => r[k] === v); return b; }, order: () => b, limit: (n) => Promise.resolve({ data: b._r.slice(0, n), error: null }), then: (f) => f({ data: b._r, error: null }) }; return b; };
  const fake = {
    from: (t) => ({ select: () => q(tables[t] || []).select(), upsert: (row) => { tables[t] = [...(tables[t] || []).filter((r) => r.phone !== row.phone), row]; return Promise.resolve({ error: null }); }, insert: () => Promise.resolve({ error: null }) }),
    rpc: async (fn) => ({ data: fn === 'reminder_reply' ? [] : fn === 'bot_find_patient' ? [] : [], error: null }),
  };
  const sent = [];
  const wa = { send: async (p) => { sent.push(p); }, sendText: async (to, t) => { sent.push({ text: { body: t } }); } };
  const msg = (body) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: 'PN1' }, messages: [body] } }] }] });
  let r = await handleWebhook({ db: fake, wa, payload: msg({ from: '5491112345678', id: 'w1', type: 'text', text: { body: 'hola quiero un turno' } }) });
  ok('texto libre va al bot', r.bot === 1 && sent.at(-1)?.type === 'interactive', JSON.stringify(r));
  r = await handleWebhook({ db: fake, wa, payload: msg({ from: '5491112345678', id: 'w2', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 's:limpieza', title: 'Limpieza' } } }) });
  ok('opción de lista sigue en el bot', r.bot === 1 && /horarios/.test(sent.at(-1)?.interactive?.body?.text || ''), JSON.stringify(sent.at(-1)));
}

console.log(fails ? `\n${fails} pruebas fallaron` : '\nTodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
