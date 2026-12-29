// Datos de ejemplo para la demo de consultorio odontológico (/odonto).
// Misma forma que seed.js, más el odontograma y el plan de tratamiento de cada paciente.

export const DENTAL_CLINIC = {
  name: 'Consultorio Odontológico Belgrano',
  city: 'CABA',
  specialty: 'odontologia',
  closesAt: '20:00',
  nurses: 0,
  address: 'Av. Cabildo 2150, 1.° B, CABA',
  phone: '11 4785-2200',
  remindersAuto: true,
  reminderHours: 24,
  reminderText: 'Hola {paciente}, te recordamos tu turno en {clinica} el {fecha} a las {hora} con {profesional}. {direccion}¿Nos confirmás si venís? Respondé SÍ o NO.',
};

export const DENTAL_DOCTORS = [
  { id: 'o1', name: 'Dra. Carolina Paz', initials: 'CP', specialty: 'Odontología general', room: 'Sillón 1', color: 'blue', prefix: 'A' },
  { id: 'o2', name: 'Dr. Ignacio Luna', initials: 'IL', specialty: 'Ortodoncia', room: 'Sillón 2', color: 'violet', prefix: 'B' },
];

export const DENTAL_CURRENT_DOCTOR_ID = 'o1';

// Prestaciones con precio de referencia (pesos). Se usan en el plan de tratamiento y en facturación.
export const DENTAL_SERVICES = [
  { id: 'consulta', name: 'Consulta y diagnóstico', price: 15000 },
  { id: 'limpieza', name: 'Limpieza y fluor', price: 22000 },
  { id: 'obturacion', name: 'Obturación (arreglo)', price: 32000, faces: true },
  { id: 'sellante', name: 'Sellante', price: 12000, faces: true },
  { id: 'conducto', name: 'Tratamiento de conducto', price: 95000 },
  { id: 'extraccion', name: 'Extracción', price: 38000 },
  { id: 'corona', name: 'Corona', price: 180000 },
  { id: 'implante', name: 'Implante', price: 650000 },
  { id: 'blanqueamiento', name: 'Blanqueamiento', price: 120000 },
  { id: 'ortodoncia', name: 'Control de ortodoncia', price: 28000 },
  { id: 'radiografia', name: 'Radiografía periapical', price: 9000 },
];
export const serviceById = (id) => DENTAL_SERVICES.find((s) => s.id === id);

// N.º de afiliado y DNI de ejemplo, derivados del id para que no cambien entre recargas
const n = (id) => Number(id.slice(1));
const memberFor = (id, insurance) => {
  if (insurance.startsWith('OSDE')) return `61 ${String(482190 + n(id) * 37).padStart(6, '0')} 0${n(id) % 9 + 1}`;
  if (insurance.startsWith('Swiss')) return `80${String(7012345 + n(id) * 911).slice(0, 7)}/0${n(id) % 4}`;
  if (insurance === 'Particular') return '';
  return String(31004500 + n(id) * 1234);
};
const basic = (id, name, sex, birth, insurance, phone) => ({
  id, name, sex, birth, insurance, phone,
  dni: String(20100000 + n(id) * 1371177).slice(0, 8), coverage: { name: insurance.replace(/ \d+$/, ''), plan: (insurance.match(/ (\d+)$/) || [])[1] || '', member: memberFor(id, insurance) }, studies: [],
  mrn: `HC-${String(2000 + Number(id.slice(1))).padStart(5, '0')}`,
  blood: null, conditions: [], allergies: [], meds: [], vitals: null, hba1c: [], labs: [], lastVisit: null,
  teeth: {}, plan: [],
});

