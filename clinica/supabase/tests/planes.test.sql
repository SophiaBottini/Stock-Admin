-- Pruebas de planes y período de prueba. Corren dentro de una transacción que se deshace al final.
-- Uso (base con todo-en-uno.sql aplicado):  psql -v ON_ERROR_STOP=1 -f supabase/tests/planes.test.sql
-- Si algo falla, se corta con "FALLA: ..."; si todo pasa, termina con "planes: todas las pruebas pasaron".
\set QUIET on
begin;

-- Como quien llama desde la app
create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated', 'email', u || '@prueba.test')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.email', u || '@prueba.test', true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_owner() returns void language plpgsql as $$
begin perform set_config('role', 'postgres', true); perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true); end $$;
-- Espera que la sentencia falle con un mensaje que contenga el texto dado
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

-- Usuarios de prueba
insert into auth.users (id, email, aud, role, instance_id) values
  ('11111111-0000-0000-0000-000000000001', 'duenia@prueba.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('11111111-0000-0000-0000-000000000002', 'cardo@prueba.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('11111111-0000-0000-0000-000000000003', 'nueva@prueba.test', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.platform_admins (user_id) values ('11111111-0000-0000-0000-000000000002');
select set_config('t.c', public.admin_create_clinic('11111111-0000-0000-0000-000000000001', 'Consultorio Prueba', 'CABA', 'Dra. Prueba',
  'odontologia', true, 'esencial', now() + interval '30 days')::text, false) \gset

-- 1. Plan Esencial: carga pacientes, pero no periodontograma ni bot, y no se cambia el plan
select pg_temp.as_user('11111111-0000-0000-0000-000000000001');
insert into public.patients (clinic_id, name, birth, phone) values (current_setting('t.c')::uuid, 'Paciente Prueba', '1990-01-01', '1111111111');
select set_config('t.p', (select id::text from public.patients where clinic_id = current_setting('t.c')::uuid limit 1), false) \gset
select pg_temp.must_fail(format('select public.save_perio(%L, %L)', current_setting('t.p'), '[]'), 'plan Profesional', 'Esencial no guarda periodontograma');
select pg_temp.must_fail(format('update public.clinics set plan = %L where id = %L', 'premium', current_setting('t.c')), 'lo cambia Cardo', 'la clínica no se cambia el plan');
select pg_temp.must_fail(format('update public.clinics set active_until = now() + interval ''1 year'' where id = %L', current_setting('t.c')), 'lo cambia Cardo', 'la clínica no se extiende la fecha');
select pg_temp.must_fail(format('update public.clinics set bot_enabled = true where id = %L', current_setting('t.c')), 'plan Premium', 'Esencial no prende el bot');
select pg_temp.must_fail(format('update public.clinics set reminders_auto = true where id = %L', current_setting('t.c')), 'plan Profesional', 'Esencial no prende recordatorios');
select pg_temp.must_fail('select * from public.admin_clinics()', 'Sin permiso', 'una clínica no ve el panel de Cardo');
select pg_temp.must_fail(format('select public.admin_set_plan(%L, %L, now() + interval ''1 year'')', current_setting('t.c'), 'premium'), 'Sin permiso', 'una clínica no usa admin_set_plan');
update public.clinics set name = 'Consultorio Prueba 2' where id = current_setting('t.c')::uuid;
select pg_temp.check((select name from public.clinics where id = current_setting('t.c')::uuid) = 'Consultorio Prueba 2', 'la clínica edita sus datos');

-- 2. Cardo la pasa a Premium: ahora guarda periodontograma y prende bot y recordatorios
select pg_temp.as_user('11111111-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.admin_clinics() where id = current_setting('t.c')::uuid and owner_email = 'duenia@prueba.test') = 1, 'el panel lista la clínica con su dueña');
select public.admin_set_plan(current_setting('t.c')::uuid, 'premium', now() + interval '1 year', 'Full servicios');
select pg_temp.as_user('11111111-0000-0000-0000-000000000001');
select public.save_perio(current_setting('t.p')::uuid, '[{"id":"x","date":"2026-12-30","chart":{}}]');
update public.clinics set bot_enabled = true, reminders_auto = true where id = current_setting('t.c')::uuid;
select pg_temp.check((select bot_enabled and reminders_auto from public.clinics where id = current_setting('t.c')::uuid), 'Premium prende bot y recordatorios');

-- 3. Si baja a Esencial, se apagan solos
select pg_temp.as_user('11111111-0000-0000-0000-000000000002');
select public.admin_set_plan(current_setting('t.c')::uuid, 'esencial', now() + interval '1 year');
select pg_temp.as_owner();
select pg_temp.check((select not bot_enabled and not reminders_auto from public.clinics where id = current_setting('t.c')::uuid), 'al bajar de plan se apagan bot y recordatorios');

-- 4. Vencida: ve sus datos, pero no carga, no cambia ni borra
select pg_temp.as_user('11111111-0000-0000-0000-000000000002');
select public.admin_set_plan(current_setting('t.c')::uuid, 'premium', now() - interval '1 day');
select pg_temp.as_user('11111111-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) from public.patients where clinic_id = current_setting('t.c')::uuid) = 1, 'vencida sigue viendo sus pacientes');
select pg_temp.must_fail(format('insert into public.patients (clinic_id, name, birth) values (%L, %L, %L)', current_setting('t.c'), 'Otro', '1990-01-01'), 'venció', 'vencida no carga pacientes');
select pg_temp.must_fail(format('update public.patients set name = %L where id = %L', 'Cambiado', current_setting('t.p')), 'venció', 'vencida no edita pacientes');
select pg_temp.must_fail(format('select public.save_perio(%L, %L)', current_setting('t.p'), '[]'), 'plan Profesional', 'vencida no guarda periodontograma');
select pg_temp.must_fail(format('update public.clinics set name = %L where id = %L', 'X', current_setting('t.c')), 'venció', 'vencida no edita la clínica');

-- 5. Recordatorios automáticos: solo clínicas activas con el plan
select pg_temp.as_owner();
select pg_temp.check(not exists (select 1 from public.due_reminders() where clinic_id = current_setting('t.c')::uuid), 'vencida no manda recordatorios');

-- 6. Alta por cuenta propia: 14 días de prueba con todo
select pg_temp.as_user('11111111-0000-0000-0000-000000000003');
select set_config('t.n', public.create_clinic('Consultorio Nuevo', 'Rosario', 'Dr. Nuevo')::text, false) \gset
select pg_temp.check((select plan = 'prueba' and active_until between now() + interval '13 days' and now() + interval '15 days' from public.clinics where id = current_setting('t.n')::uuid), 'el alta arranca con 14 días de prueba');
select pg_temp.check(public.plan_has(current_setting('t.n')::uuid, 'perio') and public.plan_has(current_setting('t.n')::uuid, 'bot'), 'la prueba incluye todo');

\echo planes: todas las pruebas pasaron
rollback;
