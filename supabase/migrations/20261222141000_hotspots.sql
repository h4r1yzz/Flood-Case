create table public.service_areas (
  id text primary key,
  name text not null,
  west double precision not null,
  south double precision not null,
  east double precision not null,
  north double precision not null,
  check (west < east and south < north)
);

create table public.hotspots (
  slug text primary key,
  name text not null,
  landmark text not null default '',
  area_id text not null references public.service_areas (id),
  lat double precision not null,
  lng double precision not null,
  aliases text[] not null default '{}',
  sort_order integer not null default 0,
  active boolean not null default true
);

create index hotspots_active_sort on public.hotspots (active, sort_order, name);

alter table public.service_areas enable row level security;
alter table public.hotspots enable row level security;
revoke all on table public.service_areas from public, anon, authenticated;
revoke all on table public.hotspots from public, anon, authenticated;
grant select on table public.service_areas to service_role;
grant select on table public.hotspots to service_role;

insert into public.service_areas (id, name, west, south, east, north) values
  ('shah-alam', 'Shah Alam', 101.475, 3.000, 101.565, 3.110),
  ('puchong', 'Puchong', 101.600, 2.960, 101.665, 3.070);

insert into public.hotspots (slug, name, landmark, area_id, lat, lng, aliases, sort_order) values
  ('taman-sri-muda', 'Taman Sri Muda, Shah Alam', 'Shah Alam', 'shah-alam', 3.026, 101.533, array['taman sri muda', 'sri muda'], 10),
  ('i-city-shah-alam', 'i-City, Shah Alam', 'Seksyen 7, Shah Alam', 'shah-alam', 3.06249, 101.48181, array['i-city', 'icity', 'i city', 'sentral i-city'], 20),
  ('shah-alam', 'Shah Alam', 'Shah Alam, Selangor', 'shah-alam', 3.07431, 101.5125, array['shah alam'], 30),
  ('uitm-shah-alam', 'UiTM Shah Alam', 'Shah Alam', 'shah-alam', 3.0673, 101.4991, array['uitm shah alam', 'uitm'], 40),
  ('stadium-shah-alam', 'Stadium Shah Alam', 'Shah Alam', 'shah-alam', 3.0827, 101.5472, array['stadium shah alam'], 50),
  ('ktm-shah-alam', 'Stesen KTM Shah Alam', 'Shah Alam', 'shah-alam', 3.0564, 101.5254, array['ktm shah alam', 'stesen ktm shah alam'], 60),
  ('bandar-puteri', 'Bandar Puteri, Puchong', 'Puchong', 'puchong', 3.01805, 101.62005, array['bandar puteri'], 70),
  ('puchong', 'Puchong', 'Puchong, Selangor', 'puchong', 3.01902, 101.61346, array['puchong'], 80),
  ('bandar-kinrara', 'Bandar Kinrara, Puchong', 'Puchong', 'puchong', 3.04239, 101.64852, array['bandar kinrara', 'kinrara'], 90),
  ('bukit-puchong', 'Bandar Bukit Puchong', 'Puchong', 'puchong', 2.97296, 101.62269, array['bukit puchong', 'bandar bukit puchong'], 100);
