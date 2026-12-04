create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.email_rules (
  pattern text primary key,
  role text not null check (role in ('student','staff'))
);
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  handle text check (handle ~ '^[A-Za-z0-9_]{3,20}$'),
  role text not null check (role in ('student','staff','announcer','moderator')),
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);
create unique index profiles_handle_ci on public.profiles(lower(handle));
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null check (kind in ('campus','announcement')),
  body text not null check (length(trim(body)) > 0 and length(body) <= 500),
  image_path text unique check (image_path ~ ('^' || author_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')),
  status text not null default 'approved' check (status in ('approved','blocked','pending','held')),
  created_at timestamptz not null default now()
);
create index posts_feed on public.posts(kind,created_at desc,id desc);
create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  body text not null check (length(trim(body)) > 0 and length(body) <= 300),
  status text not null default 'approved' check (status in ('approved','blocked')),
  created_at timestamptz not null default now()
);
create index comments_thread on public.comments(post_id,created_at);
create table public.likes (
  post_id uuid references public.posts on delete cascade,
  user_id uuid default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key(post_id,user_id)
);
create table public.blocks (
  blocker_id uuid default auth.uid() references public.profiles on delete cascade,
  blocked_id uuid references public.profiles on delete cascade,
  primary key(blocker_id,blocked_id),
  check (blocker_id <> blocked_id)
);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles on delete cascade,
  post_id uuid references public.posts on delete cascade,
  comment_id uuid references public.comments on delete cascade,
  reason text not null check (length(trim(reason)) > 0 and length(reason) <= 500),
  status text not null default 'open' check(status in ('open','resolved')),
  created_at timestamptz not null default now(),
  check (num_nonnulls(post_id,comment_id)=1)
);
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null, action text not null, target_type text not null,
  target_id uuid not null, details jsonb not null, created_at timestamptz not null default now()
);

create function private.register_member() returns trigger language plpgsql security definer set search_path='' as $$
declare matched text; matches integer;
begin
  select count(*),min(role) into matches,matched from public.email_rules
    where lower(new.email) like lower(pattern);
  if matches <> 1 then raise exception 'A recognized college email is required'; end if;
  insert into public.profiles(id,role) values(new.id,matched);
  return new;
end $$;
create trigger register_member after insert on auth.users for each row execute function private.register_member();
-- Prevent changing a verified college identity into an unapproved mailbox.
create function private.keep_college_email() returns trigger language plpgsql set search_path='' as $$
begin
  if old.email is distinct from new.email then raise exception 'College email is permanent'; end if;
  return new;
end $$;
create trigger keep_college_email before update of email on auth.users for each row execute function private.keep_college_email();

