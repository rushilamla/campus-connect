-- Run after all migrations on an isolated database. Fixtures roll back.
begin;
create function pg_temp.ok(value boolean, description text) returns void language plpgsql as $$
begin if value is distinct from true then raise exception 'Failed: %',description; end if; end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$
begin
  begin execute statement;
  exception when insufficient_privilege or check_violation or raise_exception then return;
  end;
  raise exception 'Expected denial: %',statement;
end $$;
insert into public.email_rules values('%@gate.test.invalid','student');
insert into auth.users(id,email) values
 ('10000000-0000-0000-0000-000000000001','alice@gate.test.invalid'),
 ('10000000-0000-0000-0000-000000000002','bob@gate.test.invalid'),
 ('10000000-0000-0000-0000-000000000003','reviewer@gate.test.invalid');
update public.profiles set handle='gate'||right(id::text,3) where id::text like '10000000-%';
update public.profiles set role='moderator' where handle='gate003';
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select pg_temp.denied($q$insert into public.posts(kind,body) values('campus','closed')$q$);
select pg_temp.denied($q$insert into public.comments(post_id,body) values(gen_random_uuid(),'closed')$q$);
select pg_temp.denied($q$select public.claim_submission()$q$);
select pg_temp.denied($q$select public.queue_submission(gen_random_uuid(),'announcement','Order',null,null)$q$);
insert into storage.objects(bucket_id,name) values('post-images',auth.uid()||'/q-20000000-0000-0000-0000-000000000001.png');
select public.queue_submission('20000000-0000-0000-0000-000000000001','campus','Is college closed tomorrow?',null,auth.uid()||'/q-20000000-0000-0000-0000-000000000001.png');
select public.queue_submission(id,kind,body,parent_id,media) from public.submissions;
select pg_temp.ok((select count(*)=1 from public.submissions),'retry creates one submission');
-- Exercise member RLS in a Storage API transaction on the rollback-only fixture.
set local storage.allow_delete_query = 'true';
delete from storage.objects where bucket_id='post-images' and name=auth.uid()||'/q-20000000-0000-0000-0000-000000000001.png';
select pg_temp.ok((select count(*)=1 from storage.objects where bucket_id='post-images'),'submitted bytes immutable');
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select pg_temp.ok((select count(*)=0 from public.submissions),'peer cannot read pending submission');
select pg_temp.ok((select count(*)=0 from public.posts),'unreleased post absent');
select pg_temp.ok((select count(*)=0 from storage.objects where bucket_id='post-images'),'unreleased media private');
select pg_temp.denied($q$select public.queue_submission(gen_random_uuid(),'reply','Hello','20000000-0000-0000-0000-000000000001',null)$q$);
reset role;
select public.scan_submission(id,lease,'published','Question','{}',true) from public.claim_submission();
select pg_temp.ok((select state='review' from public.submissions),'pilot holds proposed release');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000003',true);
select pg_temp.ok((select count(*)=1 from storage.objects where bucket_id='post-images'),'reviewer sees attachment');
select pg_temp.denied($q$select public.review_submission(id,'published','Reviewed',revision,false) from public.submissions$q$);
select public.review_submission(id,'published','Ordinary question',revision,true) from public.submissions;
select pg_temp.denied($q$select public.review_submission(id,'published','Duplicate',revision,true) from public.submissions$q$);
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000002',true);
select pg_temp.ok((select count(*)=1 from public.posts),'one approved post visible');
select pg_temp.ok((select count(*)=1 from storage.objects where bucket_id='post-images'),'approved media visible');
select public.queue_submission('20000000-0000-0000-0000-000000000002','reply','College closed tomorrow',
 '20000000-0000-0000-0000-000000000001',null);
reset role;
update public.moderation_settings set auto_release=true;
select public.scan_submission(id,lease,'rejected','Unofficial order','{}',false) from public.claim_submission();
set local role authenticated;
select public.manage_submission(id,'appeal','',revision) from public.submissions where kind='reply';
select public.manage_submission(id,'edit','Is the college closed?',revision) from public.submissions where kind='reply';
reset role;
update public.profiles set status='suspended' where handle='gate002';
select public.scan_submission(id,lease,'published','Ordinary question','{}',false) from public.claim_submission();
select pg_temp.ok((select state='rejected' from public.submissions where kind='reply'),'release rechecks suspension');
select pg_temp.ok((select count(*)=0 from public.comments),'no reply leaked');

