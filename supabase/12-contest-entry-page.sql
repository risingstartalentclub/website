-- Rising Star Talent Club
-- Run this once in the Supabase SQL editor after supabase/11-participant-code.sql.
-- Each contest can have its own entry page. entry_page holds the page link,
-- e.g. /my-culture-my-pride. Empty means the standard entry form.
-- One page belongs to one contest. Re-running this file is safe.

alter table public.contests add column if not exists entry_page text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'contests_entry_page_format') then
    alter table public.contests
      add constraint contests_entry_page_format
      check (entry_page is null or entry_page ~ '^/[a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*)*$');
  end if;
end $$;

create unique index if not exists contests_entry_page_uidx
  on public.contests (entry_page)
  where entry_page is not null;

-- The My Culture, My Pride contest uses its own page.
update public.contests
  set entry_page = '/my-culture-my-pride'
  where name = 'My Culture, My Pride'
    and entry_page is null
    and not exists (select 1 from public.contests where entry_page = '/my-culture-my-pride');

-- The old "Photo frame entry" switch is replaced by entry_page.
alter table public.contests drop column if exists photo_frame;
