begin;
revoke insert(kind,body,image_path) on public.posts from authenticated;
revoke insert(post_id,body) on public.comments from authenticated;
drop policy add_post on public.posts;
drop policy add_comment on public.comments;

create table public.moderation_settings (
  singleton boolean primary key default true check(singleton),
  auto_release boolean not null default false,
  video_enabled boolean not null default false
);
insert into public.moderation_settings default values;
create table public.submissions (
  id uuid primary key, author_id uuid not null references public.profiles on delete cascade,
  kind text not null check(kind in ('campus','announcement','reply')),
  parent_id uuid, body text not null check(length(trim(body)) between 1 and 500),
  media text unique, state text not null default 'checking'
    check(state in ('checking','review','published','rejected','withdrawn')),
  created_at timestamptz not null default now(), changed_at timestamptz not null default now(),
  reason text not null default '', evidence jsonb not null default '{}',
  scanned boolean not null default false, media_expired boolean not null default false,
  lease uuid, lease_until timestamptz, revision integer not null default 1,
  check((kind='reply')=(parent_id is not null)),
  check(kind<>'reply' or (media is null and length(body)<=300)),
  check(media is null or media ~ ('^'||author_id||'/q-'||id||'\.(jpg|png|webp|mp4)$'))
);
create index submissions_author on public.submissions(author_id,created_at desc);
create index submissions_queue on public.submissions(state,changed_at);
alter table public.submissions enable row level security;
alter table public.moderation_settings enable row level security;
revoke all on public.submissions,public.moderation_settings from public,anon,authenticated;
grant select on public.submissions,public.moderation_settings to authenticated;
create policy own_submissions on public.submissions for select to authenticated using (
  author_id=(select auth.uid()) or (select private.member_role())='moderator'
);
create policy read_settings on public.moderation_settings for select to authenticated using(true);

-- Older posts keep their original storage paths. All queued media uses reserved q- keys.
do $$
declare old_name name;
begin
  select conname into strict old_name from pg_constraint where conrelid='public.posts'::regclass
    and contype='c' and pg_get_constraintdef(oid) like '%image_path%';
  execute format('alter table public.posts drop constraint %I',old_name);
end $$;
alter table public.posts add constraint posts_image_path_check check (
  image_path ~ ('^'||author_id||'/(q-)?[0-9a-f-]{36}\.(jpg|png|webp|mp4)$')
);
update storage.buckets set file_size_limit=26214400,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','video/mp4'] where id='post-images';
drop policy add_image on storage.objects;
create policy add_submission_media on storage.objects for insert to authenticated with check(
  bucket_id='post-images' and name ~ ('^'||auth.uid()||'/q-[0-9a-f-]{36}\.(jpg|png|webp|mp4)$')
  and private.member_role() is not null and not exists(select 1 from public.submissions where media=name)
  and (name not like '%.mp4' or (select video_enabled from public.moderation_settings))
);
drop policy remove_image on storage.objects;
create policy remove_legacy_image on storage.objects for delete to authenticated using(
  bucket_id='post-images' and (storage.foldername(name))[1]=auth.uid()::text and name not like '%/q-%'
);
create policy review_media on storage.objects for select to authenticated using(
  bucket_id='post-images' and (select private.member_role())='moderator'
  and exists(select 1 from public.submissions where media=name and state in ('review','checking','rejected'))
);

create function public.queue_submission(item uuid, channel text, content text, parent uuid, attachment text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); existing public.submissions;
begin
  if private.member_role() is null or (channel='announcement' and private.member_role()<>'announcer')
  then raise exception 'Cannot submit here'; end if;
  if parent is not null and not exists(select 1 from public.posts p where p.id=parent and p.status='approved'
    and not exists(select 1 from public.blocks b where b.blocker_id=actor and b.blocked_id=p.author_id))
  then raise exception 'Post unavailable'; end if;
  if attachment is not null and (not exists(select 1 from storage.objects where bucket_id='post-images' and name=attachment
    and created_at > now()-interval '1 day')
    or (attachment like '%.mp4' and not (select video_enabled from public.moderation_settings)))
  then raise exception 'Attachment unavailable'; end if;
  insert into public.submissions(id,author_id,kind,body,parent_id,media)
    values(item,actor,channel,trim(content),parent,attachment) on conflict(id) do nothing;
  select * into strict existing from public.submissions where id=item;
  if (existing.author_id,existing.kind,existing.body,existing.parent_id,existing.media)
    is distinct from (actor,channel,trim(content),parent,attachment) then raise exception 'Submission changed'; end if;
end $$;

create function public.claim_submission() returns setof public.submissions
language sql security definer set search_path='' as $$
  update public.submissions set lease=gen_random_uuid(),lease_until=now()+interval '30 minutes'
  where id=(select id from public.submissions where state='checking' and (lease_until is null or lease_until<now())
    order by created_at for update skip locked limit 1) returning *
$$;

create function private.finish_submission(item uuid, outcome text, explanation text, facts jsonb,
  worker_lease uuid, valid_media boolean) returns void language plpgsql security definer set search_path='' as $$
