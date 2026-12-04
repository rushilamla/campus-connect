-- Run after 005 on a test database with a privileged setup connection.
-- Everything is rolled back. Each application operation runs as authenticated.
begin;
insert into public.email_rules(pattern,role) values ('%@dm-fixture.invalid','student');
insert into auth.users(id,email) select ('d0000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
 'member'||i||'@dm-fixture.invalid' from generate_series(1,18)i;
update public.profiles set handle='dm_'||right(id::text,2),role=case when right(id::text,2)='04' then 'moderator' else 'student' end
 where id::text like 'd0000000-0000-4000-8000-%';

create function pg_temp.person(i integer) returns uuid language sql immutable as $$
 select ('d0000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.login(i integer) returns text language sql as $$
 select set_config('request.jwt.claim.sub',pg_temp.person(i)::text,true)
$$;
create function pg_temp.expect_denied(cmd text) returns void language plpgsql as $$
begin
  begin execute cmd;
  exception when insufficient_privilege or raise_exception or no_data_found then return;
  end;
  raise exception 'Unexpected permission: %',cmd;
end $$;
set local role authenticated;
do $$
declare a uuid:=pg_temp.person(1); b uuid:=pg_temp.person(2); c uuid:=pg_temp.person(3);
 t uuid; pending uuid; n uuid:=gen_random_uuid(); s bigint; r uuid; i integer;
begin
 perform pg_temp.login(1);
 assert (public.dm_preferences()->>'mode')='open';
 t:=public.dm_send(b,n,'Hello');
 assert public.dm_send(b,n,'Hello')=t;
 assert (select count(*) from public.dm_history(t))=1;
 select seq into s from public.dm_history(t);
 perform pg_temp.login(3);
 assert not exists(select from public.dm_history(t));
 assert not exists(select from public.dm_inbox(only_chat=>t));
 assert not exists(select from public.dm_updates where member in(a,b));
 perform pg_temp.expect_denied(format('select public.dm_control(%L,%L)',t,'stop'));
 perform pg_temp.expect_denied(format('select public.dm_report(%s,%L)',s,'test'));
 perform pg_temp.expect_denied('select * from private.dm_messages');
 perform pg_temp.login(2);
 assert (public.dm_counts()->>'unread')::int=1;
 perform public.dm_preferences('requests',false);
 perform public.dm_control(t,'read',s);
 assert (public.dm_counts()->>'unread')::int=0;
 perform pg_temp.login(1);
 assert (select seen_seq is null from public.dm_inbox(only_chat=>t));
 perform public.dm_send(b,gen_random_uuid(),'Existing chat still works');
 perform pg_temp.login(2);
 perform public.dm_preferences('requests',true);
 perform public.dm_control(t,'read',(select max(seq) from public.dm_history(t)));
 perform public.dm_report(s,'Please review');
 perform public.dm_control(t,'stop');
 perform pg_temp.login(1);
 assert (select seen_seq>s from public.dm_inbox(only_chat=>t));
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',b,'stopped'));
 perform public.dm_control(t,'stop');
 perform pg_temp.login(2);
 perform public.dm_control(t,'resume');
 assert not (select can_send from public.dm_inbox(only_chat=>t));
 perform pg_temp.login(1); perform public.dm_control(t,'resume');
 assert (select can_send from public.dm_inbox(only_chat=>t));
 perform pg_temp.login(3);
 pending:=public.dm_send(b,gen_random_uuid(),'Intro only');
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',b,'second intro'));
 perform pg_temp.expect_denied(format('select public.dm_control(%L,%L)',pending,'accept'));
 perform pg_temp.login(2);
 assert (public.dm_counts()->>'requests')::int=1;
 assert (select count(*) from public.dm_inbox('requests'))=1;
 perform public.dm_control(pending,'read',(select max(seq) from public.dm_history(pending)));
 perform public.dm_control(pending,'decline');
 perform pg_temp.login(3);
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',b,'new introduction'));
 perform pg_temp.login(2);
 perform public.dm_control(pending,'reopen');
 perform public.dm_preferences('closed',true);
 perform pg_temp.login(5);
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',b,'closed'));
 perform pg_temp.login(2);
 insert into public.blocks(blocked_id) values(a);
 perform pg_temp.login(1);
 assert not exists(select from public.dm_find('dm_02'));
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',b,'blocked'));
 perform pg_temp.login(2);
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',a,'blocked'));
 assert not exists(select from public.dm_report_queue());
 perform pg_temp.login(4);
 assert not exists(select from public.dm_history(t));
 select id into strict r from public.dm_report_queue() where body='Hello';
 perform public.dm_moderate(r,'suspend');
 assert not exists(select from public.dm_report_queue() where id=r);
 assert exists(select from public.audit_log where target_id=r and action='suspend');
 perform pg_temp.login(1);
 assert exists(select from public.dm_history(t));
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',c,'suspended'));
 perform pg_temp.login(6);
 for i in 7..16 loop perform public.dm_send(pg_temp.person(i),gen_random_uuid(),'first');end loop;
 perform pg_temp.expect_denied(format('select public.dm_send(%L,gen_random_uuid(),%L)',pg_temp.person(17),'eleventh'));
 perform public.dm_send(pg_temp.person(7),gen_random_uuid(),'follow up');
end $$;
reset role;
set local role anon;
select pg_temp.expect_denied('select public.dm_counts()');
rollback;
