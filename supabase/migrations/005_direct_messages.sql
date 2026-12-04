-- All message content is private. Only per-account invalidations enter Realtime.
create table private.dm_settings (
  member uuid primary key references public.profiles on delete cascade,
  inbox text not null default 'open' check (inbox in ('open','requests','closed')),
  receipts boolean not null default true
);
create table private.dm_threads (
  id uuid primary key default gen_random_uuid(),
  lo uuid not null references public.profiles on delete cascade,
  hi uuid not null references public.profiles on delete cascade,
  initiator uuid not null, status text not null check(status in ('active','pending','declined')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check(lo < hi and initiator in (lo,hi)), unique(lo,hi)
);
create index on private.dm_threads (initiator,created_at);
create index on private.dm_threads (lo,updated_at desc,id desc);
create index on private.dm_threads (hi,updated_at desc,id desc);
create table private.dm_state (
  thread uuid references private.dm_threads on delete cascade,
  member uuid references public.profiles on delete cascade,
  stopped boolean not null default false, read_seq bigint not null default 0,
  shared_seq bigint not null default 0, primary key(thread,member)
);
create table private.dm_messages (
  seq bigint generated always as identity primary key, client_id uuid not null,
  thread uuid not null references private.dm_threads on delete cascade,
  sender uuid not null references public.profiles on delete cascade,
  body text not null check(char_length(btrim(body)) between 1 and 2000),
  sent_at timestamptz not null default clock_timestamp(), unique(sender,client_id)
);
create index on private.dm_messages(thread,seq desc);
create table private.dm_reports (
  id uuid primary key default gen_random_uuid(), reporter uuid not null references public.profiles on delete cascade,
  message bigint not null references private.dm_messages on delete cascade, reason text not null check(length(trim(reason)) between 1 and 500),
  reported_at timestamptz not null default now(), resolved boolean not null default false,
  unique(reporter,message)
);
revoke all on private.dm_settings, private.dm_threads, private.dm_state, private.dm_messages, private.dm_reports from public,anon,authenticated;

create table public.dm_updates (
  member uuid primary key references public.profiles on delete cascade,
  revision uuid not null default gen_random_uuid()
);
alter table public.dm_updates enable row level security;
revoke all on public.dm_updates from public, anon, authenticated;
grant select on public.dm_updates to authenticated;
create policy dm_own_updates on public.dm_updates for select to authenticated using(member=auth.uid());
alter publication supabase_realtime add table public.dm_updates;

create function private.dm_signal(person uuid) returns void language sql set search_path='' as $$
  insert into public.dm_updates(member) values(person) on conflict(member) do update set revision=gen_random_uuid()
$$;
create function private.dm_lock(a uuid,b uuid) returns void language sql set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended(least(a,b)::text||greatest(a,b)::text, 731))
$$;
create function private.dm_blocked(a uuid,b uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.blocks where (blocker_id,blocked_id) in ((a,b),(b,a)))
$$;
create function private.dm_block_change() returns trigger language plpgsql security definer set search_path='' as $$
declare a uuid:=coalesce(new.blocker_id,old.blocker_id); b uuid:=coalesce(new.blocked_id,old.blocked_id);
begin
  perform private.dm_lock(a,b);
  if exists(select from private.dm_threads where lo=least(a,b) and hi=greatest(a,b)) then
    perform private.dm_signal(least(a,b)); perform private.dm_signal(greatest(a,b));
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger dm_block_change before insert or delete on public.blocks for each row execute function private.dm_block_change();

create function public.dm_preferences(mode text default null, show_receipts boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); s private.dm_settings; other uuid;
begin
  if not exists(select from public.profiles where id=me and handle is not null) then raise exception 'Sign in required'; end if;
  if mode is not null then
    perform 1 from public.profiles where id=me for update;
    insert into private.dm_settings values(me,mode,show_receipts)
      on conflict(member) do update set inbox=excluded.inbox, receipts=excluded.receipts;
    if not show_receipts then update private.dm_state set shared_seq=0 where member=me; end if;
    -- Refresh only conversations that could previously display a receipt.
    for other in select case when lo=me then hi else lo end from private.dm_threads
      where me in(lo,hi) and status='active' and not private.dm_blocked(lo,hi) order by 1 loop
      perform private.dm_signal(other);
    end loop;
    perform private.dm_signal(me);
  end if;
  select * into s from private.dm_settings where member=me;
  return jsonb_build_object('mode',coalesce(s.inbox,'open'),'receipts',coalesce(s.receipts,true));
end $$;

