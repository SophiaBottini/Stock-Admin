// Planes de Alivia. Es la misma regla que aplica la base en supabase/planes.sql (plan_features):
// si cambia una, hay que cambiar la otra (lo controla tests/plans.test.mjs).
export const PLAN_LABEL = { prueba: 'Prueba gratis', esencial: 'Esencial', profesional: 'Profesional', premium: 'Premium' };

export const PLAN_FEATURES = {
  esencial: [],
  profesional: ['recordatorios', 'perio', 'nomenclador'],
  premium: ['recordatorios', 'perio', 'nomenclador', 'bot', 'soporte_prioritario'],
  prueba: ['recordatorios', 'perio', 'nomenclador', 'bot'],
};

// Desde qué plan viene incluida cada función
export const FEATURE_PLAN = { recordatorios: 'profesional', perio: 'profesional', nomenclador: 'profesional', bot: 'premium' };
export const FEATURE_LABEL = { recordatorios: 'Los recordatorios por WhatsApp', perio: 'El periodontograma', nomenclador: 'El nomenclador y la liquidación', bot: 'El bot de turnos' };

const DAY = 86400000;

// Estado del plan de una clínica. Sin plan (demo, o base sin planes.sql) se trata como completo y sin vencimiento.
export function planStatus(plan, activeUntil, now = Date.now()) {
  if (!plan) return { plan: null, label: '', active: true, daysLeft: null, features: PLAN_FEATURES.premium, limited: false };
  const until = activeUntil ? Date.parse(activeUntil) : NaN;
  const active = Number.isNaN(until) ? true : until > now;
  const daysLeft = Number.isNaN(until) ? null : Math.max(0, Math.ceil((until - now) / DAY));
  return { plan, label: PLAN_LABEL[plan] || plan, active, daysLeft, until: Number.isNaN(until) ? null : new Date(until), features: PLAN_FEATURES[plan] || [], limited: true };
}

export const hasFeature = (status, feature) => !status || !status.limited || (status.active && status.features.includes(feature));
