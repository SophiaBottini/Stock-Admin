-- =====================================================================
-- Alivia · esquema de base de datos para Supabase
-- Pegar completo en Supabase > SQL Editor > Run (una sola vez).
--
-- Seguridad:
--  * Cada fila pertenece a una clínica (clinic_id) y solo la ven sus miembros.
--  * Roles: medico (ve datos clínicos), recepcion, administracion.
--    is_admin además permite gestionar el equipo.
--  * Los datos clínicos (patient_clinical, notes) NO se leen directo de la
--    tabla: se piden con get_patient_record(), que registra cada acceso
--    en audit_log (Ley 25.326 / Ley 26.529).
--  * audit_log no se puede editar ni borrar desde la app.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

-- ---------- Tipos ----------
do $$ begin
  create type public.member_role as enum ('medico', 'recepcion', 'administracion');
exception when duplicate_object then null; end $$;

-- ---------- Tablas ----------
create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  city text not null default '',
  timezone text not null default 'America/Argentina/Buenos_Aires',
  created_at timestamptz not null default now()
);

create table public.professionals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  name text not null check (length(trim(name)) between 2 and 120),
  specialty text not null default '',
  room text not null default '',
  color text not null default 'blue' check (color in ('blue', 'green', 'violet')),
  prefix text not null default 'A' check (prefix ~ '^[A-Z]$'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, clinic_id)
);

create table public.members (
  clinic_id uuid not null references public.clinics on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role public.member_role not null,
  is_admin boolean not null default false,
  professional_id uuid,
  full_name text not null default '',
  created_at timestamptz not null default now(),
  primary key (clinic_id, user_id),
  foreign key (professional_id, clinic_id) references public.professionals (id, clinic_id) on delete set null (professional_id),
  check (role <> 'medico' or professional_id is not null)
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  email text not null check (email = lower(trim(email)) and email like '%@%'),
  role public.member_role not null,
  is_admin boolean not null default false,
  professional_id uuid,
  full_name text not null default '',
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (clinic_id, email),
  foreign key (professional_id, clinic_id) references public.professionals (id, clinic_id) on delete cascade,
  check (role <> 'medico' or professional_id is not null)
);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  mrn text not null default '',
  name text not null check (length(trim(name)) between 2 and 120),
  sex text not null default 'X' check (sex in ('F', 'M', 'X')),
  birth date not null check (birth > '1900-01-01' and birth <= current_date),
  insurance text not null default 'Particular',
  phone text not null default '',
  created_at timestamptz not null default now(),
  unique (clinic_id, mrn),
  unique (id, clinic_id)
);

create table public.patient_clinical (
  patient_id uuid primary key,
  clinic_id uuid not null,
  blood text,
  conditions jsonb not null default '[]' check (jsonb_typeof(conditions) = 'array'),
  allergies jsonb not null default '[]' check (jsonb_typeof(allergies) = 'array'),
  meds jsonb not null default '[]' check (jsonb_typeof(meds) = 'array'),
  vitals jsonb,
  hba1c jsonb not null default '[]' check (jsonb_typeof(hba1c) = 'array'),
  labs jsonb not null default '[]' check (jsonb_typeof(labs) = 'array'),
  last_visit date,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null,
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  professional_id uuid not null,
  patient_id uuid,
  day date not null,
  start_time time not null,
  end_time time not null,
  reason text not null default '',
  status text not null default 'booked' check (status in ('booked', 'waiting', 'in_progress', 'done', 'no_show', 'cancelled')),
  mode text not null default 'presencial' check (mode in ('presencial', 'tele', 'break')),
  check_in time,
  ticket text,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time),
  check ((mode = 'break') = (patient_id is null)),
  foreign key (professional_id, clinic_id) references public.professionals (id, clinic_id) on delete cascade,
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade,
  -- Un profesional no puede tener dos turnos superpuestos
  exclude using gist (
    professional_id with =,
    tsrange(day + start_time, day + end_time) with &&
  ) where (status not in ('no_show', 'cancelled'))
);
create index on public.appointments (clinic_id, day);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  day date not null,
  author_id uuid not null references auth.users on delete restrict,
  s text not null default '',
  o text not null default '',
  a text not null default '',
  p text not null default '',
  tags jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  unique (patient_id, day, author_id),
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade
);

create table public.prescriptions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  professional_id uuid not null,
  drug text not null check (length(trim(drug)) > 1),
  dose text not null default '',
  status text not null default 'Pendiente' check (status in ('Pendiente', 'Dispensada', 'Anulada')),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade,
  foreign key (professional_id, clinic_id) references public.professionals (id, clinic_id) on delete cascade
);

