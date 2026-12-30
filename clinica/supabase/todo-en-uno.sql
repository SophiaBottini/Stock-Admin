-- Alivia: base completa en un solo archivo. Pegalo entero en Supabase → SQL Editor y tocá Run (una sola vez, en un proyecto nuevo).
-- Se arma juntando, en este orden: schema.sql, recordatorios.sql, bot.sql, importacion.sql, odontologia.sql, perio.sql y planes.sql.

-- ============================== schema.sql ==============================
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

-- ============================== recordatorios.sql ==============================
-- =====================================================================
-- Alivia · Recordatorios de turno por WhatsApp
-- Se ejecuta DESPUÉS de schema.sql (se puede volver a ejecutar sin problema).
--
-- Dos formas de mandar recordatorios:
--   * Manual: recepción toca "Enviar por WhatsApp" y se abre WhatsApp con el
--     mensaje armado (no necesita nada de Meta).
--   * Automática: la función enviar-recordatorios (Supabase Edge Function)
--     manda una plantilla aprobada por Meta X horas antes del turno, y la
--     función whatsapp-webhook registra si el paciente confirma o cancela.
-- =====================================================================

-- ---------- Configuración por clínica ----------
alter table public.clinics add column if not exists address text not null default '';
alter table public.clinics add column if not exists phone text not null default '';
alter table public.clinics add column if not exists reminders_auto boolean not null default false;
alter table public.clinics add column if not exists reminder_hours integer not null default 24;
alter table public.clinics add column if not exists reminder_text text not null default
  'Hola {paciente}, te recordamos tu turno en {clinica} el {fecha} a las {hora} con {profesional}. {direccion}¿Nos confirmás si venís? Respondé SÍ o NO.';
do $$ begin
  alter table public.clinics add constraint reminder_hours_range check (reminder_hours between 2 and 72);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.clinics add constraint reminder_text_len check (length(reminder_text) between 10 and 600);
exception when duplicate_object then null; end $$;

-- ---------- Paciente: puede pedir no recibir mensajes (Ley 25.326) ----------
alter table public.patients add column if not exists reminders_off boolean not null default false;

