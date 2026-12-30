-- Pruebas de Alivia Perio: cuentas, planes, límites y que cada persona vea solo lo suyo.
-- Corren dentro de una transacción que se deshace al final.
-- Uso (base con perio.sql aplicado):  psql -v ON_ERROR_STOP=1 -f perio/supabase/tests/perio.test.sql
\set QUIET on
begin;

create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_server() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true); end $$;
create or replace function pg_temp.must_fail(stmt text, expect text, what text) returns void language plpgsql as $$
begin
  execute stmt;
  raise exception 'FALLA: % (no dio error)', what;
exception when others then
  if sqlerrm like 'FALLA:%' then raise; end if;
  if position(expect in sqlerrm) = 0 then raise exception 'FALLA: % (dio "%")', what, sqlerrm; end if;
end $$;
create or replace function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FALLA: %', what; end if; end $$;

insert into auth.users (id, email, aud, role, instance_id, raw_user_meta_data) values
  ('22222222-0000-0000-0000-000000000001', 'ana@prueba.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', '{"full_name":"Ana Estudiante","kind":"estudiante"}'),
  ('22222222-0000-0000-0000-000000000002', 'beto@prueba.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', '{"full_name":"Beto Odontólogo","kind":"profesional"}');

-- 1. Al entrar por primera vez se crea la cuenta en Gratis, con los datos del registro
select pg_temp.as_user('22222222-0000-0000-0000-000000000001');
select set_config('t.me', public.perio_me()::text, true);
select pg_temp.check(current_setting('t.me')::json->>'effective_plan' = 'gratis', 'cuenta nueva en Gratis');
select pg_temp.check(current_setting('t.me')::json->>'full_name' = 'Ana Estudiante', 'toma el nombre del registro');
select pg_temp.check((current_setting('t.me')::json->>'max_patients')::int = 3, 'Gratis: 3 pacientes');

-- 2. Gratis: hasta 3 pacientes y un periodontograma por paciente
insert into public.perio_patients (name) values ('P1'), ('P2'), ('P3');
select pg_temp.must_fail('insert into public.perio_patients (name) values (''P4'')', 'LIMITE_PLAN', 'Gratis no pasa de 3 pacientes');
insert into public.perio_exams (patient_id, date, chart) select id, current_date, '{"teeth":{}}' from public.perio_patients where name = 'P1';
select pg_temp.must_fail('insert into public.perio_exams (patient_id, date, chart) select id, current_date, ''{"teeth":{}}'' from public.perio_patients where name = ''P1''',
  'LIMITE_PLAN', 'Gratis: un periodontograma por paciente');
update public.perio_exams set chart = '{"teeth":{"16":{}}}' where patient_id = (select id from public.perio_patients where name = 'P1');
select pg_temp.check((select chart ? 'teeth' from public.perio_exams limit 1), 'puede editar su periodontograma');

-- 3. Nadie se da un plan pago solo
select pg_temp.must_fail('update public.perio_accounts set plan = ''profesional'', status = ''authorized''', 'permission denied', 'no se cambia el plan');
select pg_temp.must_fail('insert into public.perio_payments (id, amount) values (''x'', 1)', 'permission denied', 'no inventa pagos');
select pg_temp.must_fail('select public.perio_effective_plan(''22222222-0000-0000-0000-000000000002'')', 'permission denied', 'no consulta el plan de otro');
select public.perio_update_profile('Ana E.', 'estudiante', 'UBA Odontología', '');
select pg_temp.check((select institution = 'UBA Odontología' and plan = 'gratis' from public.perio_accounts), 'edita su perfil, no su plan');