// Odontograma: { [pieza]: { faces: { V|L|M|D|O: 'caries' | 'restauracion' | 'sellante' }, state: 'ausente' | 'extraccion' | 'corona' | 'endodoncia' | 'implante' } }
// Convención usual: rojo = a realizar, azul = existente o realizado.
export const DENTAL_PATIENTS = [
  {
    ...basic('o1', 'Martina Quiroga', 'F', '1990-04-18', 'OSDE 310', '11 5555-0201'),
    mrn: 'HC-02114',
    conditions: [{ name: 'Bruxismo', code: '' }],
    allergies: [{ name: 'Penicilina', detail: 'Urticaria, informada en 2021' }],
    meds: [{ name: 'Placa de descanso nocturna', dose: 'Todas las noches', color: 'violet' }],
    lastVisit: '2026-09-02',
    teeth: {
      16: { faces: { O: 'restauracion' } },
      17: { faces: {}, state: 'endodoncia' },
      26: { faces: { O: 'caries', M: 'caries' } },
      36: { faces: {}, state: 'corona' },
      37: { faces: { O: 'restauracion', D: 'restauracion' } },
      46: { faces: { O: 'caries' } },
      48: { faces: {}, state: 'extraccion' },
      18: { faces: {}, state: 'ausente' },
      24: { faces: { V: 'restauracion' } },
    },
    plan: [
      { id: 'pl1', tooth: 26, service: 'obturacion', faces: ['O', 'M'], status: 'pendiente' },
      { id: 'pl2', tooth: 46, service: 'obturacion', faces: ['O'], status: 'pendiente' },
      { id: 'pl3', tooth: 48, service: 'extraccion', faces: [], status: 'pendiente' },
      { id: 'pl4', tooth: null, service: 'limpieza', faces: [], status: 'realizado' },
    ],
  },
  { ...basic('o2', 'Joaquín Ledesma', 'M', '1985-08-09', 'Swiss Medical', '11 5555-0202'), teeth: { 11: { faces: { M: 'restauracion' } }, 36: { faces: { O: 'caries' } } }, plan: [{ id: 'pl5', tooth: 36, service: 'obturacion', faces: ['O'], status: 'pendiente' }] },
  { ...basic('o3', 'Sofía Arce', 'F', '2015-02-11', 'Galeno', '11 5555-0203'), teeth: { 55: { faces: { O: 'caries' } }, 16: { faces: { O: 'sellante' } }, 26: { faces: { O: 'sellante' } } } },
  basic('o4', 'Ricardo Ponce', 'M', '1958-11-30', 'PAMI', '11 5555-0204'),
  basic('o5', 'Lucía Benegas', 'F', '1996-06-21', 'OSDE 210', '11 5555-0205'),
  basic('o6', 'Gonzalo Ferreyra', 'M', '1979-01-14', 'Particular', '11 5555-0206'),
  basic('o7', 'Agustina Ruiz Díaz', 'F', '2009-10-03', 'Medifé', '11 5555-0207'),
  basic('o8', 'Pablo Ortega', 'M', '1992-03-27', 'Swiss Medical', '11 5555-0208'),
  basic('o9', 'Valeria Campos', 'F', '1988-12-05', 'Galeno', '11 5555-0209'),
  basic('o10', 'Bruno Sández', 'M', '2011-07-19', 'OSDE 210', '11 5555-0210'),
  basic('o11', 'Elena Mansilla', 'F', '1969-05-08', 'IOMA', '11 5555-0211'),
  basic('o12', 'Tobías Correa', 'M', '2008-09-25', 'Particular', '11 5555-0212'),
  basic('o13', 'Natalia Prieto', 'F', '1983-02-16', 'Medifé', '11 5555-0213'),
];

const a = (id, doctorId, patientId, start, end, reason, status, extra = {}) => ({
  id, doctorId, patientId, start, end, reason, status, mode: 'presencial', checkIn: null, ticket: null, ...extra,
});

export const DENTAL_APPOINTMENTS = [
  // Dra. Paz — Odontología general
  a('t1', 'o1', 'o2', '08:30', '09:00', 'Control y limpieza', 'done', { service: 'limpieza' }),
  a('t2', 'o1', 'o4', '09:00', '09:45', 'Dolor en muela inferior', 'done', { service: 'consulta' }),
  a('t3', 'o1', 'o5', '09:45', '10:15', 'Blanqueamiento · 2.ª sesión', 'no_show'),
  a('t4', 'o1', 'o1', '10:15', '11:00', 'Arreglo pieza 26', 'in_progress', { checkIn: '10:05', ticket: 'A-007', service: 'obturacion' }),
  a('t5', 'o1', 'o6', '11:00', '11:30', 'Urgencia · se le partió un diente', 'waiting', { checkIn: '10:18', ticket: 'A-008' }),
  a('t6', 'o1', 'o3', '11:30', '12:00', 'Control infantil y sellantes', 'booked', { ticket: 'A-009' }),
  a('tb1', 'o1', null, '13:00', '14:00', 'Almuerzo', 'booked', { mode: 'break' }),
  a('t7', 'o1', 'o9', '14:00', '15:00', 'Tratamiento de conducto pieza 36', 'booked'),
  a('t8', 'o1', 'o11', '15:00', '15:30', 'Prótesis · prueba', 'booked'),
  // Dr. Luna — Ortodoncia
  a('t9', 'o2', 'o7', '09:00', '09:30', 'Control de brackets', 'done', { service: 'ortodoncia' }),
  a('t10', 'o2', 'o10', '09:30', '10:00', 'Control de brackets', 'done', { service: 'ortodoncia' }),
  a('t11', 'o2', 'o12', '10:00', '10:30', 'Primera consulta de ortodoncia', 'waiting', { checkIn: '10:20', ticket: 'B-004' }),
  a('t12', 'o2', 'o8', '10:30', '11:15', 'Colocación de alineadores', 'booked'),
  a('t13', 'o2', 'o13', '11:30', '12:00', 'Retiro de brackets', 'booked'),
];

