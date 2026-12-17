-- Admin "Open account": records every time an admin opens a parent's account from
-- Admin > Parent List. Only the server (service role) writes here; admins can read it.
-- It adds one table and two read grants. No existing data is changed.

create table if not exists public.admin_impersonation_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null,
  admin_email text,
  parent_id uuid not null,
  parent_email text,
  created_at timestamptz not null default now()
);

alter table public.admin_impersonation_log enable row level security;

drop policy if exists "Admins read impersonation log" on public.admin_impersonation_log;
create policy "Admins read impersonation log"
  on public.admin_impersonation_log for select
  to authenticated
  using (public.is_admin());

revoke all on public.admin_impersonation_log from anon, authenticated;
grant select on public.admin_impersonation_log to authenticated;
grant select, insert on public.admin_impersonation_log to service_role;

-- The server checks that the account being opened is a parent and not an admin.
grant select on public.parents, public.admins to service_role;
