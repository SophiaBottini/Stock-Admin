import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAN_FEATURES, FEATURE_PLAN, hasFeature, planStatus } from '../src/lib/plans.js';

const now = Date.parse('2027-01-10T12:00:00Z');

test('la prueba incluye todo y cuenta los días', () => {
  const s = planStatus('prueba', '2027-01-20T12:00:00Z', now);
  assert.equal(s.active, true);
  assert.equal(s.daysLeft, 10);
  for (const f of ['recordatorios', 'perio', 'nomenclador', 'bot']) assert.ok(hasFeature(s, f), f);
});

test('Esencial no incluye las funciones de los planes superiores', () => {
  const s = planStatus('esencial', '2027-12-31T00:00:00Z', now);
  for (const f of Object.keys(FEATURE_PLAN)) assert.equal(hasFeature(s, f), false, f);
});

test('Profesional incluye recordatorios y periodontograma, no el bot', () => {
  const s = planStatus('profesional', '2027-12-31T00:00:00Z', now);
  assert.ok(hasFeature(s, 'perio'));
  assert.ok(hasFeature(s, 'recordatorios'));
  assert.equal(hasFeature(s, 'bot'), false);
});

test('vencido no tiene ninguna función', () => {
  const s = planStatus('premium', '2027-01-09T12:00:00Z', now);
  assert.equal(s.active, false);
  assert.equal(s.daysLeft, 0);
  assert.equal(hasFeature(s, 'perio'), false);
});

test('sin plan (demo) es completo', () => {
  const s = planStatus(undefined, undefined, now);
  assert.ok(s.active && hasFeature(s, 'bot'));
});

test('cada función está en el plan desde el que se vende', () => {
  for (const [f, plan] of Object.entries(FEATURE_PLAN)) assert.ok(PLAN_FEATURES[plan].includes(f), f);
});

test('los planes coinciden con la regla de la base (planes.sql)', () => {
  const sql = readFileSync(new URL('../supabase/planes.sql', import.meta.url), 'utf8');
  for (const [plan, feats] of Object.entries(PLAN_FEATURES)) {
    const m = sql.match(new RegExp(`when '${plan}' then array\\[([^\\]]*)\\]`));
    assert.ok(m, `falta ${plan} en planes.sql`);
    const inSql = [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    assert.deepEqual(inSql, feats, plan);
  }
});
