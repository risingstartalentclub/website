-- Rising Star Talent Club
-- Run this once in the Supabase SQL editor after supabase/9-payments-and-city.sql.
-- The server saves payments and paid entries with the service role key.
-- Some projects do not grant new tables to service_role automatically, which
-- shows as "permission denied for table payments". Re-running this file is safe.

grant usage on schema public to service_role;
grant select, insert, update on public.payments to service_role;
grant select, insert on public.entries to service_role;
grant select, update on public.participants to service_role;
grant select on public.contests to service_role;
