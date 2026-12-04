alter table public.email_rules add column match_type text not null default 'like'
  check (match_type in ('like','regex'));

create or replace function private.register_member() returns trigger
language plpgsql security definer set search_path='' as $$
declare matched text; matches integer;
begin
  select count(*), min(role) into matches, matched from public.email_rules
  where case match_type
    when 'regex' then lower(new.email) ~ pattern
    else lower(new.email) like lower(pattern)
  end;
  if matches <> 1 then raise exception 'A recognized college email is required'; end if;
  insert into public.profiles(id,role) values(new.id,matched);
  return new;
end $$;

insert into public.email_rules(pattern,role,match_type) values
  ('^20[0-9]{2}a[0-9]+r[0-9]{3}@mietjammu[.]in$','student','regex'),
  ('^[a-z]+[.][a-z]+@mietjammu[.]in$','staff','regex');
