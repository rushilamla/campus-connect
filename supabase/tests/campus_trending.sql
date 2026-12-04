-- Disposable database only. The fixed transaction clock makes boundaries exact.
begin;
insert into public.email_rules(pattern,role) values ('%@trend.invalid','student');
insert into auth.users(id,email)
select ('eeeeeeee-0000-4000-8000-00000000000'||i)::uuid, i||'@trend.invalid'
from generate_series(1,4) i;
update public.profiles set handle='trend_'||right(id::text,1) where id::text like 'eeeeeeee-%';
insert into public.posts(id,author_id,kind,body,created_at,status)
select ('aaaaaaaa-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,
       ('eeeeeeee-0000-4000-8000-00000000000'||author)::uuid,
       kind, body, now()-age, state
from (values
 (1,1,'campus','#Robotics robotics and 2026 @secret https://example.com/secret a@secret.test',interval '3 hours','approved'),
 (2,2,'campus','parking',interval '24 hours','approved'),
 (3,1,'campus','parking',interval '20 hours','approved'),
 (4,2,'campus','archived',interval '25 hours','approved'),
 (5,3,'campus','robotics',interval '0 hours','approved'),
 (6,1,'announcement','robotics',interval '0 hours','approved'),
 (7,1,'campus','robotics',interval '0 hours','held'),
 (8,1,'campus','robotics',interval '24 hours 1 second','approved')
) v(i,author,kind,body,age,state);
insert into public.comments(post_id,author_id,body,created_at,status)
select ('aaaaaaaa-0000-4000-8000-'||lpad(parent::text,12,'0'))::uuid,
       ('eeeeeeee-0000-4000-8000-00000000000'||author)::uuid,
       body,now()-age,state
from (values (4,2,'#ROBOTICS',interval '2 hours','approved'),
             (4,2,'robotics again',interval '1 hour','approved'),
             (4,3,'robotics',interval '0 hours','approved'),
             (4,1,'robotics',interval '0 hours','blocked'),
             (5,2,'robotics',interval '0 hours','approved'),
             (6,2,'robotics',interval '0 hours','approved'),
             (7,2,'robotics',interval '0 hours','approved')) v(parent,author,body,age,state);
insert into public.blocks values ('eeeeeeee-0000-4000-8000-000000000001','eeeeeeee-0000-4000-8000-000000000003');
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-0000-4000-8000-000000000001',true);
do $$
declare ranked text[]; matches integer;
begin
  select array_agg(keyword order by ordinality) into ranked from public.campus_trends() with ordinality;
  if ranked is distinct from array['robotics','parking'] then raise exception 'Unexpected ranking %',ranked; end if;
  if not exists(select from public.campus_trends() where keyword='robotics' and post_count=1 and reply_count=2)
    then raise exception 'Wrong approved contribution counts'; end if;
  select count(*) into matches from public.campus_trend_threads('robotics');
  if matches <> 2 or (select reply_preview from public.campus_trend_threads('robotics') limit 1)
    is distinct from 'robotics again' then raise exception 'Wrong thread grouping or preview'; end if;
  if (select count(*) from public.campus_trend_threads('robotics',now()-interval '1 hour',
      'aaaaaaaa-0000-4000-8000-000000000004')) <> 1 then raise exception 'Wrong cursor'; end if;
  if exists(select from private.trend_keywords('AND 2026 @secret https://example.com/secret a@secret.test'))
    then raise exception 'Noise entered keywords'; end if;
end $$;
-- Identical timestamps break ties by keyword. A third author on a quiet
-- topic ties a two-author topic with only one recent author at three points.
reset role;
delete from public.comments where post_id::text like 'aaaaaaaa-%';
delete from public.posts where id::text like 'aaaaaaaa-%';
delete from public.blocks where blocker_id='eeeeeeee-0000-4000-8000-000000000001';
insert into public.posts(author_id,kind,body,created_at)
select ('eeeeeeee-0000-4000-8000-00000000000'||author)::uuid,'campus',body,now()-age
from (values
  (1,'alpha beta',interval '3 hours'),
  (2,'alpha beta',interval '3 hours'),
  (1,'quiet',interval '4 hours'), (2,'quiet',interval '4 hours'), (3,'quiet',interval '4 hours'),
  (1,'mixed',interval '1 hour'), (1,'mixed',interval '2 hours'),
  (2,'mixed',interval '3 hours 1 second')
) v(author,body,age);
set local role authenticated;
do $$
begin
  if (select array_agg(keyword order by ordinality) from public.campus_trends() with ordinality)
    is distinct from array['alpha','beta','quiet','mixed'] then
    raise exception 'Recency boundary, author cap or tiebreak failed';
  end if;
end $$;
rollback;
