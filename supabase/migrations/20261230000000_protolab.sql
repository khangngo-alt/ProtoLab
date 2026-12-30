-- ProtoLab's online storage. Paste all of it into Supabase's SQL Editor and press Run, once.
-- Everyone who signs in reaches only their own rows. Visitors who aren't signed in reach nothing.
begin;

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  board text check (char_length(board) <= 64),
  doc jsonb not null check ((jsonb_typeof(doc -> 'parts') = 'array' and jsonb_typeof(doc -> 'wires') = 'array' and jsonb_typeof(doc -> 'files') = 'array') is true),
  -- Goes up with every save, so a second tab can tell that it is behind.
  revision integer not null default 0,
  size integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);
create index on public.projects (user_id, updated_at desc);

create table public.checkpoints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  user_id uuid not null default auth.uid(),
  name text not null check (char_length(name) between 1 and 80),
  doc jsonb not null check ((jsonb_typeof(doc -> 'parts') = 'array' and jsonb_typeof(doc -> 'wires') = 'array' and jsonb_typeof(doc -> 'files') = 'array') is true),
  size integer not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  -- A checkpoint can only belong to a project of the same person.
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);
create index on public.checkpoints (project_id, created_at desc);
create index on public.checkpoints (user_id);

create table public.lab_progress (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  lab text not null check (lab ~ '^[a-z][a-z0-9-]{0,39}$'),
  project text not null check (char_length(project) between 1 and 64),
  done integer not null check (done between 0 and 40),
  total integer not null check (total between 1 and 40),
  finished boolean not null,
  primary key (user_id, lab)
);

-- Keeps one person from filling the free space: 200 projects, 20 checkpoints each, 1 MB apiece and 20 MB in all.
create function public.protolab_check_room() returns trigger language plpgsql set search_path = '' as $$
declare used bigint;
begin
  new.size := octet_length(new.doc::text);
  if new.size > 1000000 then raise exception 'This project is too large to save.' using errcode = 'P0001'; end if;
  -- One save at a time for each person, so that two at once can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if tg_op = 'INSERT' then
    if tg_table_name = 'projects' then
      if (select count(*) from public.projects p where p.user_id = new.user_id) >= 200 then
        raise exception 'Your account can hold 200 projects. Delete one to make room.' using errcode = 'P0001';
      end if;
    elsif (select count(*) from public.checkpoints c where c.project_id = (to_jsonb(new) ->> 'project_id')::uuid) >= 20 then
      raise exception 'A project can have 20 checkpoints. Delete one to save another.' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'INSERT' or new.size > old.size then
    select coalesce((select sum(p.size) from public.projects p where p.user_id = new.user_id), 0)
         + coalesce((select sum(c.size) from public.checkpoints c where c.user_id = new.user_id), 0) into used;
    if tg_op = 'UPDATE' then used := used - old.size; end if;
    if used + new.size > 20000000 then
      raise exception 'Your account is full. Delete projects or checkpoints you don''t need to make room.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger room before insert or update of doc on public.projects for each row execute function public.protolab_check_room();
create trigger room before insert on public.checkpoints for each row execute function public.protolab_check_room();

create function public.protolab_next_revision() returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger revision before update on public.projects for each row execute function public.protolab_next_revision();

-- Doing a lab again doesn't undo having finished it.
create function public.protolab_stay_finished() returns trigger language plpgsql set search_path = '' as $$
begin
  new.finished := new.finished or old.finished;
  return new;
end $$;
create trigger finished before update on public.lab_progress for each row execute function public.protolab_stay_finished();

-- Removes the account that asks, and with it everything above that belongs to it.
create function public.delete_my_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;

alter table public.projects enable row level security;
alter table public.checkpoints enable row level security;
alter table public.lab_progress enable row level security;
create policy "own projects" on public.projects for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own checkpoints" on public.checkpoints for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own progress" on public.lab_progress for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Start from nothing, then allow only what the site does. Owner, revision and size can't be set from outside.
revoke all on public.projects, public.checkpoints, public.lab_progress from public, anon, authenticated;
grant select, delete on public.projects, public.checkpoints, public.lab_progress to authenticated;
grant insert (name, board, doc), update (name, board, doc) on public.projects to authenticated;
grant insert (project_id, name, doc) on public.checkpoints to authenticated;
grant insert (lab, project, done, total, finished), update (lab, project, done, total, finished) on public.lab_progress to authenticated;
revoke all on function public.delete_my_account(), public.protolab_check_room(), public.protolab_next_revision(), public.protolab_stay_finished() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

commit;
