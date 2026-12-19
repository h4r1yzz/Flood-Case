create table public.demo_locations (
  id text primary key,
  place text not null,
  lat double precision not null,
  lng double precision not null,
  depth text not null,
  minutes_ago integer not null,
  report_count integer not null,
  status text not null
);
alter table public.demo_locations enable row level security;
revoke all on public.demo_locations from public, anon, authenticated;
grant select on public.demo_locations to service_role;
insert into public.demo_locations values
('sample-kl','Kuala Lumpur',3.139,101.687,'medium',18,4,'active'),
('sample-kuching','Kuching, Sarawak',1.553,110.359,'shallow',31,2,'active'),
('sample-kk','Kota Kinabalu, Sabah',5.98,116.073,'deep',55,3,'active'),
('sample-penang','George Town, Pulau Pinang',5.414,100.329,'medium',82,2,'cleared'),
('sample-kuantan','Kuantan, Pahang',3.812,103.326,'shallow',103,1,'active'),
('sample-johor','Johor Bahru, Johor',1.492,103.742,'deep',129,5,'active'),
('sample-sandakan','Sandakan, Sabah',5.84,118.119,'shallow',190,1,'cleared'),
('sample-ipoh','Ipoh, Perak',4.598,101.091,'medium',1480,2,'cleared');
