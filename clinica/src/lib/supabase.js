import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isConfigured = Boolean(url && key);

export const supabase = isConfigured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  : null;

// Mensajes de error en castellano para lo que ve el usuario
export function errorMessage(e) {
  if (!e) return '';
  const m = e.message || String(e);
  if (e.code === '23P01') return 'Ese horario se superpone con otro turno del mismo profesional.';
  if (e.code === '23505') return 'Ese dato ya existe.';
  if (e.code === '42501' || /row-level security|Sin permiso/i.test(m)) return 'No tenés permiso para hacer esto.';
  if (/Invalid login credentials/i.test(m)) return 'El mail o la contraseña no son correctos.';
  if (/Email not confirmed/i.test(m)) return 'Todavía no confirmaste tu mail. Revisá tu bandeja de entrada.';
  if (/User already registered/i.test(m)) return 'Ya hay una cuenta con ese mail. Probá ingresar.';
  if (/Password should be at least/i.test(m)) return 'La contraseña tiene que tener al menos 8 caracteres.';
  if (/rate limit/i.test(m)) return 'Hubo demasiados intentos. Esperá unos minutos y probá de nuevo.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'No hay conexión con el servidor. Revisá tu internet.';
  return m;
}
