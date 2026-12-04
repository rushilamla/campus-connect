begin;
alter table public.profiles
  add column display_name text check (length(display_name) <= 50),
  add column bio text check (length(bio) <= 160),
  add column avatar_path text check (avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  add column cover_path text check (cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  add column profile_revision uuid not null default gen_random_uuid();
grant select(display_name,bio,avatar_path,cover_path,profile_revision) on public.profiles to authenticated;
grant update(display_name,bio,avatar_path,cover_path,profile_revision) on public.profiles to authenticated;
create policy edit_own_profile on public.profiles for update to authenticated
  using (id=auth.uid() and private.member_role() is not null)
  with check (id=auth.uid());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('profile-images','profile-images',false,2097152,array['image/jpeg','image/png','image/webp']);
create policy add_profile_image on storage.objects for insert to authenticated with check (
  bucket_id='profile-images' and (storage.foldername(name))[1]=auth.uid()::text and private.member_role() is not null
);
create policy read_profile_image on storage.objects for select to authenticated using (
  bucket_id='profile-images' and ((storage.foldername(name))[1]=auth.uid()::text or exists (
    select 1 from public.profiles p where name in (p.avatar_path,p.cover_path)
  ))
);
create policy delete_profile_image on storage.objects for delete to authenticated using (
  bucket_id='profile-images' and (storage.foldername(name))[1]=auth.uid()::text
);

-- Counts inherit post visibility. Individual reactions are readable only by their owner.
lock table public.likes in share row exclusive mode;
alter table public.posts add column like_count bigint not null default 0;
update public.posts p set like_count=t.total from (
  select post_id,count(*) as total from public.likes group by post_id
) t where p.id=t.post_id;
create function private.keep_like_count() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    update public.posts set like_count=like_count+1 where id=new.post_id;
  else
    update public.posts set like_count=like_count-1 where id=old.post_id;
  end if;
  return null;
end $$;
create trigger update_like_count after insert or delete on public.likes
for each row execute function private.keep_like_count();
drop policy visible_likes on public.likes;
create policy own_visible_likes on public.likes for select to authenticated using (
  user_id=auth.uid() and exists(select 1 from public.posts p where p.id=post_id)
);
create index profile_posts on public.posts(author_id,created_at desc,id desc);
create index profile_replies on public.comments(author_id,created_at desc,id desc);
create index profile_likes on public.likes(user_id,post_id);
commit;
