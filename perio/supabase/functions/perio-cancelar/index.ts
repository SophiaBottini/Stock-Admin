// Alivia Perio · Dar de baja la suscripción.
// La cancela en Mercado Pago (no se cobra más) y la cuenta sigue con su plan hasta el fin de lo pagado.
// Archivo autocontenido: se puede pegar tal cual en el editor de funciones de Supabase.
//
// POST /functions/v1/perio-cancelar   (con la sesión de la persona en Authorization)
// Variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MP_ACCESS_TOKEN

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export async function handle(req, env) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' });
  if (!env.MP_ACCESS_TOKEN) return json(500, { error: 'Falta configurar MP_ACCESS_TOKEN.' });

  const url = env.SUPABASE_URL;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const mpBase = env.MP_API_URL || 'https://api.mercadopago.com';
  const headers = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { error: 'Tenés que iniciar sesión.' });
  const me = await fetch(url + '/auth/v1/user', { headers: { apikey: service, Authorization: `Bearer ${jwt}` } });
  if (!me.ok) return json(401, { error: 'Tu sesión venció. Volvé a ingresar.' });
  const user = await me.json();

  const r = await fetch(`${url}/rest/v1/perio_accounts?user_id=eq.${user.id}&select=status,mp_preapproval_id,period_end`, { headers });
  const acc = (await r.json())?.[0];
  if (!acc?.mp_preapproval_id || !['authorized', 'paused'].includes(acc.status)) return json(400, { error: 'No tenés una suscripción activa.' });

  const mp = await fetch(`${mpBase}/preapproval/${acc.mp_preapproval_id}`, {
    method: 'PUT', headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'cancelled' }),
  });
  if (!mp.ok) return json(502, { error: 'Mercado Pago no permitió darla de baja. Probá de nuevo en un rato.' });

  await fetch(`${url}/rest/v1/perio_accounts?user_id=eq.${user.id}`, {
    method: 'PATCH', headers, body: JSON.stringify({ status: 'cancelled', updated_at: new Date().toISOString() }),
  });
  return json(200, { cancelled: true, until: acc.period_end });
}

if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, Deno.env.toObject()));
