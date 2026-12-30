-- Alivia Perio: cuentas personales con suscripción mensual (estudiantes y profesionales).
-- Va en un proyecto de Supabase PROPIO, separado del de los consultorios.
-- Se pega entero en Supabase → SQL Editor → Run. Se puede volver a correr: no borra datos.
--
-- Cómo escala: cada fila lleva user_id con índice, y las reglas de acceso (RLS) comparan contra
-- (select auth.uid()), que Postgres evalúa una sola vez por consulta. Así cada persona lee solo lo suyo
-- sin recorrer los datos de los demás, sea que haya cien usuarios o millones.

create extension if not exists pgcrypto;

-- ───────────────────────── Planes ─────────────────────────
-- Precios y herramientas de cada plan. Se cambian acá, sin tocar el código.
-- features: perio (periodontograma por voz), historial (varios exámenes por paciente y evolución),
-- pdf (imprimir / guardar en PDF), membrete (nombre y matrícula en el PDF), exportar (bajar todos los datos).
create table if not exists public.perio_plans (
  id text primary key,
  name text not null,
  tagline text not null default '',
  price_ars numeric(12,2) not null default 0 check (price_ars >= 0),
  max_patients int check (max_patients is null or max_patients > 0), -- null = sin límite
  features text[] not null default '{}',
  sort int not null default 0,
  active boolean not null default true
);

insert into public.perio_plans (id, name, tagline, price_ars, max_patients, features, sort) values
  ('gratis', 'Gratis', 'Para probarlo', 0, 3, '{perio}', 0),
  ('estudiante', 'Estudiante', 'Para la facultad y las prácticas', 4990, null, '{perio,historial,pdf}', 1),
  ('profesional', 'Profesional', 'Para tu consultorio', 12990, null, '{perio,historial,pdf,membrete,exportar}', 2)
on conflict (id) do nothing;

-- ───────────────────────── Cuentas ─────────────────────────
create table if not exists public.perio_accounts (
  user_id uuid primary key references auth.users on delete cascade,
  full_name text not null default '' check (length(full_name) <= 120),
  kind text not null default 'estudiante' check (kind in ('estudiante', 'profesional')),
  institution text not null default '' check (length(institution) <= 160), -- facultad o consultorio
  license text not null default '' check (length(license) <= 40),          -- matrícula
  plan text not null default 'gratis' references public.perio_plans (id),
  -- free: sin suscripción · pending: fue a pagar y todavía no se confirmó · authorized: al día
  -- paused: Mercado Pago no pudo cobrar · cancelled: la dio de baja (sigue hasta period_end)
  status text not null default 'free' check (status in ('free', 'pending', 'authorized', 'paused', 'cancelled')),
  period_end timestamptz,               -- hasta cuándo está pago
  mp_preapproval_id text unique,        -- la suscripción en Mercado Pago
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Pagos que informa Mercado Pago (los escribe solo el servidor)
create table if not exists public.perio_payments (
  id text primary key,                  -- id del cobro en Mercado Pago
  user_id uuid references auth.users on delete set null,
  preapproval_id text,
  amount numeric(12,2),
  status text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists perio_payments_user on public.perio_payments (user_id, created_at desc);

-- ───────────────────────── Datos clínicos ─────────────────────────
create table if not exists public.perio_patients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists perio_patients_user on public.perio_patients (user_id, created_at desc);

create table if not exists public.perio_exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  patient_id uuid not null references public.perio_patients on delete cascade,
  date date not null,
  chart jsonb not null check (jsonb_typeof(chart) = 'object' and octet_length(chart::text) < 300000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists perio_exams_patient on public.perio_exams (patient_id, date desc);
create index if not exists perio_exams_user on public.perio_exams (user_id);

-- ───────────────────────── Funciones ─────────────────────────
-- El plan que la persona puede usar hoy: el contratado si está al día o si todavía no venció lo pagado
-- (3 días de margen por si el cobro del mes se demora); si no, Gratis.
create or replace function public.perio_effective_plan(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when a.plan <> 'gratis'
                 and (a.status = 'authorized' or coalesce(a.period_end, '-infinity') + interval '3 days' > now())
           then a.plan else 'gratis' end
    from perio_accounts a where a.user_id = uid), 'gratis');
$$;

create or replace function public.perio_has(uid uuid, feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select feature = any (p.features) from perio_plans p where p.id = perio_effective_plan(uid)), false);
$$;

-- Datos de la cuenta para la pantalla. La crea la primera vez que entra.
create or replace function public.perio_me() returns json
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); acc perio_accounts; eff text;
begin
  if uid is null then raise exception 'Tenés que iniciar sesión' using errcode = '42501'; end if;
  insert into perio_accounts (user_id, full_name, kind)
  select uid, left(coalesce(u.raw_user_meta_data->>'full_name', ''), 120),
         case when u.raw_user_meta_data->>'kind' = 'profesional' then 'profesional' else 'estudiante' end
  from auth.users u where u.id = uid
  on conflict (user_id) do nothing;
  select * into acc from perio_accounts where user_id = uid;
  eff := perio_effective_plan(uid);
  return json_build_object(
    'full_name', acc.full_name, 'kind', acc.kind, 'institution', acc.institution, 'license', acc.license,
    'plan', acc.plan, 'status', acc.status, 'period_end', acc.period_end, 'effective_plan', eff,
    'features', (select features from perio_plans where id = eff),
    'max_patients', (select max_patients from perio_plans where id = eff),
    'patients', (select count(*) from perio_patients where user_id = uid));
