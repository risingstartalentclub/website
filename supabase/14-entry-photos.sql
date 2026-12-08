-- Stores each entry's framed photo so parents can download it again from the parent panel.
-- Files live at entry-photos/<user id>/<contest slug>/<participant id>.png.
-- The bucket is private: a parent can only read and write files in their own folder.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entry-photos', 'entry-photos', false, 10485760, array['image/png'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Parents read own entry photos" on storage.objects;
drop policy if exists "Parents upload own entry photos" on storage.objects;
drop policy if exists "Parents replace own entry photos" on storage.objects;

create policy "Parents read own entry photos"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'entry-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

create policy "Parents upload own entry photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'entry-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Parents replace own entry photos"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'entry-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'entry-photos' and (storage.foldername(name))[1] = auth.uid()::text);
