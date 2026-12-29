-- Importar pacientes desde Excel: correr después de schema.sql.
-- Muchas agendas viejas no tienen la fecha de nacimiento: se permite cargar el paciente sin ella.
alter table public.patients alter column birth drop not null;
alter table public.patients add column if not exists dni text;
alter table public.patients add column if not exists email text;
create index if not exists patients_dni on public.patients (clinic_id, dni);

-- Que la API vea las columnas nuevas al instante
notify pgrst, 'reload schema';