end $$;

create or replace function public.perio_update_profile(full_name text, kind text, institution text, license text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión' using errcode = '42501'; end if;
  update perio_accounts a set
    full_name = left(btrim(coalesce(perio_update_profile.full_name, '')), 120),
    kind = case when perio_update_profile.kind = 'profesional' then 'profesional' else 'estudiante' end,
    institution = left(btrim(coalesce(perio_update_profile.institution, '')), 160),
    license = left(btrim(coalesce(perio_update_profile.license, '')), 40),
    updated_at = now()
  where a.user_id = auth.uid();
end $$;

-- Límites del plan: pacientes en Gratis y un solo examen por paciente sin "historial"
create or replace function public.perio_guard_patient() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int;
begin
  -- Primero, de quién es: nadie crea pacientes a nombre de otra cuenta
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'new row violates row-level security policy' using errcode = '42501';
  end if;
  select max_patients into lim from perio_plans where id = perio_effective_plan(new.user_id);
  if lim is not null and (select count(*) from perio_patients where user_id = new.user_id) >= lim then
    raise exception 'LIMITE_PLAN: tu plan permite hasta % pacientes', lim using errcode = 'P0001';
  end if;
  return new;
end $$;

create or replace function public.perio_guard_exam() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not perio_has(new.user_id, 'historial')
     and exists (select 1 from perio_exams where patient_id = new.patient_id and id <> new.id) then
    raise exception 'LIMITE_PLAN: tu plan permite un periodontograma por paciente' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.perio_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists perio_patients_guard on public.perio_patients;
create trigger perio_patients_guard before insert on public.perio_patients for each row execute function public.perio_guard_patient();
drop trigger if exists perio_patients_touch on public.perio_patients;
create trigger perio_patients_touch before update on public.perio_patients for each row execute function public.perio_touch();
drop trigger if exists perio_exams_guard on public.perio_exams;
create trigger perio_exams_guard before insert on public.perio_exams for each row execute function public.perio_guard_exam();
drop trigger if exists perio_exams_touch on public.perio_exams;
create trigger perio_exams_touch before update on public.perio_exams for each row execute function public.perio_touch();

-- ───────────────────────── Permisos (RLS) ─────────────────────────
alter table public.perio_plans enable row level security;
alter table public.perio_accounts enable row level security;
alter table public.perio_payments enable row level security;
alter table public.perio_patients enable row level security;
alter table public.perio_exams enable row level security;

drop policy if exists perio_plans_read on public.perio_plans;
create policy perio_plans_read on public.perio_plans for select to anon, authenticated using (active);

-- La cuenta se lee, pero el plan y el estado solo los cambia el servidor (webhook de Mercado Pago)
drop policy if exists perio_accounts_own on public.perio_accounts;
create policy perio_accounts_own on public.perio_accounts for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists perio_payments_own on public.perio_payments;
create policy perio_payments_own on public.perio_payments for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists perio_patients_own on public.perio_patients;
create policy perio_patients_own on public.perio_patients for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists perio_exams_own on public.perio_exams;
create policy perio_exams_own on public.perio_exams for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.perio_patients p where p.id = patient_id and p.user_id = (select auth.uid())));

-- Supabase da permisos por defecto a anon y authenticated: se sacan todos y se dan solo los necesarios
revoke all on public.perio_accounts, public.perio_payments, public.perio_plans, public.perio_patients, public.perio_exams from anon, authenticated;
grant select on public.perio_accounts, public.perio_payments to authenticated;
grant select on public.perio_plans to anon, authenticated;
grant select, insert, update, delete on public.perio_patients, public.perio_exams to authenticated;

revoke execute on function public.perio_me(), public.perio_update_profile(text, text, text, text),
  public.perio_effective_plan(uuid), public.perio_has(uuid, text),
  public.perio_guard_patient(), public.perio_guard_exam(), public.perio_touch() from public, anon, authenticated;
grant execute on function public.perio_me(), public.perio_update_profile(text, text, text, text) to authenticated;
grant execute on function public.perio_effective_plan(uuid), public.perio_has(uuid, text) to service_role;
