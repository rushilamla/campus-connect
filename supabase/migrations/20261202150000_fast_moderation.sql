begin;
update public.moderation_settings set video_enabled=false;
alter table public.moderation_settings add check (not video_enabled);
alter table public.submissions add column submitted_at timestamptz not null default now();
update storage.buckets set file_size_limit=5242880,allowed_mime_types=array['image/jpeg','image/png','image/webp']
where id='post-images';

-- An immutable object version owns its OCR/vision observations. No client can write scan results.
create table public.image_prechecks (
  object_id uuid primary key references storage.objects(id) on delete cascade,
  path text not null unique, created_at timestamptz not null default now(),
  lease_until timestamptz, token uuid, observations jsonb, policy text
);
alter table public.image_prechecks enable row level security;
revoke all on public.image_prechecks from public,anon,authenticated;
grant select,update on public.image_prechecks to service_role;
create index image_prechecks_waiting on public.image_prechecks(created_at) where observations is null;
create function private.prepare_post_image() returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.image_prechecks(object_id,path) values(new.id,new.name);
  perform pg_notify('campus_image','');
  return new;
end $$;
create trigger prepare_post_image after insert on storage.objects for each row
when (new.bucket_id='post-images' and new.name ~ '/q-[0-9a-f-]{36}\.(png|jpg|webp)$')
execute function private.prepare_post_image();
create function private.wake_post_checker() returns trigger language plpgsql set search_path='' as $$
begin
  new.submitted_at:=clock_timestamp();
  perform pg_notify(case when new.media is null then 'campus_text' else 'campus_image' end,'');
  return new;
end $$;
create trigger wake_post_checker before insert or update of revision on public.submissions
for each row when (new.state='checking') execute function private.wake_post_checker();

create function public.claim_post_check(images boolean) returns setof public.submissions
language sql security definer set search_path='' as $$
  update public.submissions set lease=gen_random_uuid(),lease_until=now()+interval '90 seconds'
  where id=(select id from public.submissions where state='checking' and (media is not null)=images
    and (lease_until is null or lease_until<now()) order by created_at for update skip locked limit 1) returning *
$$;
create function public.claim_image_precheck() returns setof public.image_prechecks
language sql security definer set search_path='' as $$
  update public.image_prechecks set token=gen_random_uuid(),lease_until=now()+interval '90 seconds'
  where object_id=(select object_id from public.image_prechecks where observations is null
    and created_at>now()-interval '1 day' and (lease_until is null or lease_until<now())
    order by created_at for update skip locked limit 1) returning *
$$;
revoke all on function public.claim_post_check(boolean), public.claim_image_precheck() from public,anon,authenticated;
grant execute on function public.claim_post_check(boolean),public.claim_image_precheck() to service_role;

-- The pilot switch can hold an otherwise publishable post. A failed or declined check
-- always goes directly back to its author, including during a pilot.
create or replace function public.scan_submission(item uuid, token uuid, outcome text, explanation text,
  facts jsonb, valid_media boolean) returns void language plpgsql security definer set search_path='' as $$
declare s public.submissions;
begin
  if token is null then raise exception 'Missing lease'; end if;
  if outcome='rejected' and facts ? 'feedback' then
    update public.submissions set state='rejected', reason=left(explanation,1000), evidence=facts,
      scanned=valid_media, lease=null,lease_until=null,revision=revision+1,changed_at=clock_timestamp()
      where id=item and state='checking' and lease=token returning * into s;
    if found then
      insert into public.audit_log(actor_id,action,target_type,target_id,details) values
        ('00000000-0000-0000-0000-000000000000','rejected','submission',item,
        jsonb_build_object('revision',s.revision,'reason',s.reason,'policy','campus-v2','evidence',facts));
    end if;
  else
    perform private.finish_submission(item,outcome,explanation,facts,token,valid_media);
  end if;
end $$;

-- Finish an unanswered attempt atomically. If the worker won the race, return its decision.
create function public.post_check_status(item uuid, stop_check boolean default false)
returns table(status text, explanation text, version int, feedback text)
language plpgsql security definer set search_path='' as $$
declare s public.submissions;
begin
  select * into strict s from public.submissions where id=item and author_id=auth.uid() for update;
  if stop_check and s.state='checking' then
    update public.submissions set state='rejected',reason='Checking took too long. Please retry.',
      evidence='{"feedback":"retry"}',lease=null,lease_until=null,revision=revision+1,changed_at=now()
      where id=item returning * into s;
  end if;
  return query select s.state,s.reason,s.revision,s.evidence->>'feedback';
end $$;
revoke all on function public.post_check_status(uuid,boolean) from public,anon;
grant execute on function public.post_check_status(uuid,boolean) to authenticated;

create function public.submit_post_check(item uuid, channel text, content text, parent uuid,
  attachment text, previous_version int) returns void language plpgsql security definer set search_path='' as $$
declare s public.submissions;
begin
  select * into s from public.submissions where id=item and author_id=auth.uid() for update;
  if found and s.state='rejected' and s.revision=previous_version
    and (s.kind,s.parent_id,s.media) is not distinct from (channel,parent,attachment) then
    perform public.manage_submission(item,'edit',content,previous_version);
  else
    perform public.queue_submission(item,channel,content,parent,attachment);
  end if;
end $$;
revoke all on function public.submit_post_check(uuid,text,text,uuid,text,int) from public,anon;
grant execute on function public.submit_post_check(uuid,text,text,uuid,text,int) to authenticated;
commit;
