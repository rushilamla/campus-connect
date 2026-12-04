create index profile_pinned_post on public.profiles(pinned_post_id) where pinned_post_id is not null;