declare s public.submissions; role_now text; next_state text:=outcome; actor uuid:=auth.uid();
begin
  select * into strict s from public.submissions where id=item for update;
  if worker_lease is not null then
    if s.state<>'checking' or s.lease is distinct from worker_lease then return; end if;
    if outcome in ('published','rejected') and not (select auto_release from public.moderation_settings) then
      next_state:='review'; explanation:='Pilot review. '||explanation;
    end if;
  elsif private.member_role() is distinct from 'moderator' or s.state<>'review' then
    raise exception 'Review unavailable';
  end if;
  if next_state not in ('published','rejected','review') or length(trim(explanation)) not between 1 and 1000
    then raise exception 'Invalid decision'; end if;
  if next_state='published' then
    select role into role_now from public.profiles where id=s.author_id and status='active' and handle is not null for share;
    if role_now is null or (s.kind='announcement' and role_now<>'announcer') then
      next_state:='rejected'; explanation:='Account no longer eligible to publish here.';
    elsif s.media is not null and not valid_media then raise exception 'Attachment validation required';
    elsif s.kind='reply' then
      perform 1 from public.posts p where p.id=s.parent_id and p.status='approved' and not exists
        (select 1 from public.blocks b where b.blocker_id=s.author_id and b.blocked_id=p.author_id) for share;
      if found then insert into public.comments(id,post_id,author_id,body) values(s.id,s.parent_id,s.author_id,s.body);
      else next_state:='rejected'; explanation:='Parent post unavailable.'; end if;
    else
      insert into public.posts(id,author_id,kind,body,image_path) values(s.id,s.author_id,s.kind,s.body,s.media);
    end if;
  end if;
  update public.submissions set state=next_state,reason=explanation,evidence=facts,scanned=valid_media,
    lease=null,lease_until=null,changed_at=now(),revision=revision+1 where id=item;
  insert into public.audit_log(actor_id,action,target_type,target_id,details) values
    (coalesce(actor,'00000000-0000-0000-0000-000000000000'::uuid),next_state,'submission',item,
    jsonb_build_object('policy','campus-v1','revision',s.revision,'reason',explanation,'evidence',facts,'proposed',outcome));
end $$;
create function public.scan_submission(item uuid, token uuid, outcome text, explanation text, facts jsonb, valid_media boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if token is null then raise exception 'Missing lease'; end if;
  perform private.finish_submission(item,outcome,explanation,facts,token,valid_media);
end $$;
create function public.review_submission(item uuid, outcome text, explanation text, expected_revision int, ordinary boolean)
returns void language plpgsql security definer set search_path='' as $$
declare s public.submissions;
begin
  if private.member_role() is distinct from 'moderator' then raise exception 'Moderator required'; end if;
  select * into strict s from public.submissions where id=item for update;
  if s.revision<>expected_revision or (outcome='published' and s.kind<>'announcement' and ordinary is not true)
    then raise exception 'Confirm revision and ordinary discussion'; end if;
  perform private.finish_submission(item,outcome,explanation,s.evidence,null,s.scanned);
end $$;

create function public.manage_submission(item uuid, operation text, content text, expected_revision int)
returns void language plpgsql security definer set search_path='' as $$
declare s public.submissions; next_state text;
begin
  select * into strict s from public.submissions where id=item and author_id=auth.uid() for update;
  if s.revision<>expected_revision or s.state in ('published','withdrawn') then raise exception 'Submission changed'; end if;
  if operation='withdraw' then next_state:='withdrawn';
  elsif operation='appeal' and s.state='rejected' and not s.media_expired then next_state:='review';
  elsif operation='edit' and private.member_role() is not null and not s.media_expired then next_state:='checking';
  else raise exception 'Action unavailable'; end if;
  insert into public.audit_log(actor_id,action,target_type,target_id,details) values(auth.uid(),operation,'submission',item,
    jsonb_build_object('revision',s.revision,'policy','campus-v1','previous_state',s.state));
  update public.submissions set state=next_state,revision=revision+1,changed_at=now(),lease=null,lease_until=null,
    body=case when operation='edit' then trim(content) else body end,
    reason=case when operation='appeal' then 'Author requested review. '||s.reason else '' end,
    evidence=case when operation='edit' then '{}'::jsonb else evidence end,
    scanned=case when operation='edit' then false else scanned end where id=item;
end $$;

revoke all on function private.finish_submission(uuid,text,text,jsonb,uuid,boolean) from public,anon,authenticated;
revoke all on function public.scan_submission(uuid,uuid,text,text,jsonb,boolean), public.claim_submission() from public,anon,authenticated;
grant execute on function public.scan_submission(uuid,uuid,text,text,jsonb,boolean),public.claim_submission() to service_role;
revoke all on function public.queue_submission(uuid,text,text,uuid,text),public.review_submission(uuid,text,text,int,boolean),
  public.manage_submission(uuid,text,text,int) from public,anon;
grant execute on function public.queue_submission(uuid,text,text,uuid,text),public.review_submission(uuid,text,text,int,boolean),
  public.manage_submission(uuid,text,text,int) to authenticated;
grant select,update on public.submissions to service_role;

-- Mark expiration under the same row lock used for appeals, before calling the Storage API.
create table private.media_cleanup(path text primary key);
create function public.expired_submission_media() returns table(path text)
language plpgsql security definer set search_path='' as $$
begin
  with expired as (
    update public.submissions s set media_expired=true
    where s.media is not null and not s.media_expired and (
      (s.state in ('withdrawn','rejected') and s.changed_at < now()-interval '30 days')
      or (s.state='published' and not exists(select 1 from public.posts p where p.id=s.id))
    ) returning s.media
  ) insert into private.media_cleanup select media from expired on conflict do nothing;
  insert into private.media_cleanup select o.name from storage.objects o where o.bucket_id='post-images'
    and o.name like '%/q-%' and o.created_at < now()-interval '2 days'
    and not exists(select 1 from public.submissions s where s.media=o.name) on conflict do nothing;
  return query select m.path from private.media_cleanup m order by m.path limit 100;
end $$;
create function public.finish_media_cleanup(object_path text) returns void
language sql security definer set search_path='' as $$
  delete from private.media_cleanup where path=object_path
$$;
revoke all on function public.expired_submission_media(), public.finish_media_cleanup(text) from public,anon,authenticated;
grant execute on function public.expired_submission_media(), public.finish_media_cleanup(text) to service_role;
commit;
