-- Preserve legacy work references and restrict new metadata through existing obras RLS.
alter table public.obras add column if not exists titulo_proyecto text, add column if not exists proyecto_importado jsonb;