create function public.dm_send(peer uuid, nonce uuid, content text) returns uuid language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); t private.dm_threads; prior private.dm_messages; mode text;
begin
  if me is null or peer is null or peer=me then raise exception 'Contact unavailable'; end if;
  if nonce is null or content is null or length(trim(content)) not between 1 and 2000 then raise exception 'Invalid message'; end if;
  perform private.dm_lock(me,peer);
  -- Also serialize first-contact limits across different recipients, preference changes and suspension.
  perform id from public.profiles where id in(me,peer) order by id for update;
  select * into t from private.dm_threads where lo=least(me,peer) and hi=greatest(me,peer);
  select * into prior from private.dm_messages where sender=me and client_id=nonce;
  if found then
    if prior.thread=t.id and prior.body=trim(content) then return t.id; end if;
    raise exception 'Message ID already used';
  end if;
  if private.dm_blocked(me,peer) or private.member_role() is null or not exists
    (select from public.profiles where id=peer and handle is not null and status='active') then raise exception 'Contact unavailable'; end if;
  if t.id is null then
    select inbox into mode from private.dm_settings where member=peer;
    if mode='closed' then raise exception 'Contact unavailable'; end if;
    if (select count(*) from private.dm_threads where initiator=me and created_at>clock_timestamp()-interval '1 hour')>=10
      then raise exception 'New chat limit reached. Try again later.'; end if;
    insert into private.dm_threads(lo,hi,initiator,status) values(least(me,peer),greatest(me,peer),me,
      case when mode='requests' then 'pending' else 'active' end) returning * into t;
    insert into private.dm_state(thread,member) values(t.id,me),(t.id,peer);
  elsif t.status<>'active' or exists(select from private.dm_state where thread=t.id and stopped) then
    raise exception 'Contact unavailable';
  end if;
  insert into private.dm_messages(thread,sender,client_id,body) values(t.id,me,nonce,trim(content));
  update private.dm_threads set updated_at=clock_timestamp() where id=t.id;
  perform private.dm_signal(t.lo); perform private.dm_signal(t.hi);
  return t.id;
end $$;

create function public.dm_control(chat uuid, operation text, upto bigint default null) returns void language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); t private.dm_threads; peer uuid; publish boolean;
begin
  select * into strict t from private.dm_threads where id=chat and me in(lo,hi);
  perform private.dm_lock(t.lo,t.hi);
  select * into strict t from private.dm_threads where id=chat for update;
  peer:=case when me=t.lo then t.hi else t.lo end;
  if operation='read' then
    if t.status<>'active' or not exists(select from private.dm_messages where thread=chat and seq=upto) then return; end if;
    publish:=not private.dm_blocked(me,peer) and not exists(select from private.dm_settings where member in(me,peer) and not receipts);
    update private.dm_state set read_seq=greatest(read_seq,upto),shared_seq=case when publish then greatest(shared_seq,upto) else shared_seq end
      where thread=chat and member=me and read_seq<upto;
    if not found then return; end if;
    perform private.dm_signal(me);
    if publish then perform private.dm_signal(peer); end if;
    return;
  elsif operation in ('accept','reopen','decline') then
    if me=t.initiator or (operation='reopen' and t.status<>'declined') or (operation<>'reopen' and t.status<>'pending')
      then raise exception 'Action unavailable'; end if;
    if operation<>'decline' then
      perform id from public.profiles where id in(me,peer) order by id for update;
      if private.member_role() is null or private.dm_blocked(me,peer) then raise exception 'Contact unavailable'; end if;
    end if;
    update private.dm_threads set status=case when operation='decline' then 'declined' else 'active' end where id=chat;
  elsif operation in ('stop','resume') then
    update private.dm_state set stopped=(operation='stop') where thread=chat and member=me;
  else raise exception 'Unknown action'; end if;
  perform private.dm_signal(t.lo); perform private.dm_signal(t.hi);
end $$;

create function public.dm_find(prefix text) returns table(id uuid,handle text,role text) language sql stable security definer set search_path='' as $$
  select p.id,p.handle,p.role from public.profiles p where private.member_role() is not null and p.id<>auth.uid()
    and p.status='active' and length(trim(prefix)) between 1 and 20 and starts_with(lower(p.handle),lower(trim(prefix)))
    and not private.dm_blocked(auth.uid(),p.id) order by lower(p.handle) limit 20
$$;

create function public.dm_inbox(folder text default 'inbox', before_time timestamptz default null, before_id uuid default null,
  only_chat uuid default null, only_peer uuid default null)
returns table(id uuid,peer uuid,handle text,role text,status text,incoming boolean,stopped boolean,can_send boolean,
  updated_at timestamptz,preview text,unread bigint,seen_seq bigint)
