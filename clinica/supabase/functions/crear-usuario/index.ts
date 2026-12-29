// Alta de usuarios con mail y contraseña inicial, hecha por quien administra el equipo de la clínica.
// También le pone una contraseña nueva a alguien que se la olvidó.
// Archivo autocontenido: se puede pegar tal cual en el editor de funciones de Supabase.
//
// POST /functions/v1/crear-usuario   (con la sesión del administrador en Authorization)
//   { action: 'create', email, password, full_name, role, professional_id?, is_admin? }
//   { action: 'reset', user_id, password }
// La persona entra con esa contraseña y el sistema le pide cambiarla la primera vez.

const ROLES = ['medico', 'recepcion', 'administracion'];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export async function handle(req, env) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' });

  const url = env.SUPABASE_URL;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const admin = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };
  const call = async (path, init = {}) => {
    const r = await fetch(url + path, { ...init, headers: { ...admin, ...(init.headers || {}) } });
    const text = await r.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { ok: r.ok, status: r.status, body };
  };

  // 1. Quién llama: tiene que tener sesión y administrar el equipo de su clínica
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { error: 'Tenés que iniciar sesión.' });
  const me = await fetch(url + '/auth/v1/user', { headers: { apikey: service, Authorization: `Bearer ${jwt}` } });
  if (!me.ok) return json(401, { error: 'Tu sesión venció. Volvé a ingresar.' });
  const caller = await me.json();
  const mem = await call(`/rest/v1/members?user_id=eq.${caller.id}&select=clinic_id,is_admin&limit=1`);
  const clinicId = mem.body?.[0]?.clinic_id;
  if (!clinicId || !mem.body[0].is_admin) return json(403, { error: 'Solo quien administra el equipo puede crear usuarios.' });

  let input;
  try { input = await req.json(); } catch { return json(400, { error: 'Pedido inválido.' }); }
  const password = String(input.password || '');
  if (password.length < 8) return json(400, { error: 'La contraseña tiene que tener al menos 8 caracteres.' });

  // 2a. Contraseña nueva para alguien de la misma clínica
  if (input.action === 'reset') {
    const target = await call(`/rest/v1/members?user_id=eq.${encodeURIComponent(input.user_id || '')}&clinic_id=eq.${clinicId}&select=user_id`);
    if (!target.body?.length) return json(404, { error: 'Ese usuario no es de tu clínica.' });
    const r = await call(`/auth/v1/admin/users/${input.user_id}`, {
      method: 'PUT', body: JSON.stringify({ password, user_metadata: { must_change_password: true } }),
    });
    if (!r.ok) return json(400, { error: 'No se pudo cambiar la contraseña.' });
    return json(200, { ok: true });
  }

  // 2b. Usuario nuevo
  const email = String(input.email || '').trim().toLowerCase();
  const fullName = String(input.full_name || '').trim();
  const role = String(input.role || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'El mail no es válido.' });
  if (!fullName) return json(400, { error: 'Falta el nombre.' });
  if (!ROLES.includes(role)) return json(400, { error: 'El rol no es válido.' });
  const professionalId = role === 'medico' ? String(input.professional_id || '') : null;
  if (role === 'medico') {
    const pro = await call(`/rest/v1/professionals?id=eq.${encodeURIComponent(professionalId)}&clinic_id=eq.${clinicId}&select=id`);
    if (!pro.body?.length) return json(400, { error: 'Elegí qué profesional de la agenda es esta persona.' });
  }

  const created = await call('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: fullName, must_change_password: true } }),
  });
  if (!created.ok) {
    const msg = JSON.stringify(created.body || '');
    if (created.status === 422 || /already|registered|exists/i.test(msg)) return json(409, { error: 'Ya hay un usuario con ese mail.' });
    return json(400, { error: 'No se pudo crear el usuario.' });
  }
  const userId = created.body.id || created.body.user?.id;
  const ins = await call('/rest/v1/members', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ clinic_id: clinicId, user_id: userId, role, is_admin: !!input.is_admin, professional_id: professionalId, full_name: fullName }),
  });
  if (!ins.ok) {
    await call(`/auth/v1/admin/users/${userId}`, { method: 'DELETE' }); // no dejar usuarios sueltos
    return json(400, { error: 'No se pudo sumar el usuario a la clínica.' });
  }
  return json(200, { ok: true, user_id: userId });
}

// En Supabase (Deno). En las pruebas con Node esta línea no corre.
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, Deno.env.toObject()));
