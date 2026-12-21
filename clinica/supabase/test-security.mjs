// Prueba de seguridad de la base de datos.
// Crea usuarios de prueba, así que usala contra un proyecto de prueba, nunca contra el de producción.
// Requiere que el proyecto confirme mails automáticamente (Auth > Providers > Email > sin "Confirm email").
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... node supabase/test-security.mjs
import { createClient } from '@supabase/supabase-js';

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY;
if (!URL || !KEY) { console.error('Faltan SUPABASE_URL y SUPABASE_ANON_KEY'); process.exit(1); }

let failed = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FALLA'} ${msg}`); if (!cond) failed++; };
const tag = Date.now().toString(36);
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

async function user(name) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const email = `${name}-${tag}@prueba.test`;
  const { error } = await c.auth.signUp({ email, password: 'clave-segura-123' });
  if (error) throw error;
  return { c, email };
}

const ana = await user('ana');     // médica y administradora de la clínica A
const bob = await user('bob');     // médico de otra clínica (B)

const { data: clinicA, error: e1 } = await ana.c.rpc('create_clinic', { clinic_name: 'Clínica A', city: 'CABA', full_name: 'Dra. Ana Paz', is_professional: true, specialty: 'Clínica médica' });
ok(!e1 && clinicA, 'Ana crea su clínica');
const { data: clinicB } = await bob.c.rpc('create_clinic', { clinic_name: 'Clínica B', city: 'Rosario', full_name: 'Dr. Bob Gil', is_professional: true });
ok(!!clinicB, 'Bob crea otra clínica');
const { error: twice } = await ana.c.rpc('create_clinic', { clinic_name: 'Otra', city: '', full_name: 'Ana' });
ok(!!twice, 'Ana no puede crear una segunda clínica con el mismo usuario');

const { data: [profA] } = await ana.c.from('professionals').select('*');
const { data: [profB] } = await bob.c.from('professionals').select('*');
ok(profA?.clinic_id === clinicA, 'Ana ve solo su profesional');

const { data: pat, error: e2 } = await ana.c.from('patients').insert({ clinic_id: clinicA, name: 'Rosa Acosta', sex: 'F', birth: '1980-03-12', insurance: 'OSDE 310' }).select().single();
ok(!e2 && pat.mrn === 'HC-00001', `El paciente recibe número de historia clínica automático (${pat?.mrn})`);

const { error: e3 } = await ana.c.rpc('save_clinical', { pid: pat.id, data: { blood: '0+', allergies: [{ name: 'Penicilina', detail: 'Urticaria' }], conditions: [], meds: [] } });
ok(!e3, 'Ana guarda alergias');
const { error: e4 } = await ana.c.rpc('save_note', { pid: pat.id, s: 'Se siente bien', o: 'PA 120/80', a: 'Estable', p: 'Control en 3 meses' });
ok(!e4, 'Ana guarda la evolución del día');
const { data: rec } = await ana.c.rpc('get_patient_record', { pid: pat.id });
ok(rec?.clinical?.allergies?.[0]?.name === 'Penicilina' && rec?.note?.s === 'Se siente bien', 'Ana lee la historia clínica completa');

const { data: direct } = await ana.c.from('patient_clinical').select('*');
ok((direct || []).length === 0, 'Nadie lee los datos clínicos directo de la tabla (solo con registro de acceso)');

// Otra clínica no ve nada
const { data: bobSees } = await bob.c.from('patients').select('*');
ok(bobSees.length === 0, 'Bob no ve pacientes de otra clínica');
const { error: e5 } = await bob.c.rpc('get_patient_record', { pid: pat.id });
ok(!!e5, 'Bob no puede abrir la historia clínica de otra clínica');
const { error: e6 } = await bob.c.from('patients').insert({ clinic_id: clinicA, name: 'Intruso', birth: '1990-01-01' });
ok(!!e6, 'Bob no puede crear pacientes en otra clínica');