language sql stable security definer set search_path='' as $$
  select t.id,p.id,p.handle,p.role,t.status,t.initiator<>auth.uid(),s.stopped,
    t.status='active' and not (s.stopped or o.stopped) and p.status='active' and private.member_role() is not null and not private.dm_blocked(t.lo,t.hi),
    t.updated_at,(select m.body from private.dm_messages m where m.thread=t.id order by seq desc limit 1),
    (select count(*) from private.dm_messages m where m.thread=t.id and m.sender=p.id and m.seq>s.read_seq),
    case when t.status='active' and not private.dm_blocked(t.lo,t.hi) and not exists
      (select from private.dm_settings where member in(t.lo,t.hi) and not receipts) then o.shared_seq end
  from private.dm_state s join private.dm_threads t on t.id=s.thread
    join private.dm_state o on o.thread=t.id and o.member<>s.member join public.profiles p on p.id=o.member
  where s.member=auth.uid() and (only_chat is null or t.id=only_chat) and (only_peer is null or p.id=only_peer)
    and (only_chat is not null or only_peer is not null or
      case when folder='requests' then t.status='pending' and t.initiator<>s.member
           when folder='declined' then t.status='declined' and t.initiator<>s.member
           else t.status='active' or t.initiator=s.member end)
    and (before_time is null or (t.updated_at,t.id)<(before_time,before_id))
  order by t.updated_at desc,t.id desc limit 31
$$;
create function public.dm_history(chat uuid, before_seq bigint default null, after_seq bigint default null)
returns table(seq bigint,client_id uuid,sender uuid,body text,sent_at timestamptz)
language sql stable security definer set search_path='' as $$
  select m.seq,m.client_id,m.sender,m.body,m.sent_at from private.dm_messages m
  join private.dm_threads t on t.id=m.thread where t.id=chat and auth.uid() in(t.lo,t.hi)
    and (before_seq is null or m.seq<before_seq) and (after_seq is null or m.seq>after_seq)
  order by case when after_seq is not null then m.seq end asc,m.seq desc limit 51
$$;
create function public.dm_counts() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('unread',(select count(*) from private.dm_state s join private.dm_threads t on t.id=s.thread
   join private.dm_messages m on m.thread=t.id and m.seq>s.read_seq and m.sender<>s.member where s.member=auth.uid() and t.status='active'),
   'requests',(select count(*) from private.dm_threads t where auth.uid() in(lo,hi) and initiator<>auth.uid() and status='pending'))
$$;
create function public.dm_report(item bigint, why text) returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from private.dm_messages m join private.dm_threads t on t.id=m.thread where m.seq=item
    and auth.uid() in(t.lo,t.hi) and m.sender<>auth.uid()) then raise exception 'Message unavailable'; end if;
  insert into private.dm_reports(reporter,message,reason) values(auth.uid(),item,trim(why)) on conflict(reporter,message) do nothing;
end $$;
create function public.dm_report_queue() returns table(id uuid,reason text,body text,handle text,sent_at timestamptz)
language sql stable security definer set search_path='' as $$
 select r.id,r.reason,m.body,p.handle,m.sent_at from private.dm_reports r join private.dm_messages m on m.seq=r.message
 join public.profiles p on p.id=m.sender where private.member_role()='moderator' and not r.resolved order by r.reported_at
$$;
create function public.dm_moderate(item uuid,decision text) returns void language plpgsql security definer set search_path='' as $$
declare author uuid;
begin
 if private.member_role() is distinct from 'moderator' or decision not in ('resolve','suspend') then raise exception 'Action unavailable'; end if;
 update private.dm_reports set resolved=true where id=item and not resolved;
 if not found then raise exception 'Report unavailable'; end if;
 select m.sender into strict author from private.dm_reports r join private.dm_messages m on m.seq=r.message where r.id=item;
 if decision='suspend' then update public.profiles set status='suspended' where id=author; end if;
 insert into public.audit_log(actor_id,action,target_type,target_id,details)
 values(auth.uid(),decision,'message_report',item,jsonb_build_object('reported_author',author));
end $$;

-- Explicit function grants also override Supabase default privileges on new functions.
do $$ declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname in ('public','private') and starts_with(p.proname,'dm_') loop
   execute format('revoke all on function %s from public, anon, authenticated',f);
   if f::oid in(select p.oid from pg_proc p where p.pronamespace='public'::regnamespace) then
      execute format('grant execute on function %s to authenticated',f);
   end if;
 end loop;
end $$;
