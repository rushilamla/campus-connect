alter table public.email_rules enable row level security;
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.audit_log enable row level security;
revoke all on public.email_rules,public.profiles,public.posts,public.comments,public.likes,public.blocks,public.reports,public.audit_log from public,anon,authenticated;
grant select(id,handle,role,status) on public.profiles to authenticated;
grant select,delete on public.posts,public.comments,public.likes to authenticated;
grant insert(kind,body,image_path) on public.posts to authenticated;
grant insert(post_id,body) on public.comments to authenticated;
grant insert(post_id) on public.likes to authenticated;
grant select,insert(blocked_id) on public.blocks to authenticated;
grant select,insert(post_id,comment_id,reason) on public.reports to authenticated;
grant select on public.audit_log to authenticated;

create function private.member_role() returns text language sql stable security definer set search_path='' as $$
  select role from public.profiles where id=auth.uid() and status='active' and handle is not null
$$;
create policy member_profiles on public.profiles for select to authenticated using(true);
create function public.claim_handle(chosen text) returns void language plpgsql security definer set search_path='' as $$
begin
  if chosen is null or chosen !~ '^[A-Za-z0-9_]{3,20}$' then raise exception 'Invalid handle'; end if;
  update public.profiles set handle=chosen where id=auth.uid() and handle is null and status='active';
  if not found then raise exception 'Handle cannot be changed'; end if;
end $$;
create policy own_blocks on public.blocks for select to authenticated using(blocker_id=auth.uid());
create policy add_block on public.blocks for insert to authenticated with check(blocker_id=auth.uid());
create policy visible_posts on public.posts for select to authenticated using (
  author_id=auth.uid() or (status='approved' and not exists (
    select 1 from public.blocks b where b.blocked_id=author_id and b.blocker_id=auth.uid()))
);
create policy add_post on public.posts for insert to authenticated with check (
  author_id=auth.uid() and private.member_role() is not null and
  (kind='campus' or private.member_role()='announcer')
);
create policy remove_post on public.posts for delete to authenticated using(author_id=auth.uid());
create policy visible_comments on public.comments for select to authenticated using (
  (status='approved' or author_id=auth.uid()) and exists (select 1 from public.posts p where p.id=post_id)
);
create policy add_comment on public.comments for insert to authenticated with check (
  author_id=auth.uid() and private.member_role() is not null and exists(select 1 from public.posts p where p.id=post_id and p.status='approved')
);
create policy remove_comment on public.comments for delete to authenticated using(author_id=auth.uid());
create policy visible_likes on public.likes for select to authenticated using(exists(select 1 from public.posts p where p.id=post_id));
create policy add_like on public.likes for insert to authenticated with check (
  user_id=auth.uid() and private.member_role() is not null and exists(select 1 from public.posts p where p.id=post_id and p.status='approved')
);
create policy remove_like on public.likes for delete to authenticated using(user_id=auth.uid());
create policy report_visible on public.reports for insert to authenticated with check (
  reporter_id=auth.uid() and (exists(select 1 from public.posts p where p.id=post_id)
    or exists(select 1 from public.comments c where c.id=comment_id))
);
create policy review_reports on public.reports for select to authenticated using(private.member_role()='moderator');
create policy review_audit on public.audit_log for select to authenticated using(private.member_role()='moderator');

-- Authenticated connection check exposes no membership data.
create function public.connection_check() returns boolean language sql immutable as $$ select true $$;
revoke all on function public.connection_check(), public.claim_handle(text) from public,anon,authenticated;
grant execute on function public.connection_check() to anon,authenticated;
grant execute on function public.claim_handle(text) to authenticated;

