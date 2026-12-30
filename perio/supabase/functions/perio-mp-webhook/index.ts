// Alivia Perio · Avisos de Mercado Pago (webhook).
// Mercado Pago avisa cuando una suscripción se autoriza, se pausa o se da de baja, y cada vez que cobra.
// Esta función verifica la firma del aviso, consulta el dato real en Mercado Pago (nunca confía en el
// cuerpo del aviso) y actualiza el plan de la cuenta. Es idempotente: el mismo aviso dos veces no cambia nada.
// Archivo autocontenido: se puede pegar tal cual en el editor de funciones de Supabase.
//
// URL para cargar en Mercado Pago → Tus integraciones → Webhooks:
//   https://<proyecto>.supabase.co/functions/v1/perio-mp-webhook
//   Eventos: "Planes y suscripciones" (subscription_preapproval y subscription_authorized_payment)
// Variables: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MP_ACCESS_TOKEN, MP_WEBHOOK_SECRET (la "clave secreta" del webhook)
// Al crear la función en Supabase, desactivá "Enforce JWT verification": Mercado Pago no manda sesión.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = 31 * 24 * 3600 * 1000;

async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const sameText = (a, b) => {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

// Firma de Mercado Pago: x-signature "ts=...,v1=..." sobre "id:<data.id>;request-id:<x-request-id>;ts:<ts>;"
export async function validSignature(req, dataId, secret) {
  const header = req.headers.get('x-signature') || '';
  const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=').map((s) => s.trim())).filter((p) => p.length === 2));
  if (!parts.ts || !parts.v1) return false;
  const reqId = req.headers.get('x-request-id') || '';
  const id = /^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId;
  let manifest = '';
  if (id) manifest += `id:${id};`;
  if (reqId) manifest += `request-id:${reqId};`;
  manifest += `ts:${parts.ts};`;
  return sameText(await hmacHex(secret, manifest), parts.v1.toLowerCase());
}

export async function handle(req, env) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' });
  if (!env.MP_WEBHOOK_SECRET || !env.MP_ACCESS_TOKEN) return json(500, { error: 'Falta configurar MP_WEBHOOK_SECRET y MP_ACCESS_TOKEN.' });

  const q = new URL(req.url).searchParams;
  let body = {};
  try { body = await req.json(); } catch { /* algunos avisos vienen solo con parámetros */ }
  const type = String(body.type || q.get('type') || q.get('topic') || '');
  const dataId = String(q.get('data.id') || body.data?.id || q.get('id') || '');
  if (!(await validSignature(req, dataId, env.MP_WEBHOOK_SECRET))) return json(401, { error: 'Firma inválida' });
  if (!dataId) return json(200, { ignored: 'sin id' });

  const url = env.SUPABASE_URL;
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const mpBase = env.MP_API_URL || 'https://api.mercadopago.com';
  const db = async (path, init = {}) => {
    const r = await fetch(url + path, { ...init, headers: { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    const text = await r.text();
    let b = null; try { b = text ? JSON.parse(text) : null; } catch { b = text; }
    return { ok: r.ok, status: r.status, body: b };
  };
  const mpGet = async (path) => {
    const r = await fetch(mpBase + path, { headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}` } });
    if (!r.ok) return null;
    return r.json();
  };
  const patchAccount = (filter, values) => db(`/rest/v1/perio_accounts?${filter}`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...values, updated_at: new Date().toISOString() }),
  });
  const periodEnd = (p) => {
    const next = p?.next_payment_date ? new Date(p.next_payment_date) : null;
    return next && !Number.isNaN(next.getTime()) && next.getTime() > Date.now() ? next.toISOString() : new Date(Date.now() + MONTH).toISOString();
  };

  // Aplica el estado real de una suscripción a la cuenta que figura en external_reference ("<usuario>|<plan>")
  const applyPreapproval = async (p) => {
    const [uid, planId] = String(p?.external_reference || '').split('|');
    if (!UUID.test(uid || '')) return { ignored: 'sin cuenta' };
    const plan = (await db(`/rest/v1/perio_plans?id=eq.${encodeURIComponent(planId || '')}&select=id`)).body?.[0];
    if (!plan) return { ignored: 'plan desconocido' };
    const acc = (await db(`/rest/v1/perio_accounts?user_id=eq.${uid}&select=status,mp_preapproval_id,period_end`)).body?.[0];
    if (!acc) return { ignored: 'cuenta inexistente' };
    const current = acc.mp_preapproval_id === p.id;
    if (p.status === 'authorized') {
      // Si había otra suscripción al día, se da de baja para no cobrar dos veces
      if (acc.mp_preapproval_id && !current && acc.status === 'authorized') {
        await fetch(`${mpBase}/preapproval/${acc.mp_preapproval_id}`, {
          method: 'PUT', headers: { Authorization: `Bearer ${env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'cancelled' }),
        });
      }
      await patchAccount(`user_id=eq.${uid}`, { plan: plan.id, status: 'authorized', mp_preapproval_id: p.id, period_end: periodEnd(p) });
      return { applied: 'authorized' };
    }
    if (!current) return { ignored: 'suscripción vieja' }; // un aviso de una suscripción que ya no es la de la cuenta
    if (p.status === 'paused' || p.status === 'cancelled') {
      await patchAccount(`user_id=eq.${uid}`, { status: p.status }); // conserva plan y period_end: sigue hasta fin de lo pagado
      return { applied: p.status };
    }
    return { ignored: `estado ${p.status}` };
  };

  if (type === 'subscription_preapproval' || type === 'preapproval') {
    const p = await mpGet(`/preapproval/${encodeURIComponent(dataId)}`);
    if (!p) return json(502, { error: 'No se pudo consultar la suscripción' }); // Mercado Pago reintenta
    return json(200, await applyPreapproval(p));
  }

  if (type === 'subscription_authorized_payment' || type === 'authorized_payment') {
    const pay = await mpGet(`/authorized_payments/${encodeURIComponent(dataId)}`);
    if (!pay) return json(502, { error: 'No se pudo consultar el cobro' });
    const pre = pay.preapproval_id ? await mpGet(`/preapproval/${encodeURIComponent(pay.preapproval_id)}`) : null;
    const [uid] = String(pre?.external_reference || '').split('|');
    await db('/rest/v1/perio_payments', {
      method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({
        id: String(pay.id), user_id: UUID.test(uid || '') ? uid : null, preapproval_id: pay.preapproval_id || null,
        amount: pay.transaction_amount ?? null, status: pay.payment?.status || pay.status || null,
        paid_at: pay.debit_date || pay.date_created || null,
      }),
    });
    // Cobro aprobado: se extiende el período con la próxima fecha de cobro de la suscripción
    if (pre && (pay.payment?.status === 'approved' || pay.status === 'processed') && pre.status === 'authorized') {
      return json(200, await applyPreapproval(pre));
    }
    return json(200, { recorded: true });
  }

  return json(200, { ignored: type || 'sin tipo' });
}

if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, Deno.env.toObject()));