create table public.lab_orders (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  test text not null,
  status text not null default 'En proceso' check (status in ('En proceso', 'Listo', 'Revisado')),
  flag text not null default '—',
  created_at timestamptz not null default now(),
  foreign key (patient_id, clinic_id) references public.patients (id, clinic_id) on delete cascade
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics on delete cascade,
  user_id uuid,
  action text not null,
  table_name text not null,
  record_id uuid,
  patient_id uuid,
  at timestamptz not null default now()
);
create index on public.audit_log (clinic_id, at desc);
create index on public.audit_log (patient_id, at desc);

-- ---------- Funciones auxiliares de permisos ----------
create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.clinic_id = c and m.user_id = auth.uid());
$$;

create or replace function public.is_clinician(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.clinic_id = c and m.user_id = auth.uid() and m.role = 'medico');
$$;

create or replace function public.is_admin(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.clinic_id = c and m.user_id = auth.uid() and m.is_admin);
$$;

create or replace function public.clinic_today(c uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone (select timezone from public.clinics where id = c))::date;
$$;

-- ---------- Auditoría ----------
create or replace function public.audit_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  -- Si se está dando de baja la clínica entera no hay dónde registrar (y el registro se borra con ella)
  if tg_op = 'DELETE' and not exists (select 1 from public.clinics where id = (j ->> 'clinic_id')::uuid) then
    return null;
  end if;
  insert into public.audit_log (clinic_id, user_id, action, table_name, record_id, patient_id)
  values (
    (j ->> 'clinic_id')::uuid, auth.uid(), lower(tg_op), tg_table_name,
    coalesce(j ->> 'id', j ->> 'patient_id')::uuid,
    case when tg_table_name = 'patients' then (j ->> 'id')::uuid else (j ->> 'patient_id')::uuid end
  );
  return null;
end $$;

create trigger audit after insert or update or delete on public.patients for each row execute function public.audit_write();
create trigger audit after insert or update or delete on public.patient_clinical for each row execute function public.audit_write();
create trigger audit after insert or update or delete on public.notes for each row execute function public.audit_write();
create trigger audit after insert or update or delete on public.prescriptions for each row execute function public.audit_write();
create trigger audit after insert or update or delete on public.appointments for each row execute function public.audit_write();
create trigger audit after insert or update or delete on public.lab_orders for each row execute function public.audit_write();

-- Número de historia clínica automático por clínica (HC-00001, HC-00002…)
create or replace function public.assign_mrn() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.mrn is null or new.mrn = '' then
    perform pg_advisory_xact_lock(hashtext(new.clinic_id::text));
    select 'HC-' || lpad((coalesce(max(nullif(regexp_replace(mrn, '\D', '', 'g'), '')::int), 0) + 1)::text, 5, '0')
      into new.mrn from public.patients where clinic_id = new.clinic_id;
  end if;
  return new;
end $$;
create trigger assign_mrn before insert on public.patients for each row execute function public.assign_mrn();

-- No se puede cambiar de clínica una fila ya creada
create or replace function public.lock_clinic_id() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.clinic_id <> old.clinic_id then raise exception 'No se puede cambiar la clínica de un registro'; end if;
  return new;
end $$;
create trigger lock_clinic before update on public.professionals for each row execute function public.lock_clinic_id();
create trigger lock_clinic before update on public.patients for each row execute function public.lock_clinic_id();
create trigger lock_clinic before update on public.appointments for each row execute function public.lock_clinic_id();
create trigger lock_clinic before update on public.prescriptions for each row execute function public.lock_clinic_id();
create trigger lock_clinic before update on public.lab_orders for each row execute function public.lock_clinic_id();

-- ---------- Seguridad por filas (RLS) ----------
alter table public.clinics enable row level security;
alter table public.professionals enable row level security;
alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.patients enable row level security;
alter table public.patient_clinical enable row level security;
alter table public.appointments enable row level security;
alter table public.notes enable row level security;
alter table public.prescriptions enable row level security;
alter table public.lab_orders enable row level security;
alter table public.audit_log enable row level security;

create policy "ver mi clínica" on public.clinics for select to authenticated using (public.is_member(id));
create policy "admin edita clínica" on public.clinics for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));

