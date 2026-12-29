// Utilidades compartidas entre la app (navegador) y las Edge Functions (Deno).
// Sin dependencias: funciona igual en los dos lados.

// Normaliza un teléfono argentino al formato de WhatsApp: 549 + código de área + número,
// sin el 0 del área ni el 15 del celular. Devuelve null si no parece un número válido.
// Misma regla que public.phone_norm() en supabase/recordatorios.sql.
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('54') && d.length >= 12) {
    d = d.slice(2);
    if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  }
  if (d.startsWith('0')) d = d.slice(1);
  if (d.length === 12) {
    for (const i of [2, 3, 4]) {
      if (d.slice(i, i + 2) === '15') { d = d.slice(0, i) + d.slice(i + 2); break; }
    }
  }
  return d.length === 10 ? `549${d}` : null;
}

// "2026-12-29" → "martes 29/12"
export function dayLabel(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const wd = d.toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'UTC' });
  const dm = d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  return `${wd} ${dm}`;
}

export const DEFAULT_REMINDER_TEXT =
  'Hola {paciente}, te recordamos tu turno en {clinica} el {fecha} a las {hora} con {profesional}. {direccion}¿Nos confirmás si venís? Respondé SÍ o NO.';

// Arma el texto del recordatorio reemplazando {paciente}, {clinica}, {fecha}, {hora}, {profesional}, {direccion}
export function reminderText(template, v) {
  const first = String(v.patient || '').trim().split(/\s+/)[0] || '';
  const vars = {
    paciente: first,
    clinica: v.clinic || '',
    fecha: v.day ? dayLabel(v.day) : '',
    hora: String(v.time || '').slice(0, 5),
    profesional: v.professional || '',
    direccion: v.address ? `Dirección: ${v.address}. ` : '',
  };
  return String(template || DEFAULT_REMINDER_TEXT).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)).replace(/\s+/g, ' ').trim();
}

// Enlace para abrir WhatsApp (web o celular) con el mensaje ya escrito
export const waLink = (phone, text) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
