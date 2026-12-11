-- Makes the child's Instagram profile link optional.
-- An empty link is stored as null; a given link must still be 12-300 characters.

alter table public.participants alter column instagram_url drop not null;

alter table public.participants drop constraint if exists participants_instagram_length;
alter table public.participants
  add constraint participants_instagram_length
  check (instagram_url is null or char_length(instagram_url) between 12 and 300);

drop policy if exists "Parents add own children" on public.participants;
create policy "Parents add own children"
  on public.participants for insert
  to authenticated
  with check (
    parent_id = auth.uid()
    and gender in ('boy', 'girl')
    and age between 0 and 21
    and char_length(btrim(full_name)) between 2 and 120
    and (instagram_url is null or char_length(instagram_url) between 12 and 300)
    and (city is null or char_length(btrim(city)) between 2 and 60)
  );
