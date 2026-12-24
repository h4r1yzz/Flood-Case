create table public.news_items (
  id text primary key,
  source text not null,
  source_url text not null unique,
  title text not null,
  summary text not null,
  places text not null default '',
  published_at bigint not null
);

create index news_items_published on public.news_items (published_at desc);

alter table public.news_items enable row level security;
revoke all on table public.news_items from public, anon, authenticated;
grant select on table public.news_items to service_role;

insert into public.news_items (id, source, source_url, title, summary, places, published_at) values
  (
    'bernama-2650933',
    'Bernama',
    'https://www.bernama.com/en/news.php' || chr(63) || 'id=2650933',
    'Another Flood Relief Centre Closed As Situation In Perak Improves',
    'The flood situation in Perak continued to improve, with four people from two families still at the Kampung Degong relief centre in Hilir Perak. The SK Pasir Panjang Ulu centre in Perak Tengah closed after floodwaters receded.',
    'Ipoh, Perak',
    1797934560000
  ),
  (
    'bernama-2650297',
    'Bernama',
    'https://www.bernama.com/en/news.php' || chr(63) || 'id=2650297',
    'Perak Flood Victims Increase To 124',
    'Flood victims in Perak rose to 124 people from 35 families. A new relief centre opened at Dewan Orang Ramai Kampung Degong in Hilir Perak, and river levels at Bukit Merah stayed at danger level.',
    'Ipoh, Perak',
    1797813960000
  );
