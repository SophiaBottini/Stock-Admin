// Alivia Perio · Suscribirse a un plan o cambiar de plan.
// Crea la suscripción mensual en Mercado Pago y devuelve el link de pago (init_point).
// Si ya tiene una suscripción al día, le cambia el monto y el plan en el momento.
// Archivo autocontenido: se puede pegar tal cual en el editor de funciones de Supabase.
//
// POST /functions/v1/perio-suscribir   (con la sesión de la persona en Authorization)
//   { plan: 'estudiante' | 'profesional', payer_email?: 'mail de su cuenta de Mercado Pago' }
// Variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (las pone Supabase), MP_ACCESS_TOKEN, SITE_URL

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function handle(req, env) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' });
  if (!env.MP_ACCESS_TOKEN || !env.SITE_URL) return json(500, { error: 'Falta configurar el cobro (MP_ACCESS_TOKEN y SITE_URL).' });

  const url = env.SUPABASE_URL;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const mpBase = env.MP_API_URL || 'https://api.mercadopago.com';
  const db = async (path, init = {}) => {
    const r = await fetch(url + path, { ...init, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    const text = await r.text();
    let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { ok: r.ok, status: r.status, body };
  };
  const mp = async (path, method, body) => {
    const r = await fetch(mpBase + path, {
      method,
      headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': crypto.randomUUID() },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null; try { data = await r.json(); } catch { /* sin cuerpo */ }
    return { ok: r.ok, status: r.status, body: data };
  };

  // Quién es
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json(401, { error: 'Tenés que iniciar sesión.' });
  const me = await fetch(url + '/auth/v1/user', { headers: { apikey: service, Authorization: `Bearer ${jwt}` } });
  if (!me.ok) return json(401, { error: 'Tu sesión venció. Volvé a ingresar.' });
  const user = await me.json();

  let input;
  try { input = await req.json(); } catch { return json(400, { error: 'Pedido inválido.' }); }
  const planId = String(input.plan || '');
  const payer = String(input.payer_email || user.email || '').trim().toLowerCase();
  if (!EMAIL.test(payer)) return json(400, { error: 'El mail de Mercado Pago no es válido.' });

  const plans = await db(`/rest/v1/perio_plans?id=eq.${encodeURIComponent(planId)}&active=eq.true&select=id,name,price_ars`);
  const plan = plans.body?.[0];
  if (!plan || !(Number(plan.price_ars) > 0)) return json(400, { error: 'Ese plan no existe.' });
  const amount = Number(plan.price_ars);

  await db('/rest/v1/perio_accounts', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ user_id: user.id }) });
  const acc = (await db(`/rest/v1/perio_accounts?user_id=eq.${user.id}&select=plan,status,mp_preapproval_id`)).body?.[0];
  const reason = `Alivia Perio · Plan ${plan.name}`;
  const reference = `${user.id}|${plan.id}`;

  // Ya paga una suscripción: se cambia el monto y el plan, sin volver a pedir la tarjeta
  if (acc?.status === 'authorized' && acc.mp_preapproval_id) {
    if (acc.plan === plan.id) return json(409, { error: 'Ya tenés ese plan.' });
    const upd = await mp(`/preapproval/${acc.mp_preapproval_id}`, 'PUT', {
      reason, external_reference: reference, auto_recurring: { transaction_amount: amount, currency_id: 'ARS' },
    });
    if (!upd.ok) return json(502, { error: 'Mercado Pago no permitió cambiar el plan. Probá de nuevo en un rato.' });
    await db(`/rest/v1/perio_accounts?user_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ plan: plan.id, updated_at: new Date().toISOString() }) });
    return json(200, { changed: true, plan: plan.id });
  }

  // Suscripción nueva: Mercado Pago la confirma por el aviso (webhook) cuando se autoriza el primer pago
  const created = await mp('/preapproval', 'POST', {
    reason,
    external_reference: reference,
    payer_email: payer,
    back_url: `${env.SITE_URL.replace(/\/$/, '')}/pago`,
    auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: amount, currency_id: 'ARS' },
    status: 'pending',
  });
  if (!created.ok || !created.body?.init_point) {
    const msg = JSON.stringify(created.body || '');
    if (/payer_email|email/i.test(msg)) return json(400, { error: 'Mercado Pago no aceptó ese mail. Usá el mail de tu cuenta de Mercado Pago.' });
    return json(502, { error: 'No se pudo iniciar el pago con Mercado Pago. Probá de nuevo en un rato.' });
  }
  if (!acc || acc.status === 'free') {
    await db(`/rest/v1/perio_accounts?user_id=eq.${user.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'pending', updated_at: new Date().toISOString() }) });
  }
  return json(200, { init_point: created.body.init_point });
}

// En Supabase (Deno) se publica así; en las pruebas se importa handle()
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, Deno.env.toObject()));