create policy "ver profesionales" on public.professionals for select to authenticated using (public.is_member(clinic_id));
create policy "admin crea profesionales" on public.professionals for insert to authenticated with check (public.is_admin(clinic_id));
create policy "admin edita profesionales" on public.professionals for update to authenticated using (public.is_admin(clinic_id)) with check (public.is_admin(clinic_id));

create policy "ver equipo" on public.members for select to authenticated using (public.is_member(clinic_id));
create policy "admin edita equipo" on public.members for update to authenticated using (public.is_admin(clinic_id)) with check (public.is_admin(clinic_id));
create policy "admin quita miembros" on public.members for delete to authenticated using (public.is_admin(clinic_id) and user_id <> auth.uid());

create policy "admin ve invitaciones" on public.invites for select to authenticated using (public.is_admin(clinic_id));
create policy "admin invita" on public.invites for insert to authenticated with check (public.is_admin(clinic_id) and created_by = auth.uid());
create policy "admin borra invitaciones" on public.invites for delete to authenticated using (public.is_admin(clinic_id));

create policy "ver pacientes" on public.patients for select to authenticated using (public.is_member(clinic_id));
create policy "crear pacientes" on public.patients for insert to authenticated with check (public.is_member(clinic_id));
create policy "editar pacientes" on public.patients for update to authenticated using (public.is_member(clinic_id)) with check (public.is_member(clinic_id));
-- Sin política de borrado: la historia clínica se conserva.

-- patient_clinical y notes: sin políticas de lectura directa a propósito.
-- Se leen y escriben solo con get_patient_record / save_clinical / save_note.

create policy "ver turnos" on public.appointments for select to authenticated using (public.is_member(clinic_id));
create policy "crear turnos" on public.appointments for insert to authenticated with check (public.is_member(clinic_id) and created_by = auth.uid());
create policy "editar turnos" on public.appointments for update to authenticated using (public.is_member(clinic_id)) with check (public.is_member(clinic_id));

create policy "médicos ven recetas" on public.prescriptions for select to authenticated using (public.is_clinician(clinic_id));
create policy "médicos recetan" on public.prescriptions for insert to authenticated with check (
  public.is_clinician(clinic_id) and created_by = auth.uid()
  and professional_id = (select m.professional_id from public.members m where m.clinic_id = prescriptions.clinic_id and m.user_id = auth.uid())
);
create policy "médicos actualizan recetas" on public.prescriptions for update to authenticated using (public.is_clinician(clinic_id)) with check (public.is_clinician(clinic_id));

create policy "médicos ven laboratorio" on public.lab_orders for select to authenticated using (public.is_clinician(clinic_id));
create policy "médicos cargan laboratorio" on public.lab_orders for insert to authenticated with check (public.is_clinician(clinic_id));
create policy "médicos revisan laboratorio" on public.lab_orders for update to authenticated using (public.is_clinician(clinic_id)) with check (public.is_clinician(clinic_id));

create policy "admin ve auditoría" on public.audit_log for select to authenticated using (public.is_admin(clinic_id));

-- ---------- Funciones que usa la app ----------

-- Alta de una clínica nueva por quien se registra (queda como administrador)
create or replace function public.create_clinic(
  clinic_name text, city text, full_name text,
  is_professional boolean default true, specialty text default '', room text default 'Consultorio 1'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid; p uuid;
begin
  if auth.uid() is null then raise exception 'Tenés que iniciar sesión'; end if;
  if exists (select 1 from public.members where user_id = auth.uid()) then
    raise exception 'Tu usuario ya pertenece a una clínica';
  end if;
  insert into public.clinics (name, city) values (trim(clinic_name), coalesce(trim(city), '')) returning id into c;
  if is_professional then
    insert into public.professionals (clinic_id, name, specialty, room) values (c, trim(full_name), coalesce(specialty, ''), coalesce(room, '')) returning id into p;
    insert into public.members (clinic_id, user_id, role, is_admin, professional_id, full_name) values (c, auth.uid(), 'medico', true, p, trim(full_name));
  else
    insert into public.members (clinic_id, user_id, role, is_admin, full_name) values (c, auth.uid(), 'administracion', true, trim(full_name));
  end if;
  return c;
end $$;

-- Acepta las invitaciones pendientes para el mail del usuario
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer := 0; e text := lower(auth.jwt() ->> 'email'); i record;
begin
  if auth.uid() is null or e is null then return 0; end if;
  for i in select * from public.invites where email = e and accepted_at is null loop
    insert into public.members (clinic_id, user_id, role, is_admin, professional_id, full_name)
    values (i.clinic_id, auth.uid(), i.role, i.is_admin, i.professional_id, i.full_name)
    on conflict (clinic_id, user_id) do nothing;
    update public.invites set accepted_at = now() where id = i.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Lee la historia clínica de un paciente y deja registro del acceso
create or replace function public.get_patient_record(pid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c uuid; res jsonb;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para ver datos clínicos'; end if;
  insert into public.audit_log (clinic_id, user_id, action, table_name, record_id, patient_id)
  values (c, auth.uid(), 'view', 'patient_record', pid, pid);
  select jsonb_build_object(
    'clinical', (select to_jsonb(pc) - 'clinic_id' from public.patient_clinical pc where pc.patient_id = pid),
    'note', (select to_jsonb(n) from public.notes n where n.patient_id = pid and n.author_id = auth.uid() and n.day = public.clinic_today(c)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('day', n.day, 's', n.s, 'o', n.o, 'a', n.a, 'p', n.p) order by n.day desc)
                         from public.notes n where n.patient_id = pid and n.day < public.clinic_today(c)), '[]')
  ) into res;
  return res;
