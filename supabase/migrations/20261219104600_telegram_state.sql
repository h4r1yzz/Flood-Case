create table public.telegram_state (
  chat_key text primary key,
  language text check (language in ('en', 'ms')),
  draft text,
  updated_at bigint
);
alter table public.telegram_state enable row level security;
revoke all on public.telegram_state from public, anon, authenticated;
