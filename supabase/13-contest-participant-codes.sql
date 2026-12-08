-- Rising Star Talent Club
-- Run this once in the Supabase SQL editor after supabase/12-contest-entry-page.sql.
--
-- Participant code format: RSTC-<contest code>-<participant number>, e.g. RSTC-04-01
--   RSTC  fixed prefix
--   04    the contest's own number (1st contest = 01, 2nd = 02, ...), not the table id
--   01    the participant's number inside that contest (01, 02, 03, ...)
-- Numbers grow past two digits when needed (RSTC-04-100).
-- This replaces the RS00001 codes from supabase/11-participant-code.sql and
-- renumbers existing entries. Re-running this file is safe.

-- 1. Contest codes: one sequence, oldest contest first.
create sequence if not exists public.contest_code_seq start with 1 increment by 1;

alter table public.contests add column if not exists contest_code integer;
alter table public.contests add column if not exists last_participant_no integer not null default 0;

do $$
declare
  r record;
begin
  for r in
    select id from public.contests
    where contest_code is null
    order by created_at, id
  loop
    update public.contests
      set contest_code = nextval('public.contest_code_seq')
      where id = r.id;
  end loop;
end $$;

create or replace function public.assign_contest_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.contest_code := nextval('public.contest_code_seq');
  new.last_participant_no := 0;
  return new;
end;
$$;

drop trigger if exists contests_assign_contest_code on public.contests;
create trigger contests_assign_contest_code
  before insert on public.contests
  for each row
  execute function public.assign_contest_code();

-- A contest keeps its code forever.
create or replace function public.keep_contest_code()
returns trigger
language plpgsql
as $$
begin
  new.contest_code := old.contest_code;
  return new;
end;
$$;

drop trigger if exists contests_keep_contest_code on public.contests;
create trigger contests_keep_contest_code
  before update of contest_code on public.contests
  for each row
  execute function public.keep_contest_code();

create unique index if not exists contests_contest_code_uidx on public.contests (contest_code);
alter table public.contests alter column contest_code set not null;

-- 2. Participant numbers inside each contest.
alter table public.entries add column if not exists participant_no integer;

create or replace function public.format_two(n bigint)
returns text
language sql
immutable
as $$
  select lpad(n::text, greatest(2, char_length(n::text)), '0');
$$;

-- Renumber existing entries per contest, oldest first. The lock trigger from
-- file 11 is removed while codes are rewritten, then added back below.
drop trigger if exists entries_keep_participant_code on public.entries;

do $$
declare
  c record;
  e record;
  n integer;
begin
  for c in select slug, contest_code from public.contests loop
    n := 0;
    for e in
      select id from public.entries
      where contest_slug = c.slug
      order by created_at, id
    loop
      n := n + 1;
      update public.entries
        set participant_no = n,
            participant_code = 'RSTC-' || public.format_two(c.contest_code) || '-' || public.format_two(n)
        where id = e.id;
    end loop;
    update public.contests set last_participant_no = n where slug = c.slug;
  end loop;
end $$;

-- New entries take the contest's next number. Locking the contest row keeps
-- numbers unique when two parents enter at the same moment, and a failed
-- insert gives its number back, so there are no gaps.
create or replace function public.assign_participant_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  code integer;
  next_no integer;
begin
  update public.contests
    set last_participant_no = last_participant_no + 1
    where slug = new.contest_slug
    returning contest_code, last_participant_no into code, next_no;
  if code is null then
    raise exception 'Contest % was not found.', new.contest_slug;
  end if;
  new.participant_no := next_no;
  new.participant_code := 'RSTC-' || public.format_two(code) || '-' || public.format_two(next_no);
  return new;
end;
$$;

drop trigger if exists entries_assign_participant_code on public.entries;
create trigger entries_assign_participant_code
  before insert on public.entries
  for each row
  execute function public.assign_participant_code();

-- Codes and numbers never change after they are given.
create or replace function public.keep_participant_code()
returns trigger
language plpgsql
as $$
begin
  new.participant_code := old.participant_code;
  new.participant_no := old.participant_no;
  return new;
end;
$$;

create trigger entries_keep_participant_code
  before update of participant_code, participant_no on public.entries
  for each row
  execute function public.keep_participant_code();

create unique index if not exists entries_contest_participant_no_uidx
  on public.entries (contest_slug, participant_no)
  where participant_no is not null;

-- The old RS00001 numbering is no longer used.
drop sequence if exists public.participant_code_seq;
drop function if exists public.format_participant_code(bigint);