export const DENTAL_NOTES = {
  o1: {
    s: 'Sensibilidad al frío en el sector superior izquierdo desde hace 2 semanas. Aprieta los dientes de noche.',
    o: 'Caries oclusal y mesial en 26. Caries oclusal en 46. 48 semiincluido con pericoronaritis previa. Encías sanas.',
    a: 'Caries activas en 26 y 46. Indicación de extracción de 48.',
    p: 'Hoy: obturación de 26 (O-M) con resina. Próximo turno: 46. Derivar 48 a cirugía. Seguir con placa de descanso.',
    tags: ['Alergia a penicilina: usar clindamicina si hace falta', 'Próximo turno: obturación 46'],
  },
};

export const DENTAL_PRESCRIPTIONS = [
  { id: 'drx1', patientId: 'o4', doctorId: 'o1', drug: 'Ibuprofeno 600 mg', dose: '1 cada 8 h por 3 días', date: 'Hoy 09:40', status: 'Pendiente' },
];

export const DENTAL_LABS = [
  { id: 'dl1', patientId: 'o9', test: 'Radiografía periapical pieza 36', status: 'Listo', flag: 'Revisar', date: 'Ayer 18:10' },
];

export const DENTAL_UPCOMING = [
  a('du1', 'o1', 'o1', '09:00', '09:45', 'Arreglo pieza 46', 'booked', { reminder: 'read', confirmation: 'confirmed' }),
  a('du2', 'o1', 'o4', '10:00', '10:30', 'Control post extracción', 'booked', { reminder: 'delivered' }),
  a('du3', 'o1', 'o13', '10:30', '11:00', 'Limpieza', 'cancelled', { reminder: 'read', confirmation: 'cancelled' }),
  a('du4', 'o1', 'o6', '11:00', '12:00', 'Corona pieza 21', 'booked', { reminder: 'manual' }),
  a('du5', 'o2', 'o7', '09:00', '09:30', 'Control de brackets', 'booked', { reminder: 'read', confirmation: 'confirmed' }),
  a('du6', 'o2', 'o10', '09:30', '10:00', 'Control de brackets', 'booked', { reminder: 'sent' }),
  a('du7', 'o2', 'o12', '10:00', '10:30', 'Toma de impresiones', 'booked', { reminder: null }),
];

// Estudios de ejemplo (imágenes ilustrativas incluidas en la app)
const SAMPLE_STUDIES = {
  o1: [
    { id: 'st1', type: 'Radiografía periapical', date: '2026-12-28', tooth: '46', note: 'Caries oclusal profunda, sin compromiso pulpar', name: 'periapical-46.svg', mime: 'image/svg+xml', size: 1183, src: 'estudios/periapical-46.svg', by: 'Dra. Carolina Paz' },
    { id: 'st2', type: 'Análisis de sangre', date: '2026-11-20', note: 'Prequirúrgico extracción 48: coagulograma normal', name: 'analisis-sangre.pdf', mime: 'application/pdf', size: 2092, src: 'estudios/analisis-sangre-ejemplo.pdf', by: 'Recepción' },
    { id: 'st3', type: 'Radiografía panorámica', date: '2026-09-02', note: '48 semiincluido. Conducto en 17', name: 'panoramica.svg', mime: 'image/svg+xml', size: 7630, src: 'estudios/panoramica-ejemplo.svg', by: 'Dra. Carolina Paz' },
  ],
  o2: [
    { id: 'st4', type: 'Radiografía panorámica', date: '2026-10-15', note: 'Control anual', name: 'panoramica.svg', mime: 'image/svg+xml', size: 7630, src: 'estudios/panoramica-ejemplo.svg', by: 'Dra. Carolina Paz' },
  ],
};
DENTAL_PATIENTS.forEach((p) => { if (SAMPLE_STUDIES[p.id]) p.studies = SAMPLE_STUDIES[p.id]; });

