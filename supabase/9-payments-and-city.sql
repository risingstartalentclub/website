-- Rising Star Talent Club
-- Run this once in the Supabase SQL editor after supabase/8-participation-message.sql.
-- Adds the child's city, a Razorpay payments table, and blocks unpaid entries
-- into paid contests. Re-running this file is safe.

-- 1. Child city (used on the My Culture, My Pride photo frame).
alter table public.participants add column if not exists city text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'participants_city_length') then
    alter table public.participants
      add constraint participants_city_length
      check (city is null or char_length(btrim(city)) between 2 and 60);
  end if;
end $$;

drop policy if exists "Parents add own children" on public.participants;
create policy "Parents add own children"
  on public.participants for insert
  to authenticated
  with check (
    parent_id = auth.uid()
    and gender in ('boy', 'girl')
    and age between 0 and 21
    and char_length(btrim(full_name)) between 2 and 120
    and char_length(instagram_url) between 12 and 300
    and (city is null or char_length(btrim(city)) between 2 and 60)
  );

-- 2. Razorpay payments. Only the server (service role key) writes here.
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id text not null unique,
  payment_id text unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  contest_slug text not null,
  amount_paise integer not null,
  currency text not null default 'INR',
  status text not null default 'created',
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint payments_status_check check (status in ('created', 'paid')),
  constraint payments_amount_check check (amount_paise >= 100),
  constraint payments_slug_length check (char_length(contest_slug) between 2 and 80)
);

create index if not exists payments_user_contest_idx
  on public.payments (user_id, contest_slug, status);

alter table public.payments enable row level security;

drop policy if exists "Parents read own payments" on public.payments;
create policy "Parents read own payments"
  on public.payments for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Admins read payments" on public.payments;
create policy "Admins read payments"
  on public.payments for select
  to authenticated
  using (public.is_admin());

revoke all on public.payments from anon;
revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;

-- 3. Each paid entry uses exactly one payment.
alter table public.entries add column if not exists payment_id uuid references public.payments (id) on delete restrict;
create unique index if not exists entries_payment_id_uidx
  on public.entries (payment_id)
  where payment_id is not null;

-- 4. Parents may insert entries themselves only for free contests.
--    Entries for paid contests are written by the server after the
--    Razorpay signature is verified.
drop policy if exists "Parents enter their child" on public.entries;
create policy "Parents enter their child"
  on public.entries for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and participant_id is not null
    and payment_id is null
    and exists (
      select 1 from public.participants
      where id = participant_id and parent_id = auth.uid()
    )
    and char_length(participant_name) between 2 and 120
    and char_length(contest_slug) between 2 and 80
    and char_length(contest_title) between 2 and 200
    and char_length(email) between 5 and 160
    and email like '%_@_%._%'
    and email !~ '[[:space:]]'
    and is_winner = false
    and prize_address is null
    and prize_city is null
    and prize_pincode is null
    and prize_state is null
    and exists (
      select 1
      from public.contests
      where contests.slug = contest_slug
        and contests.registration_status = 'open'
        and contests.name = contest_title
        and contests.entry_fee = 0
    )
  );

-- 5. Contests can use the photo-frame page (/my-culture-my-pride) instead of
--    the entry form. Admins turn this on with "Photo frame entry".
alter table public.contests add column if not exists photo_frame boolean not null default false;

-- Turn it on for the existing "My Culture, My Pride" contest.
update public.contests set photo_frame = true where name = 'My Culture, My Pride';
