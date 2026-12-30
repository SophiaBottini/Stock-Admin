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