-- 4. Cada persona ve solo lo suyo
select pg_temp.as_user('22222222-0000-0000-0000-000000000002');
select public.perio_me();
select pg_temp.check((select count(*) from public.perio_patients) = 0, 'no ve pacientes de otra cuenta');
select pg_temp.check((select count(*) from public.perio_exams) = 0, 'no ve periodontogramas de otra cuenta');
select pg_temp.check((select count(*) from public.perio_accounts) = 1, 've solo su cuenta');
update public.perio_patients set name = 'robado';
delete from public.perio_patients;
select pg_temp.must_fail(format('insert into public.perio_exams (patient_id, date, chart) values (%L, current_date, ''{}'')',
  (select id from public.perio_patients where name = 'P2')), 'row-level security', 'no carga exámenes en pacientes ajenos');
select pg_temp.must_fail('insert into public.perio_patients (user_id, name) values (''22222222-0000-0000-0000-000000000001'', ''intruso'')',
  'row-level security', 'no crea pacientes a nombre de otro');
select pg_temp.as_server();
select pg_temp.check((select count(*) from public.perio_patients where user_id = '22222222-0000-0000-0000-000000000001' and name like 'P%') = 3, 'los datos de Ana siguen intactos');

-- 5. Suscripción al día (la marca el servidor al recibir el aviso de Mercado Pago): sin límites
update public.perio_accounts set plan = 'estudiante', status = 'authorized', period_end = now() + interval '30 days'
  where user_id = '22222222-0000-0000-0000-000000000001';
select pg_temp.as_user('22222222-0000-0000-0000-000000000001');
select pg_temp.check(public.perio_me()->>'effective_plan' = 'estudiante', 'pagó: plan Estudiante');
insert into public.perio_patients (name) values ('P4'), ('P5');
insert into public.perio_exams (patient_id, date, chart) select id, current_date - 30, '{"teeth":{}}' from public.perio_patients where name = 'P1';
select pg_temp.check((select count(*) from public.perio_exams) = 2, 'con historial carga varios exámenes');

-- 6. La da de baja: sigue hasta el fin de lo pagado; vencido, vuelve a Gratis sin perder datos
select pg_temp.as_server();
update public.perio_accounts set status = 'cancelled', period_end = now() + interval '10 days' where user_id = '22222222-0000-0000-0000-000000000001';
select pg_temp.as_user('22222222-0000-0000-0000-000000000001');
select pg_temp.check(public.perio_me()->>'effective_plan' = 'estudiante', 'dada de baja: sigue hasta fin de mes');
select pg_temp.as_server();
update public.perio_accounts set period_end = now() - interval '5 days' where user_id = '22222222-0000-0000-0000-000000000001';
select pg_temp.as_user('22222222-0000-0000-0000-000000000001');
select pg_temp.check(public.perio_me()->>'effective_plan' = 'gratis', 'vencida: vuelve a Gratis');
select pg_temp.check((select count(*) from public.perio_patients) = 5, 'vencida: conserva sus 5 pacientes');
select pg_temp.must_fail('insert into public.perio_patients (name) values (''P6'')', 'LIMITE_PLAN', 'vencida: no suma pacientes');
-- 3 días de margen si el cobro del mes se demora
select pg_temp.as_server();
update public.perio_accounts set status = 'paused', period_end = now() - interval '1 day' where user_id = '22222222-0000-0000-0000-000000000001';
select pg_temp.as_user('22222222-0000-0000-0000-000000000001');
select pg_temp.check(public.perio_me()->>'effective_plan' = 'estudiante', 'cobro demorado: 3 días de margen');

-- 7. Sin sesión no se lee nada salvo los planes
select pg_temp.as_server();
select set_config('role', 'anon', true); select set_config('request.jwt.claims', '{"role":"anon"}', true); select set_config('request.jwt.claim.sub', '', true);
select pg_temp.check((select count(*) from public.perio_plans) = 3, 'los planes se ven sin cuenta');
select pg_temp.must_fail('select count(*) from public.perio_patients', 'permission denied', 'sin sesión no ve pacientes');
select pg_temp.must_fail('select public.perio_me()', 'permission denied', 'sin sesión no hay cuenta');

rollback;
\echo perio: todas las pruebas pasaron
