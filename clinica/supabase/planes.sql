-- Planes, período de prueba y panel de Cardo. Correr después de los demás archivos (va al final de todo-en-uno.sql).
--
-- Cada clínica tiene un plan y una fecha hasta la que está activa:
--   prueba      → 14 días con todo incluido (se activa sola al crear la clínica)
--   esencial    → agenda, pacientes, ficha, odontograma, estudios, equipo
--   profesional → Esencial + recordatorios por WhatsApp, periodontograma y nomenclador/liquidación
--   premium     → todo ("full servicios"): Profesional + bot de turnos y soporte prioritario
-- Vencida la fecha, la clínica sigue viendo sus datos pero no puede cargar ni cambiar nada (lo frena la base, no solo la pantalla).
-- El plan y la fecha solo los cambia Cardo: desde el panel (/admin) o con la service role.

alter table public.clinics add column if not exists plan text not null default 'prueba';
alter table public.clinics add column if not exists active_until timestamptz not null default (now() + interval '14 days');
alter table public.clinics add column if not exists plan_note text not null default '';
do $$ begin
  alter table public.clinics add constraint clinics_plan check (plan in ('prueba', 'esencial', 'profesional', 'premium'));
exception when duplicate_object then null; end $$;

-- Quiénes administran la plataforma (Cardo). Sin políticas: no se lee desde el navegador.
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;

create or replace function public.plan_features(p text) returns text[]
language sql immutable set search_path = '' as $$
  select case p
    when 'esencial' then array[]::text[]
    when 'profesional' then array['recordatorios', 'perio', 'nomenclador']
    when 'premium' then array['recordatorios', 'perio', 'nomenclador', 'bot', 'soporte_prioritario']
    when 'prueba' then array['recordatorios', 'perio', 'nomenclador', 'bot']
    else array[]::text[] end;
$$;

create or replace function public.clinic_active(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select active_until > now() from public.clinics where id = c), false);
$$;

create or replace function public.plan_has(c uuid, feature text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select active_until > now() and feature = any(public.plan_features(plan)) from public.clinics where id = c), false);
$$;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

revoke execute on function public.clinic_active(uuid) from public, anon;
revoke execute on function public.plan_has(uuid, text) from public, anon;
revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.clinic_active(uuid) to authenticated, service_role;
grant execute on function public.plan_has(uuid, text) to authenticated, service_role;
grant execute on function public.is_platform_admin() to authenticated;