// Turnos del resto de la semana (offset = días desde hoy), para ver la agenda semanal
DENTAL_UPCOMING.push(
  a('dw1', 'o1', 'o5', '09:00', '09:30', 'Limpieza', 'booked', { offset: 2 }),
  a('dw2', 'o1', 'o9', '10:00', '10:45', 'Arreglo pieza 36', 'booked', { offset: 2 }),
  a('dw3', 'o1', 'o11', '11:30', '12:00', 'Control', 'booked', { offset: 2 }),
  a('dw4', 'o2', 'o3', '09:30', '10:00', 'Control de ortodoncia', 'booked', { offset: 2 }),
  a('dw5', 'o1', 'o2', '08:30', '09:15', 'Arreglo pieza 36', 'booked', { offset: 3 }),
  a('dw6', 'o1', 'o8', '10:00', '11:00', 'Tratamiento de conducto', 'booked', { offset: 3 }),
  a('dw7', 'o2', 'o10', '11:00', '11:30', 'Control de brackets', 'booked', { offset: 3 }),
  a('dw8', 'o1', 'o13', '09:00', '09:30', 'Limpieza', 'booked', { offset: 4 }),
  a('dw9', 'o1', 'o1', '12:00', '12:45', 'Derivación cirugía 48 · control', 'booked', { offset: 4 }),
  a('dw10', 'o2', 'o7', '10:00', '10:30', 'Control de brackets', 'booked', { offset: 4 }),
  a('dw11', 'o1', 'o6', '09:30', '10:30', 'Prueba de corona 21', 'booked', { offset: 5 }),
  a('dw12', 'o2', 'o12', '09:00', '10:00', 'Colocación de brackets', 'booked', { offset: 5 }),
);

// Nomenclador por obra social: código de la prestación, valor que paga la obra social y coseguro del paciente.
// Los códigos y valores son ILUSTRATIVOS: cada consultorio carga o importa los de su convenio.
const nom = (code, name, service, value, copay = 0) => ({ code, name, service, value, copay });
export const DENTAL_NOMENCLADOR = {
  OSDE: [
    nom('01.01', 'Consulta. Examen, diagnóstico y plan de tratamiento', 'consulta', 9500),
    nom('01.04', 'Consulta de urgencia', null, 11000),
    nom('02.01', 'Obturación con amalgama, cavidad simple', null, 14500),
    nom('02.08', 'Restauración con composite, cavidad simple', 'obturacion', 21000, 3000),
    nom('02.15', 'Reconstrucción de ángulo con composite', null, 26000, 4000),
    nom('03.01', 'Tratamiento de conducto, unirradicular', 'conducto', 62000, 8000),
    nom('03.02', 'Tratamiento de conducto, multirradicular', null, 84000, 12000),
    nom('05.01', 'Tartrectomía y cepillado mecánico', 'limpieza', 15000),
    nom('05.02', 'Topicación con flúor', null, 6000),
    nom('07.01', 'Sellante de fosas y fisuras (por pieza)', 'sellante', 7500),
    nom('09.01', 'Radiografía periapical', 'radiografia', 5200),
    nom('10.01', 'Extracción dentaria simple', 'extraccion', 24000, 2000),
  ],
  'Swiss Medical': [
    nom('SM-0101', 'Consulta y diagnóstico', 'consulta', 10000),
    nom('SM-0208', 'Obturación con composite', 'obturacion', 22000, 3500),
    nom('SM-0501', 'Limpieza y fluor', 'limpieza', 16000),
    nom('SM-0901', 'Radiografía periapical', 'radiografia', 5500),
  ],
};

// Prestaciones ya realizadas, para ver la liquidación del mes
DENTAL_PATIENTS.forEach((p) => {
  if (p.id === 'o5') p.plan = [{ id: 'pz1', tooth: null, service: 'limpieza', faces: [], status: 'realizado', code: '05.01', doneAt: '2026-12-09' }, { id: 'pz2', tooth: 24, service: 'obturacion', faces: ['O', 'D'], status: 'realizado', code: '02.08', doneAt: '2026-12-16' }];
  if (p.id === 'o10') p.plan = [{ id: 'pz3', tooth: 16, service: 'sellante', faces: ['O'], status: 'realizado', code: '07.01', doneAt: '2026-12-11' }, { id: 'pz4', tooth: 26, service: 'sellante', faces: ['O'], status: 'realizado', code: '07.01', doneAt: '2026-12-11' }];
  if (p.id === 'o1') p.plan = (p.plan || []).map((i) => (i.status === 'realizado' ? { ...i, doneAt: i.doneAt || '2026-12-02' } : i));
});