// Turnos
const appt = (prof, start, end, extra = {}) => ({ clinic_id: clinicA, professional_id: prof, patient_id: pat.id, day: today, start_time: start, end_time: end, reason: 'Control', ...extra });
const { data: a1, error: e7 } = await ana.c.from('appointments').insert({ ...appt(profA.id, '10:00', '10:30'), created_by: (await ana.c.auth.getUser()).data.user.id }).select().single();
ok(!e7, 'Ana da un turno');
const { error: e8 } = await ana.c.from('appointments').insert({ ...appt(profA.id, '10:15', '10:45'), created_by: (await ana.c.auth.getUser()).data.user.id });
ok(!!e8, 'No se pueden dar dos turnos superpuestos al mismo profesional');
const { error: e9 } = await ana.c.from('appointments').insert({ ...appt(profB.id, '11:00', '11:30'), created_by: (await ana.c.auth.getUser()).data.user.id });
ok(!!e9, 'No se puede dar un turno con un profesional de otra clínica');

// Recepcionista invitada
const { error: e10 } = await ana.c.from('invites').insert({ clinic_id: clinicA, email: `recep-${tag}@prueba.test`, role: 'recepcion', full_name: 'Carla Recepción', created_by: (await ana.c.auth.getUser()).data.user.id });
ok(!e10, 'Ana invita a una recepcionista');
const recep = await user('recep');
const { data: accepted } = await recep.c.rpc('accept_invites');
ok(accepted === 1, 'La recepcionista acepta la invitación al registrarse');
const { data: rp } = await recep.c.from('patients').select('*');
ok(rp.length === 1, 'Recepción ve los pacientes de su clínica');
const { data: ticket, error: e11 } = await recep.c.rpc('check_in', { appt: a1.id });
ok(!e11 && /^[A-Z]-001$/.test(ticket), `Recepción registra la llegada y se asigna el número ${ticket}`);
const { data: nextId } = await ana.c.rpc('call_next', { prof: profA.id });
ok(nextId === a1.id, 'Ana llama al siguiente paciente');
const { error: e12 } = await recep.c.rpc('get_patient_record', { pid: pat.id });
ok(!!e12, 'Recepción no puede abrir datos clínicos');
const { error: e13 } = await recep.c.rpc('save_note', { pid: pat.id, s: 'x', o: '', a: '', p: '' });
ok(!!e13, 'Recepción no puede escribir evoluciones');
const { error: e14 } = await recep.c.from('invites').insert({ clinic_id: clinicA, email: 'otro@prueba.test', role: 'medico', created_by: (await recep.c.auth.getUser()).data.user.id });
ok(!!e14, 'Recepción no puede invitar gente');

// Recetas
const { error: e15 } = await ana.c.from('prescriptions').insert({ clinic_id: clinicA, patient_id: pat.id, professional_id: profA.id, drug: 'Amlodipina 10 mg', dose: '1 por día', created_by: (await ana.c.auth.getUser()).data.user.id });
ok(!e15, 'Ana emite una receta');
const { data: rxRecep } = await recep.c.from('prescriptions').select('*');
ok(rxRecep.length === 0, 'Recepción no ve recetas');

// Auditoría
const { data: log } = await ana.c.from('audit_log').select('*').eq('patient_id', pat.id);
ok(log.some((l) => l.action === 'view') && log.some((l) => l.table_name === 'notes'), `Quedan registrados accesos y cambios (${log.length} entradas)`);
await ana.c.from('audit_log').delete().eq('patient_id', pat.id);
const { data: log2 } = await ana.c.from('audit_log').select('id').eq('patient_id', pat.id);
ok(log2.length === log.length, 'El registro de auditoría no se puede borrar');
const { data: logRecep } = await recep.c.from('audit_log').select('*');
ok(logRecep.length === 0, 'Recepción no ve la auditoría');

// Sin sesión
const anon = createClient(URL, KEY, { auth: { persistSession: false } });
const { data: anonP } = await anon.from('patients').select('*');
const { error: anonRpc } = await anon.rpc('create_clinic', { clinic_name: 'X', city: '', full_name: 'X' });
ok((anonP || []).length === 0 && !!anonRpc, 'Sin iniciar sesión no se ve ni se crea nada');

console.log(failed ? `\n${failed} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
process.exit(failed ? 1 : 0);
