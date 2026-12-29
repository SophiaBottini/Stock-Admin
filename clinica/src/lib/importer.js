// Importar pacientes y turnos desde una planilla (Excel copiado y pegado, o un archivo CSV).
// Reconoce las columnas por su título, acepta fechas y horas en los formatos habituales
// y marca cada fila como lista, con aviso o con error antes de importar.
import { COVERAGES } from '../data/coverage.js';

const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
const digits = (s) => String(s ?? '').replace(/\D/g, '');
const title = (s) => String(s).trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'-])\S/g, (c) => c.toUpperCase());

// Texto pegado o CSV → filas (respeta comillas; separador tab, ; o ,)
export function parseTable(text) {
  const src = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const first = src.split('\n').find((l) => l.trim()) || '';
  const sep = first.includes('\t') ? '\t' : (first.split(';').length >= first.split(',').length ? ';' : ',');
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

// "15/03/1988", "15-3-88", "1988-03-15", número de serie de Excel → "1988-03-15"
export function parseDate(v, { future = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let d; let m; let y;
  let r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (r) [, y, m, d] = r.map(Number);
  else if ((r = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/))) {
    [, d, m, y] = r.map(Number);
    if (y < 100) { const now = new Date().getFullYear() % 100; y += future ? 2000 : (y > now ? 1900 : 2000); }
  } else if (/^\d{5}$/.test(s)) {
    const t = new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5); // fecha de Excel
    return t.toISOString().slice(0, 10);
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${iso}T12:00:00Z`).getUTCDate() === d ? iso : null;
}

// "9", "9:00", "9.30", "0930", "9:30 hs", "21:00" → "09:30"
export function parseTime(v) {
  const s = plain(v).replace(/\s*(hs|h|horas?)\.?$/, '');
  const r = s.match(/^(\d{1,2})(?:[:.h]?(\d{2}))?$/) || s.match(/^(\d{1,2})[:.](\d{2})/);
  if (!r) return null;
  const h = Number(r[1]); const m = Number(r[2] || 0);
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// "OSDE 310", "Swiss Medical SMG20" → { name, plan }
export function parseCoverage(v, planCol = '') {
  const s = String(v ?? '').trim();
  if (!s || /^(particular|ninguna|sin obra|no tiene|-)$/i.test(s)) return { name: 'Particular', plan: '' };
  const p = plain(s);
  const c = [...COVERAGES].sort((a, b) => b.name.length - a.name.length).find((x) => p.startsWith(plain(x.name)) || (x.name === 'Swiss Medical' && /^swiss|^smg/.test(p)));
  if (!c) return { name: 'Otra', plan: s, other: true };
  const rest = p.startsWith(plain(c.name)) ? s.slice(c.name.length) : s.replace(/^swiss( medical)?/i, '');
  const plan = String(planCol || rest || '').trim();
  return { name: c.name, plan };
}

const COLS = {
  patients: {
    name: /^(nombre y apellido|apellido y nombre|paciente|nombre completo|nombre)$/,
    first: /^(nombres?)$/, last: /^(apellidos?)$/,
    dni: /^(dni|documento|n.? ?de documento|nro.? documento|doc)$/,
    birth: /(nacimiento|fecha de nac|f\.? ?nac|cumple)/,
    sex: /^(sexo|genero)$/,
    phone: /(celular|telefono|tel|whatsapp|movil)/,
    email: /(mail|correo)/,
    coverage: /(obra social|cobertura|prepaga)$/,
    plan: /^plan$/,
    member: /(afiliado|credencial|n.? ?de socio|socio)/,
  },
  appointments: {
    day: /^(fecha|dia|fecha del turno)$/,
    start: /^(hora|horario|inicio|desde|hora inicio)$/,
    end: /^(fin|hasta|hora fin)$/,
    minutes: /(duracion|minutos)/,
    doctor: /(profesional|odontologo|odontologa|doctor|doctora|medico|medica|agenda)/,
    patient: /^(paciente|nombre|nombre y apellido|apellido y nombre)$/,
    dni: /^(dni|documento)$/,
    phone: /(celular|telefono|tel|whatsapp)/,
    reason: /(motivo|prestacion|tratamiento|observaciones?|detalle)/,
    coverage: /(obra social|cobertura|prepaga)$/,
  },
};

// Qué columna es cada dato (por el título; si no hay títulos, en el orden de la plantilla)
export function mapColumns(header, kind) {
  const h = header.map(plain);
  const found = {};
  Object.entries(COLS[kind]).forEach(([k, re]) => { const i = h.findIndex((x, j) => re.test(x) && !Object.values(found).includes(j)); if (i >= 0) found[k] = i; });
  return found;
}

export const TEMPLATES = {
  patients: [['Apellido y nombre', 'DNI', 'Fecha de nacimiento', 'Celular', 'Mail', 'Obra social', 'Plan', 'N.º de afiliado'],
    ['Pérez, Juan', '30111222', '15/03/1985', '11 5555-1234', 'juan@mail.com', 'OSDE', '310', '61234567801'],
    ['Gómez, Ana', '28999888', '02/11/1979', '11 4444-9876', '', 'Particular', '', '']],
  appointments: [['Fecha', 'Hora', 'Duración (min)', 'Profesional', 'Paciente', 'DNI', 'Celular', 'Motivo'],
    ['05/01/2027', '09:30', '30', 'Dra. Carolina Paz', 'Pérez, Juan', '30111222', '11 5555-1234', 'Control'],
    ['05/01/2027', '10:00', '45', 'Dr. Ignacio Luna', 'Gómez, Ana', '28999888', '', 'Limpieza']],
};

// "Pérez, Juan" → "Juan Pérez"
const fixName = (s) => { const t = String(s || '').trim(); const m = t.match(/^([^,]+),\s*(.+)$/); return title(m ? `${m[2]} ${m[1]}` : t); };
const nameKey = (s) => plain(fixName(s)).split(' ').sort().join(' ');

// Pacientes: cada fila → { status: 'ok'|'warn'|'error'|'dup', msg, patient }
export function checkPatients(rows, existing) {
  if (!rows.length) return { header: [], cols: {}, items: [] };
  const cols = mapColumns(rows[0], 'patients');
  const hasHeader = Object.keys(cols).length >= 2;
  const c = hasHeader ? cols : { name: 0, dni: 1, birth: 2, phone: 3, email: 4, coverage: 5, plan: 6, member: 7 };
  const byDni = new Set(existing.map((p) => digits(p.dni)).filter(Boolean));
  const byName = new Set(existing.map((p) => nameKey(p.name)));
  const seen = new Set();
  const items = (hasHeader ? rows.slice(1) : rows).map((r, i) => {
    const get = (k) => (c[k] != null ? r[c[k]] || '' : '');
    const name = c.name != null ? fixName(get('name')) : title(`${get('first')} ${get('last')}`);
    const dni = digits(get('dni'));
    const birth = parseDate(get('birth'));
    const cov = parseCoverage(get('coverage'), get('plan'));
    const sx = plain(get('sex'));
    const patient = {
      name, dni, birth, sex: /^f|mujer/.test(sx) ? 'F' : /^m|varon|hombre/.test(sx) ? 'M' : 'X',
      phone: get('phone').trim(), email: get('email').trim(),
      coverage: { name: cov.name, plan: cov.plan, member: get('member').trim() },
      insurance: [cov.name, cov.plan].filter(Boolean).join(' '),
    };
    const key = dni || nameKey(name);
    const warn = [];
    let status = 'ok';
    let msg = '';
    if (name.split(' ').length < 2) { status = 'error'; msg = 'Falta nombre y apellido'; }
    else if (dni && (dni.length < 6 || dni.length > 9)) { status = 'error'; msg = `DNI inválido (${get('dni')})`; }
    else if ((dni && byDni.has(dni)) || (!dni && byName.has(nameKey(name)))) { status = 'dup'; msg = 'Ya está cargado'; }
    else if (seen.has(key)) { status = 'dup'; msg = 'Repetido en la planilla'; }
    else {
      if (!birth) warn.push(get('birth') ? `fecha de nacimiento no válida (${get('birth')})` : 'sin fecha de nacimiento');
      if (!dni) warn.push('sin DNI');
      if (!patient.phone) warn.push('sin celular');
      if (cov.other) warn.push(`obra social "${cov.plan}" no reconocida: queda como Otra`);
      if (warn.length) { status = 'warn'; msg = warn.join(' · '); }
    }
    seen.add(key);
    return { line: i + (hasHeader ? 2 : 1), status, msg, patient };
  });
  return { header: hasHeader ? rows[0] : [], cols: c, items };
}

const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toTime = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Profesional por nombre aproximado ("Paz", "Dra Carolina Paz", "carolina")
export function matchDoctor(text, doctors) {
  const t = plain(text).replace(/^(dra?|doctora?|od|odont)\.?\s+/, '');
  if (!t) return null;
  const words = t.split(/\s+/);
  return doctors.find((d) => plain(d.name).replace(/^dra?\.?\s+/, '') === t)
    || doctors.find((d) => words.every((w) => plain(d.name).includes(w)))
    || null;
}

// Turnos: cada fila → { status, msg, appt: {day,start,end,doctorId,reason}, patient: existente o nuevo }
export function checkAppointments(rows, { doctors, patients, appointments, today }) {
  if (!rows.length) return { header: [], cols: {}, items: [] };
  const cols = mapColumns(rows[0], 'appointments');
  const hasHeader = Object.keys(cols).length >= 2;
  const c = hasHeader ? cols : { day: 0, start: 1, minutes: 2, doctor: 3, patient: 4, dni: 5, phone: 6, reason: 7 };
  const byDni = new Map(patients.filter((p) => digits(p.dni)).map((p) => [digits(p.dni), p]));
  const byName = new Map(patients.map((p) => [nameKey(p.name), p]));
  const taken = appointments.filter((a) => a.status !== 'cancelled').map((a) => ({ ...a }));
  const newPatients = new Map();
  const items = (hasHeader ? rows.slice(1) : rows).map((r, i) => {
    const get = (k) => (c[k] != null ? r[c[k]] || '' : '');
    const day = parseDate(get('day'), { future: true });
    const start = parseTime(get('start'));
    const mins = Number(digits(get('minutes'))) || 0;
    const end = parseTime(get('end')) || (start ? toTime(toMin(start) + (mins || 30)) : null);
    const doctor = matchDoctor(get('doctor'), doctors) || (doctors.length === 1 ? doctors[0] : null);
    const pname = fixName(get('patient'));
    const dni = digits(get('dni'));
    let patient = (dni && byDni.get(dni)) || byName.get(nameKey(pname)) || null;
    const isNew = !patient;
    const line = i + (hasHeader ? 2 : 1);
    let status = 'ok'; let msg = '';
    if (!day) { status = 'error'; msg = get('day') ? `Fecha no válida (${get('day')})` : 'Falta la fecha'; }
    else if (!start) { status = 'error'; msg = get('start') ? `Hora no válida (${get('start')})` : 'Falta la hora'; }
    else if (toMin(end) <= toMin(start)) { status = 'error'; msg = 'La hora de fin es anterior al inicio'; }
    else if (!doctor) { status = 'error'; msg = get('doctor') ? `No hay un profesional "${get('doctor')}" en el sistema` : 'Falta el profesional'; }
    else if (pname.split(' ').length < 2 && !patient) { status = 'error'; msg = 'Falta el paciente'; }
    else if (day < today) { status = 'dup'; msg = 'Turno pasado: no se importa'; }
    if (status === 'ok') {
      const clash = taken.find((a) => a.doctorId === doctor.id && (a.day || today) === day && toMin(a.start) < toMin(end) && toMin(start) < toMin(a.end));
      if (clash) { status = 'error'; msg = `Se superpone con otro turno de ${doctor.name} (${clash.start})`; }
    }
    if (status === 'ok' && isNew) {
      const key = dni || nameKey(pname);
      patient = newPatients.get(key) || { name: pname, dni, birth: null, sex: 'X', phone: get('phone').trim(), email: '', ...(() => { const cov = parseCoverage(get('coverage')); return { coverage: { name: cov.name, plan: cov.plan, member: '' }, insurance: [cov.name, cov.plan].filter(Boolean).join(' ') }; })(), _new: true };
      newPatients.set(key, patient);
      status = 'warn'; msg = 'Paciente nuevo: se registra con los datos de la planilla';
    }
    const appt = status === 'ok' || status === 'warn' ? { day, start, end, doctorId: doctor.id, reason: get('reason').trim() || 'Turno' } : null;
    if (appt) taken.push(appt);
    return { line, status, msg, appt, patient };
  });
  return { header: hasHeader ? rows[0] : [], cols: c, items, newPatients: [...newPatients.values()] };
}
