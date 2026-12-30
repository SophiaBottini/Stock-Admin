// Cobro de Alivia Perio con Mercado Pago y Supabase simulados
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { handle as suscribir } from '../../perio/supabase/functions/perio-suscribir/index.ts';
import { handle as webhook } from '../../perio/supabase/functions/perio-mp-webhook/index.ts';
import { handle as cancelar } from '../../perio/supabase/functions/perio-cancelar/index.ts';

const UID = '22222222-0000-0000-0000-000000000001';
const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service', MP_ACCESS_TOKEN: 'mp-token', MP_WEBHOOK_SECRET: 'secreto', SITE_URL: 'https://perio.test', MP_API_URL: 'https://mp.test' };
const PLANS = { estudiante: { id: 'estudiante', name: 'Estudiante', price_ars: 4990 }, profesional: { id: 'profesional', name: 'Profesional', price_ars: 12990 }, gratis: { id: 'gratis', name: 'Gratis', price_ars: 0 } };

// Base y Mercado Pago en memoria
function world({ account = { plan: 'gratis', status: 'free', mp_preapproval_id: null, period_end: null }, preapprovals = {}, payments = {}, mpFails = false } = {}) {
  const st = { account: { ...account }, preapprovals: { ...preapprovals }, payments: [], mp: [], db: [] };
  globalThis.fetch = async (url, init = {}) => {
    const s = String(url); const method = init.method || 'GET'; const body = init.body ? JSON.parse(init.body) : null;
    const res = (status, b) => new Response(JSON.stringify(b), { status });
    if (s.startsWith(env.MP_API_URL)) {
      const u = s.slice(env.MP_API_URL.length); st.mp.push({ u, method, body, auth: init.headers?.Authorization });
      if (mpFails) return res(500, { message: 'error' });
      if (u === '/preapproval' && method === 'POST') { const id = `pre-${Object.keys(st.preapprovals).length + 1}`; st.preapprovals[id] = { id, status: 'pending', ...body }; return res(201, { id, init_point: `https://mp.test/checkout/${id}` }); }
      let m = u.match(/^\/preapproval\/([^/?]+)$/);
      if (m) { const p = st.preapprovals[m[1]]; if (!p) return res(404, {}); if (method === 'PUT') Object.assign(p, body); return res(200, p); }
      m = u.match(/^\/authorized_payments\/([^/?]+)$/);
      if (m) return payments[m[1]] ? res(200, payments[m[1]]) : res(404, {});
      return res(404, {});
    }
    const u = s.replace(env.SUPABASE_URL, ''); st.db.push({ u, method, body });
    if (u === '/auth/v1/user') return init.headers?.Authorization === 'Bearer jwt' ? res(200, { id: UID, email: 'ana@prueba.test' }) : res(401, {});
    if (u.startsWith('/rest/v1/perio_plans')) { const id = decodeURIComponent((u.match(/id=eq\.([^&]*)/) || [])[1] || ''); return res(200, PLANS[id] ? [PLANS[id]] : []); }
    if (u.startsWith('/rest/v1/perio_accounts')) {
      if (method === 'POST') return res(201, []);
      if (method === 'PATCH') { if (u.includes(UID)) Object.assign(st.account, body); return res(200, [st.account]); }
      return res(200, u.includes(UID) ? [st.account] : []);
    }
    if (u.startsWith('/rest/v1/perio_payments')) { st.payments.push(body); return res(201, []); }
    return res(404, {});
  };
  return st;
}
const post = (path, b, auth = 'Bearer jwt') => new Request(`https://x/functions/v1/${path}`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

// Aviso firmado como lo firma Mercado Pago
function notice(type, id, { secret = env.MP_WEBHOOK_SECRET, tamper = false } = {}) {
  const ts = String(Date.now()); const reqId = crypto.randomUUID();
  const v1 = crypto.createHmac('sha256', secret).update(`id:${id.toLowerCase()};request-id:${reqId};ts:${ts};`).digest('hex');
  return new Request(`https://x/functions/v1/perio-mp-webhook?data.id=${tamper ? 'otro' : id}&type=${type}`, {
    method: 'POST', headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': reqId, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, data: { id } }),
  });
}

test('suscribirse: sin sesión no', async () => {
  world();
  assert.equal((await suscribir(post('perio-suscribir', { plan: 'estudiante' }, ''), env)).status, 401);
});

test('suscribirse: no acepta planes inexistentes ni el gratis', async () => {
  world();
  assert.equal((await suscribir(post('perio-suscribir', { plan: 'vip' }), env)).status, 400);
  assert.equal((await suscribir(post('perio-suscribir', { plan: 'gratis' }), env)).status, 400);
});

test('suscribirse: crea la suscripción mensual en pesos y devuelve el link de pago', async () => {
  const st = world();
  const r = await suscribir(post('perio-suscribir', { plan: 'estudiante', payer_email: 'Ana.MP@Correo.com' }), env);
  assert.equal(r.status, 200);
  assert.match((await r.json()).init_point, /checkout\/pre-1/);
  const call = st.mp.find((c) => c.u === '/preapproval');
  assert.equal(call.auth, 'Bearer mp-token');
  assert.equal(call.body.payer_email, 'ana.mp@correo.com');
  assert.equal(call.body.external_reference, `${UID}|estudiante`);
  assert.deepEqual(call.body.auto_recurring, { frequency: 1, frequency_type: 'months', transaction_amount: 4990, currency_id: 'ARS' });
  assert.equal(call.body.back_url, 'https://perio.test/pago');
  assert.equal(st.account.status, 'pending');
  assert.equal(st.account.plan, 'gratis', 'el plan no cambia hasta que Mercado Pago confirme');
});

test('suscribirse: si ya paga, cambia el plan y el monto sin volver a pedir la tarjeta', async () => {
  const st = world({ account: { plan: 'estudiante', status: 'authorized', mp_preapproval_id: 'pre-9' }, preapprovals: { 'pre-9': { id: 'pre-9', status: 'authorized' } } });
  const r = await suscribir(post('perio-suscribir', { plan: 'profesional' }), env);
  assert.equal(r.status, 200);
  assert.equal(st.preapprovals['pre-9'].auto_recurring.transaction_amount, 12990);
  assert.equal(st.account.plan, 'profesional');
  assert.equal((await suscribir(post('perio-suscribir', { plan: 'profesional' }), env)).status, 409);
});

test('suscribirse: si Mercado Pago falla, avisa sin cambiar nada', async () => {
  const st = world({ mpFails: true });
  assert.equal((await suscribir(post('perio-suscribir', { plan: 'estudiante' }), env)).status, 502);
  assert.equal(st.account.status, 'free');
});

test('webhook: rechaza avisos sin firma válida', async () => {
  const st = world({ preapprovals: { 'pre-1': { id: 'pre-1', status: 'authorized', external_reference: `${UID}|profesional` } } });
  assert.equal((await webhook(notice('subscription_preapproval', 'pre-1', { secret: 'otra' }), env)).status, 401);
  assert.equal((await webhook(notice('subscription_preapproval', 'pre-1', { tamper: true }), env)).status, 401);
  const sinFirma = new Request('https://x/f?data.id=pre-1&type=subscription_preapproval', { method: 'POST', body: '{}' });
  assert.equal((await webhook(sinFirma, env)).status, 401);
  assert.equal(st.account.plan, 'gratis');
});

test('webhook: suscripción autorizada activa el plan con el dato real de Mercado Pago', async () => {
  const next = new Date(Date.now() + 30 * 86400000).toISOString();
  const st = world({ account: { plan: 'gratis', status: 'pending' }, preapprovals: { 'pre-1': { id: 'pre-1', status: 'authorized', external_reference: `${UID}|estudiante`, next_payment_date: next } } });
  const r = await webhook(notice('subscription_preapproval', 'pre-1'), env);
  assert.equal(r.status, 200);
  assert.deepEqual({ plan: st.account.plan, status: st.account.status, pre: st.account.mp_preapproval_id, end: st.account.period_end },
    { plan: 'estudiante', status: 'authorized', pre: 'pre-1', end: next });
  // El mismo aviso otra vez no cambia nada
  await webhook(notice('subscription_preapproval', 'pre-1'), env);
  assert.equal(st.account.plan, 'estudiante');
});

test('webhook: baja y pausa conservan el plan hasta fin de lo pagado', async () => {
  const end = new Date(Date.now() + 10 * 86400000).toISOString();
  const st = world({ account: { plan: 'estudiante', status: 'authorized', mp_preapproval_id: 'pre-1', period_end: end }, preapprovals: { 'pre-1': { id: 'pre-1', status: 'cancelled', external_reference: `${UID}|estudiante` } } });
  await webhook(notice('subscription_preapproval', 'pre-1'), env);
  assert.deepEqual({ plan: st.account.plan, status: st.account.status, end: st.account.period_end }, { plan: 'estudiante', status: 'cancelled', end });
});

test('webhook: ignora avisos de una suscripción vieja y planes inventados', async () => {
  const st = world({ account: { plan: 'profesional', status: 'authorized', mp_preapproval_id: 'pre-2' }, preapprovals: {
    'pre-1': { id: 'pre-1', status: 'cancelled', external_reference: `${UID}|estudiante` },
    'pre-3': { id: 'pre-3', status: 'authorized', external_reference: `${UID}|vip` } } });
  assert.equal((await (await webhook(notice('subscription_preapproval', 'pre-1'), env)).json()).ignored, 'suscripción vieja');
  assert.equal((await (await webhook(notice('subscription_preapproval', 'pre-3'), env)).json()).ignored, 'plan desconocido');
  assert.equal(st.account.status, 'authorized');
  assert.equal(st.account.plan, 'profesional');
});

test('webhook: una nueva suscripción autorizada da de baja la anterior para no cobrar dos veces', async () => {
  const st = world({ account: { plan: 'estudiante', status: 'authorized', mp_preapproval_id: 'pre-1' }, preapprovals: {
    'pre-1': { id: 'pre-1', status: 'authorized', external_reference: `${UID}|estudiante` },
    'pre-2': { id: 'pre-2', status: 'authorized', external_reference: `${UID}|profesional` } } });
  await webhook(notice('subscription_preapproval', 'pre-2'), env);
  assert.equal(st.preapprovals['pre-1'].status, 'cancelled');
  assert.deepEqual({ plan: st.account.plan, pre: st.account.mp_preapproval_id }, { plan: 'profesional', pre: 'pre-2' });
});

test('webhook: registra cada cobro y extiende el período cuando se aprueba', async () => {
  const next = new Date(Date.now() + 31 * 86400000).toISOString();
  const st = world({ account: { plan: 'estudiante', status: 'authorized', mp_preapproval_id: 'pre-1', period_end: new Date().toISOString() },
    preapprovals: { 'pre-1': { id: 'pre-1', status: 'authorized', external_reference: `${UID}|estudiante`, next_payment_date: next } },
    payments: { 77: { id: 77, preapproval_id: 'pre-1', transaction_amount: 4990, status: 'processed', payment: { status: 'approved' }, debit_date: '2027-01-30T10:00:00Z' } } });
  const r = await webhook(notice('subscription_authorized_payment', '77'), env);
  assert.equal(r.status, 200);
  assert.deepEqual(st.payments[0], { id: '77', user_id: UID, preapproval_id: 'pre-1', amount: 4990, status: 'approved', paid_at: '2027-01-30T10:00:00Z' });
  assert.equal(st.account.period_end, next);
});

test('webhook: otros avisos se ignoran sin error', async () => {
  world();
  const r = await webhook(notice('payment', '123'), env);
  assert.equal(r.status, 200);
});

test('cancelar: la da de baja en Mercado Pago y conserva el plan hasta fin de mes', async () => {
  const end = new Date(Date.now() + 12 * 86400000).toISOString();
  const st = world({ account: { plan: 'estudiante', status: 'authorized', mp_preapproval_id: 'pre-1', period_end: end }, preapprovals: { 'pre-1': { id: 'pre-1', status: 'authorized' } } });
  const r = await cancelar(post('perio-cancelar', {}), env);
  assert.equal(r.status, 200);
  assert.equal(st.preapprovals['pre-1'].status, 'cancelled');
  assert.deepEqual({ plan: st.account.plan, status: st.account.status, end: st.account.period_end }, { plan: 'estudiante', status: 'cancelled', end });
});

test('cancelar: sin suscripción activa no hace nada', async () => {
  const st = world();
  assert.equal((await cancelar(post('perio-cancelar', {}), env)).status, 400);
  assert.equal(st.mp.length, 0);
});
