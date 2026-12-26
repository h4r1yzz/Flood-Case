alter table public.observations add column if not exists photo_expected integer not null default 0;
alter table public.observations add column if not exists channel_posted_at bigint;
alter table public.news_items add column if not exists channel_posted_at bigint;

update public.observations
set channel_posted_at = received_at
where channel_posted_at is null;