-- Con la suscripción vencida, nadie de la clínica puede cargar, cambiar ni borrar (lectura sí: pueden exportar sus datos).
-- Es un disparador, así que vale también para las funciones de la base que escriben por su cuenta.
create or replace function public.guard_active_clinic() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c uuid := case when tg_op = 'DELETE' then old.clinic_id else new.clinic_id end;
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.clinic_active(c) and not public.is_platform_admin() then
    raise exception 'La suscripción de la clínica venció. Podés ver tus datos, pero para cargar o cambiar hace falta renovarla.';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['professionals', 'members', 'invites', 'patients', 'patient_clinical', 'appointments', 'notes', 'prescriptions', 'lab_orders', 'studies'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists guard_active_clinic on public.%I', t);
      execute format('create trigger guard_active_clinic before insert or update or delete on public.%I for each row execute function public.guard_active_clinic()', t);
    end if;
  end loop;
end $$;

-- La clínica no puede cambiarse el plan ni la fecha, ni prender lo que su plan no incluye
create or replace function public.guard_clinic_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare feats text[] := public.plan_features(new.plan); live boolean := new.active_until > now();
begin
  if coalesce(auth.role(), '') = 'authenticated' and not public.is_platform_admin() then
    if new.plan is distinct from old.plan or new.active_until is distinct from old.active_until or new.plan_note is distinct from old.plan_note then
      raise exception 'El plan lo cambia Cardo. Escribinos para cambiarlo.';
    end if;
    if old.active_until <= now() then
      raise exception 'La suscripción de la clínica venció. Podés ver tus datos, pero para cargar o cambiar hace falta renovarla.';
    end if;
    if new.bot_enabled and not old.bot_enabled and not (live and 'bot' = any(feats)) then
      raise exception 'El bot de turnos está incluido en el plan Premium.';
    end if;
    if new.reminders_auto and not old.reminders_auto and not (live and 'recordatorios' = any(feats)) then
      raise exception 'Los recordatorios automáticos están incluidos desde el plan Profesional.';
    end if;
  end if;
  -- Si el plan baja, se apaga lo que ya no incluye
  if not ('bot' = any(feats)) then new.bot_enabled := false; end if;
  if not ('recordatorios' = any(feats)) then new.reminders_auto := false; end if;
  return new;
end $$;
drop trigger if exists guard_clinic_plan on public.clinics;
create trigger guard_clinic_plan before update on public.clinics for each row execute function public.guard_clinic_plan();

-- Los recordatorios automáticos salen solo para clínicas con el plan que los incluye y activas
create or replace function public.due_reminders() returns table (
  appointment_id uuid, clinic_id uuid, clinic_name text, clinic_address text, timezone text,
  patient_id uuid, patient_name text, phone text, professional_name text, day date, start_time time
)
language sql stable security definer set search_path = '' as $$
  select a.id, c.id, c.name, c.address, c.timezone, p.id, p.name, p.phone, pr.name, a.day, a.start_time
    from public.appointments a
    join public.clinics c on c.id = a.clinic_id
    join public.patients p on p.id = a.patient_id
    join public.professionals pr on pr.id = a.professional_id
   where c.reminders_auto
     and c.active_until > now() and 'recordatorios' = any(public.plan_features(c.plan))
     and a.status = 'booked' and a.mode <> 'break'
     and a.reminder is null
     and not p.reminders_off and p.phone <> ''
     and (a.day + a.start_time) at time zone c.timezone > now()
     and (a.day + a.start_time) at time zone c.timezone <= now() + make_interval(hours => c.reminder_hours)
   order by a.day, a.start_time
   limit 500;
$$;
revoke execute on function public.due_reminders() from public, anon, authenticated;
grant execute on function public.due_reminders() to service_role;

-- El periodontograma se guarda solo con un plan que lo incluye
create or replace function public.save_perio(pid uuid, perios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para editar la ficha'; end if;
  if not public.plan_has(c, 'perio') then raise exception 'El periodontograma está incluido desde el plan Profesional.'; end if;
  if jsonb_typeof(coalesce(perios, '[]')) <> 'array' then raise exception 'Formato de periodontograma inválido'; end if;
  insert into public.patient_clinical (patient_id, clinic_id, perios, updated_by)
  values (pid, c, coalesce(perios, '[]'), auth.uid())
  on conflict (patient_id) do update set perios = excluded.perios, updated_at = now(), updated_by = auth.uid();
end $$;
revoke execute on function public.save_perio(uuid, jsonb) from public, anon;
grant execute on function public.save_perio(uuid, jsonb) to authenticated;

-- ===== Panel de Cardo =====

-- Todas las clínicas con su plan, su equipo y sus pacientes
create or replace function public.admin_clinics() returns table (
  id uuid, name text, city text, specialty text, plan text, active_until timestamptz, plan_note text,
  created_at timestamptz, members integer, patients integer, owner_email text
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Sin permiso'; end if;
  return query
    select c.id, c.name, c.city, c.specialty, c.plan, c.active_until, c.plan_note, c.created_at,
           (select count(*)::integer from public.members m where m.clinic_id = c.id),
           (select count(*)::integer from public.patients p where p.clinic_id = c.id),
           (select u.email::text from public.members m join auth.users u on u.id = m.user_id
             where m.clinic_id = c.id and m.is_admin order by m.created_at limit 1)
      from public.clinics c
     order by c.created_at desc;
end $$;

-- Cambia el plan y la fecha de una clínica (también sirve para extender una prueba)
create or replace function public.admin_set_plan(c uuid, new_plan text, until timestamptz, note text default '') returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'Sin permiso'; end if;
  if new_plan not in ('prueba', 'esencial', 'profesional', 'premium') then raise exception 'Plan inválido'; end if;
  update public.clinics set plan = new_plan, active_until = until, plan_note = coalesce(note, '') where id = c;
  if not found then raise exception 'No existe esa clínica'; end if;
end $$;

-- Crea una clínica para un usuario ya creado (la usa la función alta-cliente con la service role)
create or replace function public.admin_create_clinic(
  owner uuid, clinic_name text, city text, full_name text, specialty text, is_professional boolean,
  new_plan text, until timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid; p uuid;
begin
  if new_plan not in ('prueba', 'esencial', 'profesional', 'premium') then raise exception 'Plan inválido'; end if;
  if specialty not in ('medicina', 'odontologia') then raise exception 'Especialidad inválida'; end if;
  if exists (select 1 from public.members where user_id = owner) then raise exception 'Ese usuario ya pertenece a una clínica'; end if;
  insert into public.clinics (name, city, specialty, plan, active_until)
  values (trim(clinic_name), coalesce(trim(city), ''), specialty, new_plan, until) returning id into c;
  if is_professional then
    insert into public.professionals (clinic_id, name, specialty, room) values (c, trim(full_name), '', 'Consultorio 1') returning id into p;
    insert into public.members (clinic_id, user_id, role, is_admin, professional_id, full_name) values (c, owner, 'medico', true, p, trim(full_name));
  else
    insert into public.members (clinic_id, user_id, role, is_admin, full_name) values (c, owner, 'administracion', true, trim(full_name));
  end if;
  return c;
end $$;

revoke execute on function public.admin_clinics() from public, anon;
revoke execute on function public.admin_set_plan(uuid, text, timestamptz, text) from public, anon;
revoke execute on function public.admin_create_clinic(uuid, text, text, text, text, boolean, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_clinics() to authenticated;
grant execute on function public.admin_set_plan(uuid, text, timestamptz, text) to authenticated;
grant execute on function public.admin_create_clinic(uuid, text, text, text, text, boolean, text, timestamptz) to service_role;

notify pgrst, 'reload schema';
