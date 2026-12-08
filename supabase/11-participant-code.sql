-- Rising Star Talent Club
-- Run this once in the Supabase SQL editor after supabase/10-service-role-grants.sql.
-- Every entry gets a unique participant code from one sequence: RS00001, RS00002, ...
-- The database assigns it, so a browser cannot choose or fake a code.
-- Re-running this file is safe.

create sequence if not exists public.participant_code_seq start with 1 increment by 1;

alter table public.entries add column if not exists participant_code text;

create or replace function public.format_participant_code(n bigint)
returns text
language sql
immutable
as $$
  select 'RS' || lpad(n::text, greatest(5, char_length(n::text)), '0');
$$;

-- Give existing entries a code, oldest first.
do $$
declare
  r record;
begin
  for r in
    select id from public.entries
    where participant_code is null
    order by created_at, id
  loop
    update public.entries
      set participant_code = public.format_participant_code(nextval('public.participant_code_seq'))
      where id = r.id;
  end loop;
end $$;

-- New entries: always take the next number, whatever the insert sent.
create or replace function public.assign_participant_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.participant_code := public.format_participant_code(nextval('public.participant_code_seq'));
  return new;
end;
$$;

drop trigger if exists entries_assign_participant_code on public.entries;
create trigger entries_assign_participant_code
  before insert on public.entries
  for each row
  execute function public.assign_participant_code();

-- The code never changes after it is given.
create or replace function public.keep_participant_code()
returns trigger
language plpgsql
as $$
begin
  new.participant_code := old.participant_code;
  return new;
end;
$$;

drop trigger if exists entries_keep_participant_code on public.entries;
create trigger entries_keep_participant_code
  before update of participant_code on public.entries
  for each row
  execute function public.keep_participant_code();

create unique index if not exists entries_participant_code_uidx
  on public.entries (participant_code);

alter table public.entries alter column participant_code set not null;
