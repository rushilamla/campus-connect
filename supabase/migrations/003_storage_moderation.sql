insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('post-images','post-images',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy add_image on storage.objects for insert to authenticated with check(
  bucket_id='post-images' and (storage.foldername(name))[1]=auth.uid()::text and private.member_role() is not null
);
create policy read_image on storage.objects for select to authenticated using(
  bucket_id='post-images' and ((storage.foldername(name))[1]=auth.uid()::text
    or exists(select 1 from public.posts p where p.image_path=name))
);
create policy remove_image on storage.objects for delete to authenticated using(
  bucket_id='post-images' and (storage.foldername(name))[1]=auth.uid()::text
);

create function public.report_queue() returns table (
  id uuid,reason text,created_at timestamptz,post_id uuid,post_body text,
  comment_body text,reported_handle text
) language sql stable security definer set search_path='' as $$
  select r.id,r.reason,r.created_at,p.id,p.body,c.body,a.handle
  from public.reports r left join public.comments c on c.id=r.comment_id
  join public.posts p on p.id=coalesce(r.post_id,c.post_id)
  join public.profiles a on a.id=coalesce(c.author_id,p.author_id)
  where private.member_role()='moderator' and r.status='open'
  order by r.created_at,r.id
$$;
create function public.moderate_report(report uuid, decision text) returns void
language plpgsql security definer set search_path='' as $$
declare item public.reports; parent uuid; author uuid; target uuid; category text;
begin
  if private.member_role() is distinct from 'moderator' then raise exception 'Moderator required'; end if;
  select * into strict item from public.reports where id=report and status='open' for update;
  if item.comment_id is not null then
    select post_id,author_id into strict parent,author from public.comments where id=item.comment_id;
  else
    select id,author_id into strict parent,author from public.posts where id=item.post_id;
  end if;
  case decision
    when 'hide' then
      update public.posts set status='blocked' where id=parent;
      target:=parent; category:='post';
    when 'suspend' then
      update public.profiles set status='suspended' where id=author;
      target:=author; category:='profile';
    when 'resolve' then target:=report; category:='report';
    else raise exception 'Unknown decision';
  end case;
  update public.reports set status='resolved' where id=report;
  insert into public.audit_log(actor_id,action,target_type,target_id,details)
    values(auth.uid(),decision,category,target,jsonb_build_object('report_id',report,'parent_post',parent,'comment_id',item.comment_id));
end $$;
revoke all on function public.report_queue(),public.moderate_report(uuid,text) from public,anon,authenticated;
grant execute on function public.report_queue(),public.moderate_report(uuid,text) to authenticated;

