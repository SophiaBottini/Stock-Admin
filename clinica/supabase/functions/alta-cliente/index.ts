// Alta de un cliente nuevo desde el panel de Cardo: crea el usuario de quien administra la clínica
// (con contraseña inicial que se cambia al entrar) y su clínica con el plan y la fecha elegidos.
// Solo la puede usar alguien de la tabla platform_admins.
// Archivo autocontenido: se puede pegar tal cual en el editor de funciones de Supabase.
//
// POST /functions/v1/alta-cliente   (con la sesión de Cardo en Authorization)
//   { email, password, full_name, clinic_name, city, specialty: 'odontologia'|'medicina',
//     is_professional, plan: 'prueba'|'esencial'|'profesional'|'premium', until: 'AAAA-MM-DD' }

const PLANS = ['prueba', 'esencial', 'profesional', 'premium'];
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

  // 1. Quién llama: tiene que ser de Cardo
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { error: 'Tenés que iniciar sesión.' });
  const me = await fetch(url + '/auth/v1/user', { headers: { apikey: service, Authorization: `Bearer ${jwt}` } });
  if (!me.ok) return json(401, { error: 'Tu sesión venció. Volvé a ingresar.' });
  const caller = await me.json();
  const pa = await call(`/rest/v1/platform_admins?user_id=eq.${caller.id}&select=user_id`);
  if (!pa.body?.length) return json(403, { error: 'Solo Cardo puede dar de alta clientes.' });

  // 2. Datos
  let input;
  try { input = await req.json(); } catch { return json(400, { error: 'Pedido inválido.' }); }
  const email = String(input.email || '').trim().toLowerCase();
  const password = String(input.password || '');
  const fullName = String(input.full_name || '').trim();
  const clinicName = String(input.clinic_name || '').trim();
  const city = String(input.city || '').trim();
  const specialty = input.specialty === 'medicina' ? 'medicina' : 'odontologia';
  const plan = String(input.plan || 'prueba');
  const until = new Date(`${String(input.until || '')}T23:59:59-03:00`);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(400, { error: 'El mail no es válido.' });
  if (password.length < 8) return json(400, { error: 'La contraseña tiene que tener al menos 8 caracteres.' });
  if (fullName.length < 2) return json(400, { error: 'Falta el nombre de quien administra.' });
  if (clinicName.length < 2) return json(400, { error: 'Falta el nombre del consultorio.' });
  if (!PLANS.includes(plan)) return json(400, { error: 'El plan no es válido.' });
  if (Number.isNaN(until.getTime()) || until.getTime() < Date.now()) return json(400, { error: 'La fecha tiene que ser futura.' });

  // 3. Usuario y clínica (si la clínica falla, se borra el usuario para no dejarlo suelto)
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
  const clinic = await call('/rest/v1/rpc/admin_create_clinic', {
    method: 'POST',
    body: JSON.stringify({
      owner: userId, clinic_name: clinicName, city, full_name: fullName, specialty,
      is_professional: input.is_professional !== false, new_plan: plan, until: until.toISOString(),
    }),
  });
  if (!clinic.ok) {
    await call(`/auth/v1/admin/users/${userId}`, { method: 'DELETE' });
    return json(400, { error: 'No se pudo crear la clínica.' });
  }
  return json(200, { ok: true, user_id: userId, clinic_id: clinic.body });
}

// En Supabase (Deno). En las pruebas con Node esta línea no corre.
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, Deno.env.toObject()));
