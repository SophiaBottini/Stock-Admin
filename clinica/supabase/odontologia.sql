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
