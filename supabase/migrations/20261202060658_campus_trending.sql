create index comments_trending_recent on public.comments(created_at desc)
  where status = 'approved';

create function private.trend_keywords(body text) returns setof text
language sql immutable strict security invoker set search_path = '' as $$
  select distinct word
  from regexp_split_to_table(
    lower(regexp_replace(body,
      '(https?://|www\.)[^[:space:]]+|[[:alnum:]_.%+-]+@[[:alnum:].-]+\.[[:alpha:]]+|@[[:alnum:]_]+',
      ' ', 'gi')), '[^[:alnum:]_]+') as word
  where length(word) between 2 and 64 and word ~ '[[:alpha:]]'
    and word <> all(string_to_array(
      'an and are as at be been but by can did do does for from had has have he her here him his how if in into is it its just like me more my of on one or our out she so some than that the their them then there these they this those to too us was we were what when where which who will with would you your', ' '))
$$;

-- Evaluate visibility and the time window once for both RPCs. An old post
-- can still host a recent reply, so only the contribution has an age limit.
create function private.trend_mentions()
returns table(keyword text, post_id uuid, reply_id uuid, author_id uuid,
              mentioned_at timestamptz, body text)
language sql stable security invoker set search_path = '' as $$
  with contributions as (
    select p.id as post_id, null::uuid as reply_id, p.author_id, p.created_at, p.body
    from public.posts p
    where p.kind = 'campus' and p.status = 'approved'
      and p.created_at between now() - interval '24 hours' and now()
    union all
    select c.post_id, c.id, c.author_id, c.created_at, c.body
    from public.comments c join public.posts p on p.id = c.post_id
    where p.kind = 'campus' and p.status = 'approved' and c.status = 'approved'
      and c.created_at between now() - interval '24 hours' and now()
      and not exists (select from public.blocks b
                      where b.blocker_id = (select auth.uid()) and b.blocked_id = c.author_id)
  )
  select k, c.post_id, c.reply_id, c.author_id, c.created_at, c.body
  from contributions c cross join lateral private.trend_keywords(c.body) k
  where exists (select from public.profiles p where p.id = (select auth.uid()) and p.handle is not null)
$$;

create function public.campus_trends()
returns table(keyword text, post_count bigint, reply_count bigint)
language sql stable security invoker set search_path = '' as $$
  select m.keyword, count(*) - count(m.reply_id), count(m.reply_id)
  from private.trend_mentions() m group by m.keyword
  having count(distinct m.author_id) >= 2
  order by count(distinct m.author_id) + count(distinct m.author_id)
             filter (where m.mentioned_at >= now() - interval '3 hours') desc,
           count(distinct m.author_id) desc, max(m.mentioned_at) desc, m.keyword
  limit 10
$$;

create function public.campus_trend_threads(topic text, before_time timestamptz default null, before_id uuid default null)
returns table(post_id uuid, post_body text, handle text, latest_at timestamptz, reply_preview text)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (m.post_id) m.post_id, m.mentioned_at,
           case when m.reply_id is not null then m.body end as reply_preview
    from private.trend_mentions() m where m.keyword = topic
    order by m.post_id, m.mentioned_at desc, m.reply_id desc nulls last
  )
  select l.post_id, p.body, a.handle, l.mentioned_at, l.reply_preview
  from latest l join public.posts p on p.id = l.post_id
  join public.profiles a on a.id = p.author_id
  where before_time is null or (l.mentioned_at, l.post_id) < (before_time, before_id)
  order by l.mentioned_at desc, l.post_id desc
  limit 11
$$;

revoke all on function private.trend_keywords(text), private.trend_mentions(),
  public.campus_trends(), public.campus_trend_threads(text,timestamptz,uuid) from public, anon;
grant execute on function private.trend_keywords(text), private.trend_mentions(),
  public.campus_trends(), public.campus_trend_threads(text,timestamptz,uuid) to authenticated;