-- ---------- Estado del recordatorio en cada turno ----------
alter table public.appointments add column if not exists reminder text;
alter table public.appointments add column if not exists reminder_at timestamptz;
alter table public.appointments add column if not exists reminder_error text;
alter table public.appointments add column if not exists confirmation text;
alter table public.appointments add column if not exists confirmation_at timestamptz;
do $$ begin
  alter table public.appointments add constraint reminder_values
    check (reminder is null or reminder in ('sending', 'sent', 'delivered', 'read', 'failed', 'manual'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.appointments add constraint confirmation_values
    check (confirmation is null or confirmation in ('confirmed', 'cancelled'));
exception when duplicate_object then null; end $$;

-- ---------- Registro de mensajes (enviados y respuestas) ----------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  appointment_id uuid references public.appointments on delete set null,
  patient_id uuid references public.patients on delete set null,
  direction text not null check (direction in ('out', 'in')),
  channel text not null check (channel in ('api', 'manual')),
  phone text not null default '',
  body text not null default '',
  provider_id text,
  status text not null default 'sent',
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists messages_provider on public.messages (provider_id);
create index if not exists messages_phone on public.messages (phone, created_at desc);
create index if not exists messages_appt on public.messages (appointment_id);
alter table public.messages enable row level security;

drop policy if exists "ver mensajes" on public.messages;
create policy "ver mensajes" on public.messages for select to authenticated using (public.is_member(clinic_id));
-- Se escriben solo con las funciones de abajo o desde las Edge Functions (service_role)

-- Admin puede editar la configuración de recordatorios (la política "admin edita clínica" ya existe)
-- Recepción puede marcar "no quiere mensajes" desde la app: lo hace con set_reminders_off()

-- ---------- Funciones para la app ----------

-- Recepción mandó el recordatorio a mano por WhatsApp
create or replace function public.mark_reminder_manual(appt uuid, body text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare r public.appointments;
begin
  select * into r from public.appointments where id = appt;
  if r.id is null or not public.is_member(r.clinic_id) then raise exception 'Turno no encontrado'; end if;
  update public.appointments set reminder = 'manual', reminder_at = now(), reminder_error = null where id = appt;
  insert into public.messages (clinic_id, appointment_id, patient_id, direction, channel, phone, body, created_by)
  select r.clinic_id, r.id, r.patient_id, 'out', 'manual', p.phone, coalesce(body, ''), auth.uid()
    from public.patients p where p.id = r.patient_id;
end $$;

-- El paciente confirmó o canceló por teléfono o por WhatsApp manual
create or replace function public.set_confirmation(appt uuid, value text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.appointments;
begin
  if value is not null and value not in ('confirmed', 'cancelled') then raise exception 'Valor inválido'; end if;
  select * into r from public.appointments where id = appt;
  if r.id is null or not public.is_member(r.clinic_id) then raise exception 'Turno no encontrado'; end if;
  update public.appointments
     set confirmation = value, confirmation_at = case when value is null then null else now() end,
         status = case when value = 'cancelled' and status = 'booked' then 'cancelled'
                       when value is distinct from 'cancelled' and status = 'cancelled' then 'booked'
                       else status end
   where id = appt;
end $$;

-- Marcar que un paciente no quiere recibir recordatorios (o volver a activarlos)
create or replace function public.set_reminders_off(pid uuid, off boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_member(c) then raise exception 'Paciente no encontrado'; end if;
  update public.patients set reminders_off = off where id = pid;
end $$;

revoke execute on function public.mark_reminder_manual(uuid, text) from public, anon;
revoke execute on function public.set_confirmation(uuid, text) from public, anon;
revoke execute on function public.set_reminders_off(uuid, boolean) from public, anon;
grant execute on function public.mark_reminder_manual(uuid, text) to authenticated;
grant execute on function public.set_confirmation(uuid, text) to authenticated;
grant execute on function public.set_reminders_off(uuid, boolean) to authenticated;

-- ---------- Funciones para el envío automático (solo service_role) ----------

-- Turnos a los que les toca recordatorio ahora: clínica con envío automático,
-- turno reservado sin recordatorio, dentro de las próximas N horas y todavía no empezado.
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
     and a.status = 'booked' and a.mode <> 'break'
     and a.reminder is null
     and not p.reminders_off and p.phone <> ''
     and (a.day + a.start_time) at time zone c.timezone > now()
     and (a.day + a.start_time) at time zone c.timezone <= now() + make_interval(hours => c.reminder_hours)
   order by a.day, a.start_time
   limit 500;
$$;

-- Reserva un turno para enviarle el recordatorio (evita mandar dos veces si el envío corre en paralelo)
create or replace function public.claim_reminder(appt uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.appointments set reminder = 'sending', reminder_at = now() where id = appt and reminder is null;
  return found;
end $$;

-- Registra el resultado de un envío automático
create or replace function public.reminder_result(appt uuid, ok boolean, provider_id text, phone text, body text, err text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.appointments;
begin
  select * into r from public.appointments where id = appt;
  if r.id is null then return; end if;
  update public.appointments
     set reminder = case when ok then 'sent' else 'failed' end, reminder_at = now(), reminder_error = case when ok then null else left(err, 300) end
   where id = appt;
  if ok then
    insert into public.messages (clinic_id, appointment_id, patient_id, direction, channel, phone, body, provider_id)
    values (r.clinic_id, r.id, r.patient_id, 'out', 'api', phone, body, provider_id);
  end if;
end $$;

-- Actualiza el estado de entrega que informa WhatsApp (entregado, leído, falló)
create or replace function public.reminder_status(pid text, st text, err text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where provider_id = pid and direction = 'out' limit 1;
  if m.id is null then return; end if;
  update public.messages set status = st where id = m.id;
  if m.appointment_id is not null and st in ('delivered', 'read', 'failed') then
    update public.appointments
       set reminder = case
             when st = 'failed' then 'failed'
             when st = 'read' then 'read'
             when st = 'delivered' and reminder in ('sent', 'sending') then 'delivered'
             else reminder end,
           reminder_error = case when st = 'failed' then left(coalesce(err, 'WhatsApp no pudo entregar el mensaje'), 300) else reminder_error end
     where id = m.appointment_id;
  end if;
end $$;

-- Normaliza un teléfono argentino al formato de WhatsApp (549 + área + número, sin 0 ni 15).
-- Misma regla que supabase/functions/_shared/phone.js
create or replace function public.phone_norm(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(raw, ''), '\D', '', 'g'); i int;
begin
  if d like '54%' and length(d) >= 12 then d := substr(d, 3); if d like '9%' and length(d) = 11 then d := substr(d, 2); end if; end if;
  if d like '0%' then d := substr(d, 2); end if;
  if length(d) = 12 then
    for i in 3..5 loop
      if substr(d, i, 2) = '15' then d := substr(d, 1, i - 1) || substr(d, i + 2); exit; end if;
    end loop;
  end if;
  if length(d) <> 10 then return null; end if;
  return '549' || d;
end $$;

-- Respuesta del paciente. context_id = id del mensaje que contestó (si lo tiene).
-- action: 'confirm', 'cancel', 'stop' (no quiere más mensajes) o 'text' (otra cosa).
-- Devuelve el turno y la clínica para que la función arme la respuesta.
create or replace function public.reminder_reply(p_context text, p_from text, p_action text, p_body text, p_provider text)
returns table (appointment_id uuid, clinic_name text, clinic_phone text, applied boolean)
language plpgsql security definer set search_path = '' as $$
declare m public.messages; a public.appointments; ok boolean := false; cname text; cphone text;
begin
  -- 1) El mensaje que contestó; 2) si no, el último recordatorio enviado a ese número
  if p_context is not null then
    select * into m from public.messages x where x.direction = 'out' and x.provider_id = p_context limit 1;
  end if;
  if m.id is null then
    select * into m from public.messages x where x.direction = 'out' and public.phone_norm(x.phone) = p_from order by x.created_at desc limit 1;
  end if;
  if m.id is null then return; end if;

  insert into public.messages (clinic_id, appointment_id, patient_id, direction, channel, phone, body, provider_id)
  values (m.clinic_id, m.appointment_id, m.patient_id, 'in', 'api', p_from, left(coalesce(p_body, ''), 1000), p_provider);

  select c.name, c.phone into cname, cphone from public.clinics c where c.id = m.clinic_id;
  select * into a from public.appointments x where x.id = m.appointment_id;

  if p_action = 'stop' and m.patient_id is not null then
    update public.patients set reminders_off = true where id = m.patient_id;
    ok := true;
  elsif a.id is not null and a.status = 'booked'
        and (a.day + a.start_time) at time zone (select c.timezone from public.clinics c where c.id = a.clinic_id) > now() then
    if p_action = 'confirm' then
      update public.appointments x set confirmation = 'confirmed', confirmation_at = now() where x.id = a.id;
      ok := true;
    elsif p_action = 'cancel' then
      update public.appointments x set confirmation = 'cancelled', confirmation_at = now(), status = 'cancelled' where x.id = a.id;
      ok := true;
    end if;
  end if;
  return query select m.appointment_id, cname, cphone, ok;
end $$;

revoke execute on function public.due_reminders() from public, anon, authenticated;
revoke execute on function public.claim_reminder(uuid) from public, anon, authenticated;
revoke execute on function public.reminder_result(uuid, boolean, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.reminder_status(text, text, text) from public, anon, authenticated;
revoke execute on function public.reminder_reply(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.due_reminders() to service_role;
grant execute on function public.claim_reminder(uuid) to service_role;
grant execute on function public.reminder_result(uuid, boolean, text, text, text, text) to service_role;
grant execute on function public.reminder_status(text, text, text) to service_role;
grant execute on function public.reminder_reply(text, text, text, text, text) to service_role;
grant execute on function public.phone_norm(text) to authenticated, service_role;

-- ---------- Envío automático cada 15 minutos (pg_cron + pg_net) ----------
-- Ejecutar aparte, una vez creada la función enviar-recordatorios y cargado el secreto CRON_SECRET.
-- Reemplazar TU-PROYECTO y EL-SECRETO:
--
--   create extension if not exists pg_cron;
--   create extension if not exists pg_net;
--   select cron.schedule('recordatorios', '*/15 * * * *', $cron$
--     select net.http_post(
--       url := 'https://TU-PROYECTO.supabase.co/functions/v1/enviar-recordatorios',
--       headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'EL-SECRETO'),
--       body := '{}'::jsonb
--     );
--   $cron$);

-- ============================== bot.sql ==============================
-- Bot de turnos por WhatsApp. Correr después de schema.sql y recordatorios.sql.
-- Lo usa solo la Edge Function whatsapp-webhook con la service role: nada de esto es accesible desde el navegador,
-- salvo la lista de pedidos de "hablar con recepción", que ven los miembros de la clínica.

alter table public.clinics
  add column if not exists whatsapp_phone_id text unique, -- el "Phone number ID" de Meta del número de la clínica
  add column if not exists bot_enabled boolean not null default false,
  add column if not exists bot_config jsonb not null default '{}'::jsonb, -- días, horario, almuerzo, prestaciones, obras sociales (ver bot.js)
  add column if not exists specialty text not null default 'medicina' check (specialty in ('medicina', 'odontologia'));

alter table public.patients add column if not exists dni text;
alter table public.appointments add column if not exists source text not null default 'recepcion' check (source in ('recepcion', 'bot'));

-- Estado de cada charla (en qué paso está el paciente)
create table if not exists public.bot_sessions (
  clinic_id uuid not null references public.clinics on delete cascade,
  phone text not null,
  session jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (clinic_id, phone)
);
alter table public.bot_sessions enable row level security; -- sin políticas: solo la service role

-- Pacientes que pidieron hablar con una persona
create table if not exists public.bot_handoffs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  phone text not null,
  name text,
  body text,
  done boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.bot_handoffs enable row level security;
create policy "ver pedidos de recepción" on public.bot_handoffs for select to authenticated using (public.is_member(clinic_id));
create policy "marcar pedido atendido" on public.bot_handoffs for update to authenticated using (public.is_member(clinic_id)) with check (public.is_member(clinic_id));

-- Paciente por celular o DNI
create or replace function public.bot_find_patient(p_clinic uuid, p_phone text, p_dni text)
returns table (id uuid, name text, insurance text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.insurance from public.patients p
  where p.clinic_id = p_clinic
    and ((p_phone is not null and public.phone_norm(p.phone) = public.phone_norm(p_phone))
      or (p_dni is not null and regexp_replace(coalesce(p.dni, ''), '\D', '', 'g') = p_dni))
  order by p.created_at desc limit 1;
$$;

-- Horarios ocupados de un profesional en un día (turnos, bloqueos y almuerzo cargado en la agenda)
create or replace function public.bot_busy(p_clinic uuid, p_professional uuid, p_day date)
returns table (start_time time, end_time time)
language sql stable security definer set search_path = '' as $$
  select a.start_time, a.end_time from public.appointments a
  where a.clinic_id = p_clinic and a.professional_id = p_professional and a.day = p_day
    and a.status not in ('cancelled', 'no_show');
$$;

-- Reserva: si el horario se ocupó mientras tanto, devuelve null (la restricción de la agenda impide superposiciones)
create or replace function public.bot_book(p_clinic uuid, p_patient uuid, p_professional uuid, p_day date, p_start time, p_end time, p_reason text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not exists (select 1 from public.professionals x where x.id = p_professional and x.clinic_id = p_clinic and x.active) then return null; end if;
  insert into public.appointments (clinic_id, professional_id, patient_id, day, start_time, end_time, reason, status, mode, source)
  values (p_clinic, p_professional, p_patient, p_day, p_start, p_end, left(p_reason, 120), 'booked', 'presencial', 'bot')
  returning id into new_id;
  return new_id;
exception when exclusion_violation or unique_violation then
  return null;
end $$;

-- Próximos turnos del paciente
create or replace function public.bot_upcoming(p_clinic uuid, p_patient uuid)
returns table (id uuid, day date, start_time time, professional_id uuid, reason text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.day, a.start_time, a.professional_id, a.reason from public.appointments a
  join public.clinics c on c.id = a.clinic_id
  where a.clinic_id = p_clinic and a.patient_id = p_patient and a.status = 'booked'
    and (a.day + a.start_time) at time zone c.timezone > now()
  order by a.day, a.start_time limit 10;
$$;

-- Cancelar (solo turnos futuros del mismo paciente)
create or replace function public.bot_cancel(p_clinic uuid, p_patient uuid, p_appointment uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.appointments a set status = 'cancelled', confirmation = 'cancelled', confirmation_at = now()
  where a.id = p_appointment and a.clinic_id = p_clinic and a.patient_id = p_patient and a.status = 'booked';
  return found;
end $$;

revoke execute on function public.bot_find_patient(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.bot_busy(uuid, uuid, date) from public, anon, authenticated;
revoke execute on function public.bot_book(uuid, uuid, uuid, date, time, time, text) from public, anon, authenticated;
revoke execute on function public.bot_upcoming(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.bot_cancel(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.bot_find_patient(uuid, text, text) to service_role;
grant execute on function public.bot_busy(uuid, uuid, date) to service_role;
grant execute on function public.bot_book(uuid, uuid, uuid, date, time, time, text) to service_role;
grant execute on function public.bot_upcoming(uuid, uuid) to service_role;
grant execute on function public.bot_cancel(uuid, uuid, uuid) to service_role;

-- Que la API vea las columnas nuevas al instante
notify pgrst, 'reload schema';

-- ============================== importacion.sql ==============================
-- Importar pacientes desde Excel: correr después de schema.sql.
-- Muchas agendas viejas no tienen la fecha de nacimiento: se permite cargar el paciente sin ella.
alter table public.patients alter column birth drop not null;
alter table public.patients add column if not exists dni text;
alter table public.patients add column if not exists email text;
create index if not exists patients_dni on public.patients (clinic_id, dni);

-- Que la API vea las columnas nuevas al instante
notify pgrst, 'reload schema';

-- ============================== odontologia.sql ==============================
-- Guarda en la nube todo lo de la versión odontológica y la cobertura de los pacientes.
-- Correr después de schema.sql y recordatorios.sql (y de bot.sql si se usa).

-- ---------- Consultorio ----------
alter table public.clinics
  add column if not exists specialty text not null default 'medicina',
  add column if not exists nomenclador jsonb not null default '{}'::jsonb; -- { "OSDE": [{ code, name, service, value, copay }] }
do $$ begin
  alter table public.clinics add constraint clinics_specialty check (specialty in ('medicina', 'odontologia'));
exception when duplicate_object then null; end $$;

-- ---------- Pacientes: DNI, mail y cobertura (obra social, plan, n.º de afiliado) ----------
alter table public.patients alter column birth drop not null;
alter table public.patients
  add column if not exists dni text,
  add column if not exists email text,
  add column if not exists coverage jsonb not null default '{}'::jsonb;
create index if not exists patients_dni on public.patients (clinic_id, dni);

-- ---------- Turnos: token de la prepaga al registrar la llegada ----------
alter table public.appointments
  add column if not exists auth jsonb; -- { status: 'cargado' | 'pendiente', token, at }

-- ---------- Ficha odontológica (solo profesionales, como el resto de la historia clínica) ----------
alter table public.patient_clinical
  add column if not exists teeth jsonb not null default '{}'::jsonb, -- odontograma: { "36": { faces: { O: "caries" }, state: null } }
  add column if not exists plan jsonb not null default '[]'::jsonb;  -- plan de tratamiento con código, estado y fecha de realización

create or replace function public.save_dental(pid uuid, teeth jsonb, plan jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para editar la ficha'; end if;
  insert into public.patient_clinical (patient_id, clinic_id, teeth, plan, updated_by)
  values (pid, c, coalesce(teeth, '{}'), coalesce(plan, '[]'), auth.uid())
  on conflict (patient_id) do update set teeth = excluded.teeth, plan = excluded.plan, updated_at = now(), updated_by = auth.uid();
end $$;
revoke execute on function public.save_dental(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_dental(uuid, jsonb, jsonb) to authenticated;

-- Liquidación: las prestaciones realizadas de todos los pacientes (con código y fecha), para administración
create or replace function public.done_treatments(p_clinic uuid, p_from date, p_to date)
returns table (patient_id uuid, item jsonb)
language sql stable security definer set search_path = '' as $$
  select pc.patient_id,
         i || jsonb_build_object('_token', (select ap.auth ->> 'token' from public.appointments ap
                                            where ap.patient_id = pc.patient_id and ap.day = (i ->> 'doneAt')::date
                                              and ap.auth ->> 'token' is not null limit 1))
  from public.patient_clinical pc, jsonb_array_elements(pc.plan) i
  where pc.clinic_id = p_clinic and public.is_member(p_clinic)
    and i ->> 'status' = 'realizado' and (i ->> 'doneAt')::date between p_from and p_to;
$$;
revoke execute on function public.done_treatments(uuid, date, date) from public, anon;
grant execute on function public.done_treatments(uuid, date, date) to authenticated;

-- Nomenclador: lo edita cualquier miembro de la clínica (administración o recepción)
create or replace function public.set_nomenclador(p_clinic uuid, p_coverage text, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_clinic) then raise exception 'Sin permiso'; end if;
  update public.clinics set nomenclador = jsonb_set(nomenclador, array[p_coverage], coalesce(p_items, '[]')) where id = p_clinic;
end $$;
revoke execute on function public.set_nomenclador(uuid, text, jsonb) from public, anon;
grant execute on function public.set_nomenclador(uuid, text, jsonb) to authenticated;

-- ---------- Estudios: panorámicas, radiografías, análisis (archivos en Storage) ----------
create table if not exists public.studies (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics on delete cascade,
  patient_id uuid not null references public.patients on delete cascade,
  kind text not null default 'otro',
  day date not null default current_date,
  tooth text,
  note text not null default '',
  name text not null,
  mime text not null default 'application/octet-stream',
  size bigint not null default 0,
  path text not null, -- <clinic_id>/<patient_id>/<id>
  created_by uuid references auth.users on delete set null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists studies_patient on public.studies (patient_id, day desc);
alter table public.studies enable row level security;
drop policy if exists "profesionales ven estudios" on public.studies;
drop policy if exists "profesionales suben estudios" on public.studies;
drop policy if exists "profesionales borran estudios" on public.studies;
create policy "profesionales ven estudios" on public.studies for select to authenticated using (public.is_clinician(clinic_id));
create policy "profesionales suben estudios" on public.studies for insert to authenticated with check (public.is_clinician(clinic_id) and created_by = auth.uid());
create policy "profesionales borran estudios" on public.studies for delete to authenticated using (public.is_clinician(clinic_id));

-- Bucket privado: cada archivo vive en una carpeta con el id de la clínica
insert into storage.buckets (id, name, public, file_size_limit)
values ('estudios', 'estudios', false, 52428800) -- 50 MB por archivo
on conflict (id) do nothing;
drop policy if exists "estudios: ver" on storage.objects;
drop policy if exists "estudios: subir" on storage.objects;
drop policy if exists "estudios: borrar" on storage.objects;
create policy "estudios: ver" on storage.objects for select to authenticated
  using (bucket_id = 'estudios' and public.is_clinician(((storage.foldername(name))[1])::uuid));
create policy "estudios: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'estudios' and public.is_clinician(((storage.foldername(name))[1])::uuid));
create policy "estudios: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'estudios' and public.is_clinician(((storage.foldername(name))[1])::uuid));

-- Que la API vea las columnas nuevas al instante
notify pgrst, 'reload schema';

-- ============================== perio.sql ==============================
-- Periodontograma: los exámenes de cada paciente (con su fecha), guardados con la ficha clínica.
-- Solo los profesionales los ven y los editan, igual que el odontograma.
alter table public.patient_clinical add column if not exists perios jsonb not null default '[]'::jsonb;

create or replace function public.save_perio(pid uuid, perios jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  select clinic_id into c from public.patients where id = pid;
  if c is null or not public.is_clinician(c) then raise exception 'Sin permiso para editar la ficha'; end if;
  if jsonb_typeof(coalesce(perios, '[]')) <> 'array' then raise exception 'Formato de periodontograma inválido'; end if;
  insert into public.patient_clinical (patient_id, clinic_id, perios, updated_by)
  values (pid, c, coalesce(perios, '[]'), auth.uid())
  on conflict (patient_id) do update set perios = excluded.perios, updated_at = now(), updated_by = auth.uid();
end $$;
revoke execute on function public.save_perio(uuid, jsonb) from public, anon;
grant execute on function public.save_perio(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ============================== planes.sql ==============================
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
