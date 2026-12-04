alter table public.profiles
  add column location text check (length(location) <= 80),
  add column website text check (length(website) <= 2048 and website ~* '^https?://[^[:space:]/]+'),
  add column pinned_post_id uuid references public.posts(id) on delete set null;

grant select(created_at,location,website,pinned_post_id), update(location,website,pinned_post_id)
  on public.profiles to authenticated;

create function private.check_profile_pin() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.pinned_post_id is not null and not exists (
    select 1 from public.posts where id=new.pinned_post_id and author_id=new.id and status='approved'
  ) then raise exception 'Choose a published post from your profile'; end if;
  return new;
end $$;

create trigger validate_profile_pin before insert or update of pinned_post_id on public.profiles
for each row execute function private.check_profile_pin();
