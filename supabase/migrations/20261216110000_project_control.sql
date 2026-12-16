-- Project scope is deliberately private to its authenticated supervisor.
create table public.project_control (
 owner_id uuid not null references auth.users(id) on delete cascade,
 obra text not null check(length(obra) between 1 and 500),
 revision integer not null default 1 check(revision > 0),
 data jsonb not null check(jsonb_typeof(data)='object' and data->>'schema'='1'),
 updated_at timestamptz not null default now(),
 primary key(owner_id,obra)
);
create table public.project_control_history (
 owner_id uuid not null, obra text not null, revision integer not null,
 data jsonb not null, updated_at timestamptz not null,
 primary key(owner_id,obra,revision),
 foreign key(owner_id,obra) references public.project_control(owner_id,obra) on delete cascade
);
alter table public.project_control enable row level security;
alter table public.project_control_history enable row level security;
revoke all on public.project_control,public.project_control_history from anon,authenticated;
grant select,insert,update on public.project_control to authenticated;
grant select on public.project_control_history to authenticated;
create policy project_read on public.project_control for select to authenticated using(owner_id=auth.uid());
create policy project_insert on public.project_control for insert to authenticated with check(owner_id=auth.uid() and revision=1);
create policy project_update on public.project_control for update to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
create policy project_history_read on public.project_control_history for select to authenticated using(owner_id=auth.uid());
create function public.project_control_archive() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id<>old.owner_id or new.obra<>old.obra or new.revision<>old.revision+1 then raise exception 'Revisión o identidad de proyecto incorrecta'; end if;
 insert into public.project_control_history(owner_id,obra,revision,data,updated_at) values(old.owner_id,old.obra,old.revision,old.data,old.updated_at);
 new.updated_at=now(); return new;
end; $$;
revoke all on function public.project_control_archive() from public,anon,authenticated;
create trigger project_control_revision before update on public.project_control for each row execute function public.project_control_archive();
insert into storage.buckets(id,name,public,file_size_limit) values('project-originals','project-originals',false,52428800) on conflict(id) do nothing;
create policy project_originals_select on storage.objects for select to authenticated using(bucket_id='project-originals' and (storage.foldername(name))[1]=auth.uid()::text);
create policy project_originals_insert on storage.objects for insert to authenticated with check(bucket_id='project-originals' and (storage.foldername(name))[1]=auth.uid()::text);
