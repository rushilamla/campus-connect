-- Run on a disposable local database after migrations. All fixtures roll back.
begin;
create function pg_temp.require(ok boolean,label text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Failed: %',label; end if; end $$;
create function pg_temp.denied(statement text) returns void language plpgsql as $$
begin
  begin execute statement;
  exception when insufficient_privilege or raise_exception or unique_violation or check_violation then return;
  end;
  raise exception 'Expected denial: %', statement;
end $$;
insert into public.email_rules values ('%@s.test.invalid','student'),('%@f.test.invalid','staff');
select pg_temp.denied($test$insert into auth.users(id,email) values('00000000-0000-4000-8000-000000000006','outsider@other.invalid')$test$);

insert into public.email_rules values ('overlap%@s.test.invalid','staff');
select pg_temp.denied($test$insert into auth.users(id,email) values('00000000-0000-4000-8000-000000000006','overlap@s.test.invalid')$test$);

insert into auth.users(id,email) values
('00000000-0000-4000-8000-000000000001','one@s.test.invalid'),('00000000-0000-4000-8000-000000000002','two@s.test.invalid'),('00000000-0000-4000-8000-000000000003','news@f.test.invalid'),('00000000-0000-4000-8000-000000000004','owner@f.test.invalid'),('00000000-0000-4000-8000-000000000005','faculty@f.test.invalid');
select pg_temp.require((select role='staff' from public.profiles where id='00000000-0000-4000-8000-000000000005'),'staff role from email');

update public.profiles set role='announcer',handle='news' where id='00000000-0000-4000-8000-000000000003';
update public.profiles set role='moderator',handle='owner' where id='00000000-0000-4000-8000-000000000004';
set local role anon;
select pg_temp.denied($test$select id from public.posts$test$);

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select public.claim_handle('Alice');
select pg_temp.denied($test$select public.claim_handle('Changed')$test$);
select pg_temp.denied($test$update public.profiles set role='announcer' where id='00000000-0000-4000-8000-000000000001'$test$);

select pg_temp.denied($test$insert into public.posts(kind,body) values('announcement','Notice')$test$);

-- Previously released fixtures. Member creation now goes through submission_gate.sql.
reset role;
insert into public.posts(kind,body,image_path) values('campus','Hello','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000010.png');
insert into storage.objects(bucket_id,name) values('post-images','00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000010.png');
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.denied($test$select public.claim_handle('aLiCe')$test$);
select public.claim_handle('Bob');
select pg_temp.require((select count(*)=1 from public.posts where body='Hello'),'peer post visible');

delete from public.posts where body='Hello';
select pg_temp.require((select count(*)=1 from public.posts where body='Hello'),'peer deletion denied');

insert into public.likes(post_id) select id from public.posts where body='Hello';
select pg_temp.denied($test$insert into public.likes(post_id) select id from public.posts where body='Hello'$test$);

-- A profile edit belongs to the signed-in member. Likes expose totals without exposing peers.
update public.profiles set display_name='Bob Example',bio='Campus member' where id=auth.uid();
update public.profiles set display_name='Unwanted edit' where handle='Alice';
select pg_temp.require((select display_name is null from public.profiles where handle='Alice'),'peer profile edit denied');
insert into storage.objects(bucket_id,name) values('profile-images',auth.uid()::text||'/00000000-0000-4000-8000-000000000011.png');
update public.profiles set avatar_path=auth.uid()::text||'/00000000-0000-4000-8000-000000000011.png' where id=auth.uid();
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select pg_temp.require((select count(*)=1 from storage.objects where bucket_id='profile-images'),'member sees saved avatar');
select pg_temp.require((select count(*)=0 from public.likes),'peer likes are private');
insert into public.likes(post_id) select id from public.posts where body='Hello';
select pg_temp.require((select like_count=2 from public.posts where body='Hello'),'aggregate includes both members');
select pg_temp.require((select count(*)=1 from public.likes),'only own like is readable');
delete from public.likes where user_id=auth.uid();
select pg_temp.require((select like_count=1 from public.posts where body='Hello'),'unlike updates total');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);

reset role;
insert into public.comments(post_id,body) select id,'reply' from public.posts where body='Hello';
set local role authenticated;
select pg_temp.require((select count(*)=1 from storage.objects where name='00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000010.png'),'visible image');

insert into public.reports(comment_id,reason) select id,'review reply' from public.comments where body='reply';
select pg_temp.require((select count(*)=0 from public.reports),'reports private');

select pg_temp.denied($test$select public.moderate_report('00000000-0000-4000-8000-000000000009','hide')$test$);

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
set local role authenticated;
reset role;
insert into public.posts(kind,body) values('announcement','Notice');
set local role authenticated;
insert into public.blocks(blocked_id) values('00000000-0000-4000-8000-000000000001');
select pg_temp.require((select count(*)=0 from public.posts where body='Hello'),'block filters post');

select pg_temp.require((select count(*)=0 from public.comments where body='reply'),'block filters child');

select pg_temp.require((select count(*)=0 from storage.objects where name='00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000010.png'),'block filters image');

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000005',true);
set local role authenticated;
select public.claim_handle('Faculty');
select pg_temp.denied($test$insert into public.posts(kind,body) values('announcement','Staff notice')$test$);

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
set local role authenticated;
select pg_temp.require((select count(*)=1 from public.report_queue() where comment_body='reply' and post_body='Hello'),'comment report context');

select public.moderate_report(id,'hide') from public.report_queue() where comment_body='reply';
select pg_temp.require((select count(*)=1 from public.audit_log where action='hide' and target_type='post'),'audited hide');

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
set local role authenticated;
select pg_temp.require((select count(*)=0 from public.posts where body='Hello'),'hidden post');

select pg_temp.require((select count(*)=0 from public.comments where body='reply'),'hidden thread');

select pg_temp.require((select count(*)=0 from public.likes),'hidden counts');

select pg_temp.require((select count(*)=0 from storage.objects where name='00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000010.png'),'hidden image');

insert into public.reports(post_id,reason) select id,'review notice' from public.posts where body='Notice';
reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
set local role authenticated;
select public.moderate_report(id,'suspend') from public.report_queue() where reason='review notice';
select pg_temp.require((select count(*)=1 from public.audit_log where action='suspend'),'audited suspension');

select pg_temp.denied($test$delete from public.audit_log$test$);

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
set local role authenticated;
select pg_temp.denied($test$insert into public.posts(kind,body) values('campus','No')$test$);

select pg_temp.denied($test$insert into public.likes(post_id) select id from public.posts where body='Notice'$test$);

select pg_temp.denied($test$insert into public.comments(post_id,body) select id,'No' from public.posts where body='Notice'$test$);

reset role;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
set local role authenticated;
select pg_temp.require((select count(*)=1 from public.posts where status='blocked' and body='Hello'),'author reads hidden post');

rollback;

