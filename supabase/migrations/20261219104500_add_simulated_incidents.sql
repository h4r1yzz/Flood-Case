begin;
update public.incidents set id = 'e0935fbd-2eef-47c1-8a66-096122b99dc3' where id = 'dummy-kl' and status = 'hidden';
update public.incidents set id = '1d1fef72-b1a5-424b-802e-3f5e7d0898f4' where id = 'dummy-kuching' and status = 'hidden';
update public.incidents set id = '90e5312f-c774-4558-9cc3-2a30838af229' where id = 'dummy-kk' and status = 'hidden';
insert into public.incidents (id, place, lat, lng, depth, status, first_at, observed_at)
select location.id, place, lat, lng, depth, 'hidden', seeded_at, seeded_at
from (values
  ('cb4e841a-eb6e-40ec-8846-0c30d9549d78', 'George Town, Pulau Pinang', 5.414, 100.329, 'medium'),
  ('0f798f0a-2a72-440f-b999-b5019b39efca', 'Johor Bahru, Johor', 1.492, 103.742, 'shallow')
) as location(id, place, lat, lng, depth)
cross join (select (extract(epoch from now()) * 1000)::bigint as seeded_at) as seed_clock;
commit;
