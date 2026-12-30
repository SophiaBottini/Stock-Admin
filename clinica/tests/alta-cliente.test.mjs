// Alta de clientes desde el panel de Cardo, con Supabase simulado
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../supabase/functions/alta-cliente/index.ts';

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
const body = { email: 'Duenia@Consultorio.com', password: 'Inicial123', full_name: 'Dra. Ana', clinic_name: 'Consultorio Ana', city: 'CABA', specialty: 'odontologia', plan: 'premium', until: future };

function mock({ admin = true, clinicOk = true } = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url).replace(env.SUPABASE_URL, ''); calls.push({ u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    const res = (status, b) => new Response(JSON.stringify(b), { status });
    if (u === '/auth/v1/user') return res(200, { id: 'cardo-1' });
    if (u.startsWith('/rest/v1/platform_admins')) return res(200, admin ? [{ user_id: 'cardo-1' }] : []);
    if (u === '/auth/v1/admin/users' && init.method === 'POST') return res(200, { id: 'nuevo-1' });
    if (u === '/rest/v1/rpc/admin_create_clinic') return clinicOk ? res(200, 'clinica-1') : res(400, { message: 'falló' });
    if (u.startsWith('/auth/v1/admin/users/') && init.method === 'DELETE') return res(200, {});
    return res(404, {});
  };
  return calls;
}
const req = (b, auth = 'Bearer jwt') => new Request('https://x/functions/v1/alta-cliente', { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

test('sin sesión no entra', async () => {
  mock();
  const r = await handle(req(body, ''), env);
  assert.equal(r.status, 401);
});

test('solo Cardo puede dar de alta', async () => {
  mock({ admin: false });
  const r = await handle(req(body), env);
  assert.equal(r.status, 403);
});

test('crea el usuario y la clínica con el plan elegido', async () => {
  const calls = mock();
  const r = await handle(req(body), env);
  assert.equal(r.status, 200);
  const user = calls.find((c) => c.u === '/auth/v1/admin/users');
  assert.equal(user.body.email, 'duenia@consultorio.com');
  assert.equal(user.body.user_metadata.must_change_password, true);
  const clinic = calls.find((c) => c.u === '/rest/v1/rpc/admin_create_clinic');
  assert.equal(clinic.body.owner, 'nuevo-1');
  assert.equal(clinic.body.new_plan, 'premium');
  assert.equal(clinic.body.specialty, 'odontologia');
});

test('si la clínica falla, borra el usuario', async () => {
  const calls = mock({ clinicOk: false });
  const r = await handle(req(body), env);
  assert.equal(r.status, 400);
  assert.ok(calls.some((c) => c.u === '/auth/v1/admin/users/nuevo-1' && c.method === 'DELETE'));
});

test('valida los datos', async () => {
  mock();
  assert.equal((await handle(req({ ...body, password: '123' }), env)).status, 400);
  assert.equal((await handle(req({ ...body, plan: 'gratis' }), env)).status, 400);
  assert.equal((await handle(req({ ...body, until: '2020-01-01' }), env)).status, 400);
  assert.equal((await handle(req({ ...body, email: 'no-es-mail' }), env)).status, 400);
});
