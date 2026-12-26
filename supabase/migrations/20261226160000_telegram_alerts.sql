alter table public.observations add column if not exists alert_sent_at bigint;
alter table public.news_items add column if not exists alert_sent_at bigint;

create table if not exists public.telegram_alerts (
  chat_id bigint not null,
  area_slug text not null,
  area_name text not null,
  language text not null default 'en' check (language in ('en', 'ms')),
  created_at bigint not null,
  primary key (chat_id, area_slug)
);

create index if not exists telegram_alerts_area on public.telegram_alerts (area_slug);
create index if not exists observations_alert_pending on public.observations (received_at)
  where status = 'accepted' and alert_sent_at is null;
create index if not exists news_items_alert_pending on public.news_items (published_at)
  where alert_sent_at is null;

alter table public.telegram_alerts enable row level security;
revoke all on table public.telegram_alerts from public, anon, authenticated;

update public.observations
set alert_sent_at = received_at
where status = 'accepted' and alert_sent_at is null;

update public.news_items
set alert_sent_at = published_at
where alert_sent_at is null;
