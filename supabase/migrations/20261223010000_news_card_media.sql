alter table public.news_items add column if not exists image_url text not null default '';
alter table public.news_items add column if not exists kind text not null default 'news';

delete from public.news_items where id in ('bernama-2650933', 'bernama-2650297');

insert into public.news_items (id, source, source_url, title, summary, places, published_at, image_url, kind) values
  (
    'bernama-2642234',
    'Bernama',
    'https://bernama.com/en/news.php' || chr(63) || 'id=2642234',
    'Flash Floods Disrupt Traffic In Several Areas In Shah Alam, Klang',
    'Continuous heavy rain caused flash floods along several roads in Shah Alam and Klang, including i-City and Section 7, disrupting traffic.',
    'Shah Alam, i-City, Klang',
    1796122680000,
    'https://bernama.com/storage/photos/c25d0e4974ca8404933cdda74c4698cb6b0ea86c230e5-medium',
    'news'
  ),
  (
    'bharian-1752341',
    'Berita Harian',
    'https://www.bharian.com.my/berita/nasional/2026/12/1752341/banjir-kilat-punca-ldp-puchong-sesak-kenderaan-terkandas',
    'Banjir kilat punca LDP Puchong sesak, kenderaan terkandas',
    'Flash floods on the LDP near Bandar Puteri Puchong left vehicles stranded. MBSJ reported rising water on the route from Puchong Industrial Park to Bandar Puteri.',
    'Puchong, Bandar Puteri',
    1796810760000,
    'https://assets.bharian.com.my/images/articles/BH09LDPPUCHONGSESAK-O_BHfield_image_socialmedia.var_1796814370.jpg',
    'news'
  )
on conflict (id) do update set
  source = excluded.source,
  source_url = excluded.source_url,
  title = excluded.title,
  summary = excluded.summary,
  places = excluded.places,
  published_at = excluded.published_at,
  image_url = excluded.image_url,
  kind = excluded.kind;
