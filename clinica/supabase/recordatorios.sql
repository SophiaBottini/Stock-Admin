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