end $$;

-- Guarda la evolución del día del médico (una por paciente, día y autor)
create or replace function public.save_note(pid uuid, s text, o text, a text, p text, tags jsonb default '[]') returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para escribir evoluciones'; end if;
  insert into public.notes (clinic_id, patient_id, day, author_id, s, o, a, p, tags)
  values (c, pid, public.clinic_today(c), auth.uid(), s, o, a, p, coalesce(tags, '[]'))
  on conflict (patient_id, day, author_id) do update
    set s = excluded.s, o = excluded.o, a = excluded.a, p = excluded.p, tags = excluded.tags, updated_at = now();
end $$;

-- Guarda antecedentes, alergias, medicación y signos vitales
create or replace function public.save_clinical(pid uuid, data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para editar datos clínicos'; end if;
  insert into public.patient_clinical (patient_id, clinic_id, blood, conditions, allergies, meds, vitals, updated_by)
  values (pid, c, data ->> 'blood', coalesce(data -> 'conditions', '[]'), coalesce(data -> 'allergies', '[]'),
          coalesce(data -> 'meds', '[]'), data -> 'vitals', auth.uid())
  on conflict (patient_id) do update set
    blood = excluded.blood, conditions = excluded.conditions, allergies = excluded.allergies,
    meds = excluded.meds, vitals = excluded.vitals, updated_at = now(), updated_by = auth.uid();
end $$;

-- Registra la llegada: asigna número de turno del día por profesional (A-001…)
create or replace function public.check_in(appt uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.appointments; pre text; t text;
begin
  select * into r from public.appointments where id = appt;
  if r.id is null or not public.is_member(r.clinic_id) then raise exception 'Turno no encontrado'; end if;
  if r.status <> 'booked' then raise exception 'Ese turno ya no está pendiente de llegada'; end if;
  perform pg_advisory_xact_lock(hashtext(r.professional_id::text || r.day::text));
  select prefix into pre from public.professionals where id = r.professional_id;
  select pre || '-' || lpad((coalesce(max(split_part(ticket, '-', 2)::int), 0) + 1)::text, 3, '0') into t
    from public.appointments where professional_id = r.professional_id and day = r.day and ticket is not null;
  update public.appointments
     set status = 'waiting', ticket = coalesce(r.ticket, t),
         check_in = (now() at time zone (select timezone from public.clinics where id = r.clinic_id))::time(0)
   where id = appt;
  return coalesce(r.ticket, t);
end $$;

-- Termina la consulta en curso del profesional y llama al siguiente que llegó
create or replace function public.call_next(prof uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c uuid; d date; nxt uuid;
begin
  select clinic_id into c from public.professionals where id = prof;
  if c is null or not public.is_member(c) then raise exception 'Profesional no encontrado'; end if;
  d := public.clinic_today(c);
  update public.appointments set status = 'done' where professional_id = prof and day = d and status = 'in_progress';
  select id into nxt from public.appointments
   where professional_id = prof and day = d and status = 'waiting' order by check_in, start_time limit 1;
  if nxt is not null then update public.appointments set status = 'in_progress' where id = nxt; end if;
  return nxt;
end $$;

-- Solo usuarios con sesión iniciada pueden usar estas funciones
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- Avisos en vivo para que recepción y consultorios vean los mismos cambios
do $$ begin
  alter publication supabase_realtime add table public.appointments;
exception when undefined_object then null; end $$;
