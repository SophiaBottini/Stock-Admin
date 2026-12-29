// Demo personalizada para Odontología Dreyer (San Isidro). Se arma con VITE_CLINIC=dreyer.
// Toma la demo odontológica y le pone los datos públicos del consultorio (nombre, dirección, profesionales
// y tratamientos de su página). Los pacientes, turnos y fichas siguen siendo ficticios.

export const DREYER = import.meta.env.VITE_CLINIC === 'dreyer';

const DOCTORS = [
  { id: 'o1', name: 'Dr. Cristian Dreyer', initials: 'CD', specialty: 'Implantes', room: 'Consultorio 1', color: 'blue', prefix: 'A' },
  { id: 'o2', name: 'Dra. Mariel', initials: 'MA', specialty: 'Odontología', room: 'Consultorio 2', color: 'violet', prefix: 'B' },
  { id: 'o3', name: 'Dr. Matías Franckiewicz', initials: 'MF', specialty: 'Odontología', room: 'Consultorio 3', color: 'green', prefix: 'C' },
  { id: 'o4', name: 'Dr. Oliva', initials: 'OL', specialty: 'Odontología', room: 'Consultorio 4', color: 'blue', prefix: 'D' },
];

// Lo que se puede reservar por el bot, con los tratamientos de su página
const BOT_SERVICES = [
  { id: 'consulta', name: 'Consulta y diagnóstico', minutes: 30 },
  { id: 'limpieza', name: 'Limpieza con Aquacare', minutes: 45 },
  { id: 'alineadores', name: 'Ortodoncia invisible', minutes: 30 },
  { id: 'implantes', name: 'Evaluación de implantes', minutes: 30, specialty: 'Implantes' },
  { id: 'estetica', name: 'Carillas o diseño de sonrisa', minutes: 45 },
  { id: 'blanqueamiento', name: 'Blanqueamiento', minutes: 60 },
  { id: 'urgencia', name: 'Dolor o urgencia', minutes: 30, urgent: true },
];

// Reparte parte de los turnos de ejemplo entre los cuatro profesionales (sin superposiciones:
// cada uno recibe turnos que ya no se pisaban entre sí)
const spread = (list) => {
  const count = { o1: 0, o2: 0 };
  return list.map((a) => {
    if (a.mode === 'break' || !(a.doctorId in count)) return a;
    count[a.doctorId] += 1;
    if (count[a.doctorId] % 2 === 0) return { ...a, doctorId: a.doctorId === 'o1' ? 'o3' : 'o4' };
    return a;
  });
};

export function dreyerData(data) {
  const lunch = data.appointments.filter((a) => a.mode === 'break');
  return {
    ...data,
    clinic: {
      ...data.clinic,
      name: 'Odontología Dreyer',
      city: 'San Isidro',
      address: 'Godoy Cruz 41, San Isidro',
      phone: '',
      preparedFor: true,
      bookingBot: false, // el consultorio pidió que el bot solo mande los recordatorios
      botServices: BOT_SERVICES,
      botCoverages: ['OSDE', 'Swiss Medical'],
    },
    doctors: DOCTORS,
    appointments: [
      ...spread(data.appointments),
      ...lunch.map((a) => ({ ...a, id: `${a.id}-o3`, doctorId: 'o3' })),
    ],
    upcoming: spread(data.upcoming || []),
  };
}
