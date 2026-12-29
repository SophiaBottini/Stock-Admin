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
