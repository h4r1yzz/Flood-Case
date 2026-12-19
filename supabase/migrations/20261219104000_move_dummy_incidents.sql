begin;

insert into public.incidents (id, place, lat, lng, depth, status, first_at, observed_at)
select 'dummy-' || substring(id from 8), place, lat, lng, depth, 'hidden',
       (extract(epoch from now()) * 1000)::bigint,
       (extract(epoch from now()) * 1000)::bigint
from public.demo_locations
where id in ('sample-kl', 'sample-kuching', 'sample-kk');

drop table public.demo_locations;

commit;
