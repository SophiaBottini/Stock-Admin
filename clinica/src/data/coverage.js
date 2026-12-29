// Coberturas: obras sociales y prepagas, con sus planes.
// `token: true` = la prepaga pide un código de validación (token) por cada atención.
// El paciente lo genera en la app de su prepaga y recepción lo carga al registrar la llegada.
export const COVERAGES = [
  { name: 'Particular' },
  { name: 'OSDE', plans: ['210', '310', '410', '450', '510'], token: true },
  { name: 'Swiss Medical', plans: ['SMG02', 'SMG10', 'SMG20', 'SMG30', 'SMG40', 'SMG50'], token: true },
  { name: 'Galeno', plans: ['220', '330', '440', '550'], token: true },
  { name: 'Medifé', plans: ['Bronce', 'Plata', 'Oro', 'Platinum'], token: true },
  { name: 'Sancor Salud', plans: ['1000', '2000', '3000', '4000', '5000'], token: true },
  { name: 'OMINT', plans: ['Global', 'Clásico', 'Premium'], token: true },
  { name: 'PAMI' },
  { name: 'IOMA' },
  { name: 'OSECAC' },
  { name: 'Otra' },
];

export const coverageByName = (name) => COVERAGES.find((c) => c.name === name);

// Cobertura del paciente. Los pacientes viejos solo tienen el texto "OSDE 310".
export function coverageOf(p) {
  if (p.coverage?.name) return p.coverage;
  const text = p.insurance || 'Particular';
  const c = [...COVERAGES].sort((a, b) => b.name.length - a.name.length).find((x) => text.startsWith(x.name));
  return { name: c ? c.name : 'Otra', plan: c ? text.slice(c.name.length).trim() : text, member: '' };
}

export const insuranceLabel = (c) => [c.name, c.plan].filter(Boolean).join(' ');
export const needsToken = (p) => !!coverageByName(coverageOf(p).name)?.token;