-- Revision and lease both guard completion after the writer edits the queued content.
select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.queue_submission('20000000-0000-0000-0000-000000000003','campus','First draft',null,null);
reset role;
create temporary table old_job as select * from public.claim_submission();
set local role authenticated;
select public.manage_submission(id,'edit','Updated draft',revision) from public.submissions where body='First draft';
reset role;
select public.scan_submission(id,lease,'published','Stale analysis','{}',false) from old_job;
select pg_temp.ok((select state='checking' from public.submissions where body='Updated draft'),'stale worker ignored');
select public.scan_submission(id,lease,'review','Service unavailable','{"incomplete":"timeout"}',false) from public.claim_submission();
select pg_temp.ok(not exists(select 1 from public.posts where body like '%draft'),'incomplete scan stays private');

-- Expiring a rejected attachment and opening its appeal serialize on the submission row.
set local role authenticated;
insert into storage.objects(bucket_id,name) values('post-images',auth.uid()||'/q-20000000-0000-0000-0000-000000000004.png');
select public.queue_submission('20000000-0000-0000-0000-000000000004','campus','Circular',null,
  auth.uid()||'/q-20000000-0000-0000-0000-000000000004.png');
reset role;
select public.scan_submission(id,lease,'rejected','Unofficial order','{}',true) from public.claim_submission();
update public.submissions set changed_at=now()-interval '31 days' where body='Circular';
set local role authenticated;
select public.manage_submission(id,'appeal','',revision) from public.submissions where body='Circular';
reset role;
select pg_temp.ok(not exists(select 1 from public.expired_submission_media()),'appeal pauses deletion');
set local role authenticated;
select public.manage_submission(id,'withdraw','',revision) from public.submissions where body='Circular';
reset role;
update public.submissions set changed_at=now()-interval '31 days' where body='Circular';
select pg_temp.ok((select count(*)=1 from public.expired_submission_media()),'withdrawn media queued for deletion');

update public.profiles set role='announcer' where handle='gate001';
set local role authenticated;
select public.queue_submission('20000000-0000-0000-0000-000000000005','announcement','Official holiday order',null,null);
reset role;
select public.scan_submission(id,lease,'published','Authorized announcement','{}',false) from public.claim_submission();
select pg_temp.ok(exists(select 1 from public.posts where body='Official holiday order' and kind='announcement'),'announcer release');
-- A timed-out attempt can be revised. An old worker cannot publish the expired lease.
set local role authenticated;
select public.submit_post_check('20000000-0000-0000-0000-000000000006','campus','Unconfirmed news',null,null,null);
select pg_temp.denied($q$select public.claim_post_check(false)$q$);
select pg_temp.denied($q$select * from public.image_prechecks$q$);
reset role;
create temp table slow_check as select * from public.claim_post_check(false);
set local role authenticated;
select pg_temp.ok((select status='rejected' and feedback='retry' from public.post_check_status(
  '20000000-0000-0000-0000-000000000006',true)),'timeout retains private draft');
select public.submit_post_check(id,'campus','Where is the official notice?',null,null,revision)
 from public.submissions where body='Unconfirmed news';
reset role;
select public.scan_submission(id,lease,'published','Stale','{}',false) from slow_check;
select pg_temp.ok(not exists(select 1 from public.posts where body='Unconfirmed news'),'no late release');
select pg_temp.ok(not exists(select 1 from public.claim_post_check(true)),'image worker never claims text');
select public.scan_submission(id,lease,'published','Question','{}',false) from public.claim_post_check(false);
select pg_temp.ok(exists(select 1 from public.posts where body='Where is the official notice?'),'revised draft released');
select pg_temp.denied($q$update public.moderation_settings set video_enabled=true$q$);
rollback;
