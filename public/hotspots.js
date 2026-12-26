import { buildServiceSpots } from './hotspot-data.mjs';

let coverage = { hotspots: [] };

const sixHours = 6 * 60 * 60_000;
const timeZone = 'Asia/Kuala_Lumpur';
function notifyHref(spot) {
  return `https://t.me/BanjirShahAlamBot?start=notify_${encodeURIComponent(spot.slug)}`;
}

function pref(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch { return null; }
}

let language = pref('banjir-language') === 'ms' ? 'ms' : 'en';
const tr = (en, ms) => language === 'ms' ? ms : en;
const pair = (value) => Array.isArray(value) ? tr(value[0], value[1]) : value;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

async function api(path) {
  const response = await fetch(path);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Unavailable');
  return payload;
}

function formatTime(value) {
  return new Intl.DateTimeFormat(tr('en-MY', 'ms-MY'), { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(value);
}
function relative(value) {
  const min = Math.max(0, Math.floor((Date.now() - value) / 60_000));
  if (min < 1) return tr('Just now', 'Baru sahaja');
  if (min < 60) return tr(`${min} min ago`, `${min} min lalu`);
  if (min < 1440) return tr(`${Math.floor(min / 60)} h ago`, `${Math.floor(min / 60)} jam lalu`);
  return formatTime(value);
}

function isRecent(incident) {
  return Date.now() - (incident.cleared_at ?? incident.observed_at) <= sixHours;
}

function withActivity(spot) {
  const recent = spot.matched.filter(isRecent);
  return {
    ...spot,
    recent,
    active: recent.filter((item) => item.status !== 'cleared'),
  };
}

function statusLabel(spot) {
  const current = spot.active[0];
  if (current) return { text: tr(`Flooded now · ${relative(current.observed_at)}`, `Banjir sekarang · ${relative(current.observed_at)}`), tone: 'flooded' };
  const cleared = spot.recent.find((incident) => incident.status === 'cleared');
  if (cleared) return { text: tr(`Water receded · ${relative(cleared.cleared_at ?? cleared.observed_at)}`, `Air surut · ${relative(cleared.cleared_at ?? cleared.observed_at)}`), tone: 'clear' };
  if (spot.latest?.status === 'cleared') return { text: tr(`Water receded · ${formatTime(spot.latest.cleared_at ?? spot.latest.observed_at)}`, `Air surut · ${formatTime(spot.latest.cleared_at ?? spot.latest.observed_at)}`), tone: 'clear' };
  if (spot.latest) {
    const count = storedCount(spot);
    return { text: tr(`${count} ${count === 1 ? 'report' : 'reports'} · ${formatTime(spot.latest.observed_at)}`, `${count} laporan · ${formatTime(spot.latest.observed_at)}`), tone: 'past' };
  }
  return { text: tr('No reports now', 'Tiada laporan sekarang'), tone: 'clear' };
}

function storedCount(spot) {
  return spot.matched.reduce((sum, incident) => sum + Number(incident.report_count || 0), 0);
}

function realSummary(spot) {
  const incident = spot.latest;
  if (!incident) return tr('No community reports in the last 6 hours.', 'Tiada laporan komuniti dalam 6 jam lalu.');
  const note = String(incident.note || '').trim();
  if (note) return note;
  const count = storedCount(spot);
  const countText = tr(`${count} ${count === 1 ? 'report' : 'reports'}`, `${count} laporan`);
  const depth = incident.status === 'cleared' ? tr('Water receded', 'Air surut') : depthName(incident.depth);
  const source = incident.source ? sourceLabel(incident.source) : '';
  return [countText, depth, source].filter(Boolean).join(' · ');
}

function depthName(depth) {
  return {
    shallow: tr('Ankle-deep', 'Paras buku lali'),
    medium: tr('Knee-deep', 'Paras lutut'),
    deep: tr('Waist-deep', 'Paras pinggang'),
    unknown: tr('Depth unsure', 'Kedalaman tidak pasti'),
    mixed: tr('Depth varies', 'Kedalaman berbeza'),
    receded: tr('Water receded', 'Air surut'),
    none: tr('No reports', 'Tiada laporan'),
  }[depth] || tr('Depth unsure', 'Kedalaman tidak pasti');
}

function trendName(trend) {
  return {
    rising: tr('Rising', 'Meningkat'),
    down: tr('Going down', 'Menurun'),
    steady: tr('Steady', 'Kekal'),
    unsure: tr('Depth unsure', 'Kedalaman tidak pasti'),
    receded: tr('Water receded', 'Air surut'),
    none: tr('No reports', 'Tiada laporan'),
  }[trend] || tr('Steady', 'Kekal');
}

function sourceLabel(source) {
  return { telegram: 'Telegram', web: tr('Website', 'Laman web'), whatsapp: 'WhatsApp', threads: 'Threads', partner: tr('Partner', 'Rakan kongsi') }[source] || tr('Community', 'Komuniti');
}

function gaugeLabel(depth, trend) {
  if (depth === 'none' || trend === 'none') return tr('No reports', 'Tiada laporan');
  if (depth === 'receded' || trend === 'receded') return tr('Water receded', 'Air surut');
  if (depth === 'unknown' || trend === 'unsure') return tr('Depth unsure', 'Kedalaman tidak pasti');
  return `${depthName(depth)} · ${trendName(trend)}`;
}

function gauge(depth, trend, size = 'small') {
  const level = { shallow: 16, medium: 34, deep: 52, mixed: 34, unknown: 22, receded: 0, none: 0 }[depth] ?? 0;
  const waterOpacity = depth === 'unknown' ? '.28' : '.92';
  const badge = trend === 'rising'
    ? '<circle cx="188" cy="28" r="14" fill="#e2443b"/><path d="M188 35V21m-5 5 5-5 5 5" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
    : trend === 'down'
      ? '<circle cx="188" cy="28" r="14" fill="#1f9d6a"/><path d="M188 21v14m-5-5 5 5 5-5" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
      : trend === 'unsure'
        ? '<circle cx="188" cy="28" r="14" fill="#c4841d"/><text x="188" y="33" text-anchor="middle" fill="#fff" font-size="16" font-weight="700">?</text>'
        : trend === 'receded'
          ? '<circle cx="188" cy="28" r="14" fill="#1f9d6a"/><path d="m181 28 5 5 9-10" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/>'
          : '<circle cx="188" cy="28" r="14" fill="#7d8b90"/><path d="M182 28h12" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>';
  const water = level ? `<rect x="28" y="${112 - level}" width="164" height="${level}" fill="#3d9fd0" opacity="${waterOpacity}"/>` : '';
  const label = gaugeLabel(depth, trend);
  return `<svg class="gauge gauge-${size}" viewBox="0 0 220 148" role="img" aria-label="${esc(label)}">
    <rect width="220" height="148" rx="16" fill="#0d2c36"/>
    ${water}
    <path d="M28 ${112 - (level || 0)}h164" stroke="#8fd3f2" stroke-width="2" stroke-dasharray="5 4"/>
    <g stroke="#f4f7f8" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="68" cy="46" r="8"/><path d="M68 54v32M68 86l-12 26M68 86l12 26M68 64 54 78M68 64l14 12"/>
      <path d="M104 92h70c3 0 5-2 5-5l-4-8c-1-2-3-3-5-3h-10l-10-14h-26l-9 14h-7c-3 0-4 2-4 5v6c0 3 1 5 3 5Z"/>
      <circle cx="120" cy="93" r="6"/><circle cx="160" cy="93" r="6"/>
    </g>
    ${badge}
    <text x="110" y="136" text-anchor="middle" fill="#e7f1f2" font-size="12" font-weight="700">${esc(label)}</text>
  </svg>`;
}

function trendFor(observations) {
  const floods = observations.filter((item) => item.kind === 'flood').sort((a, b) => b.observed_at - a.observed_at);
  if (observations.some((item) => item.kind === 'clear' && Date.now() - item.observed_at < sixHours)) return 'down';
  const rank = { shallow: 1, medium: 2, deep: 3 };
  const windowStart = Date.now() - 30 * 60_000;
  const recent = floods.filter((item) => item.observed_at >= windowStart && rank[item.depth]);
  const earlier = floods.filter((item) => item.observed_at < windowStart && rank[item.depth]);
  if (recent.length && earlier.length) {
    const latest = rank[recent[0].depth];
    const previous = rank[earlier[0].depth];
    if (latest > previous) return 'rising';
    if (latest < previous) return 'down';
  }
  return 'steady';
}

function photoFor(incident) {
  return incident?.photo_id ? `/api/incident-photos/${encodeURIComponent(incident.photo_id)}` : '';
}

function mapHref(spot) {
  const incident = spot.latest;
  if (incident) return `/map?incident=${encodeURIComponent(incident.id)}`;
  return `/map?place=${encodeURIComponent(spot.title)}&lat=${spot.lat}&lng=${spot.lng}`;
}

function cardActions(spot, featured) {
  const detail = `/hotspots/${spot.slug}`;
  const map = mapHref(spot);
  if (featured) {
    return `<a href="${detail}">${tr('Details', 'Butiran')} ›</a><a href="${notifyHref(spot)}" target="_blank" rel="noopener noreferrer">${tr('Notify me', 'Maklumkan saya')} ›</a>`;
  }
  if (!spot.latest) {
    return `<a href="${detail}">${tr('Watch', 'Pantau')} ›</a><a href="${map}">${tr('See on map', 'Lihat pada peta')} ›</a>`;
  }
  return `<a href="${detail}">${tr('View', 'Lihat')} ›</a><a href="${map}">${tr('See on map', 'Lihat pada peta')} ›</a>`;
}

function media(spot, photo) {
  if (photo) return `<img class="spot-photo" src="${esc(photo)}" alt="${esc(tr(`Flood photo from ${spot.title}`, `Foto banjir dari ${spot.title}`))}">`;
  return '<div class="no-photo" aria-hidden="true"></div>';
}

function credit(spot, photo, incident) {
  if (photo && incident) return tr(`${formatTime(incident.observed_at)} · community photo`, `${formatTime(incident.observed_at)} · foto komuniti`);
  if (incident) return tr(`${formatTime(incident.observed_at)} · no photo attached`, `${formatTime(incident.observed_at)} · tiada foto dilampirkan`);
  return tr('No photo', 'Tiada foto');
}

function spotGauge(spot) {
  if (!spot.latest) return { depth: 'none', trend: 'none' };
  if (spot.latest.status === 'cleared') return { depth: 'receded', trend: 'receded' };
  const depth = spot.latest.depth || 'unknown';
  if (depth === 'unknown') return { depth, trend: 'unsure' };
  return { depth, trend: trendFor(spot.observations || []) };
}

function renderCard(spot, featured) {
  const status = statusLabel(spot);
  const photoIncident = [...spot.matched].find((incident) => incident.photo_id);
  const photo = photoFor(photoIncident);
  const count = storedCount(spot);
  const { depth, trend } = spotGauge(spot);
  const summary = featured
    ? `<div class="featured-gauge">${gauge(depth, trend)}<p><strong>${count}</strong><span>${tr(count === 1 ? 'report' : 'reports', 'laporan')}</span></p></div>${spot.latest ? `<p class="spot-subtitle">${esc(realSummary(spot))}</p>` : `<p class="spot-subtitle">${esc(realSummary(spot))}</p>`}`
    : `<p class="spot-subtitle">${esc(realSummary(spot))}</p>`;
  return `<article class="spot-card${featured ? ' featured' : ''}">
    <div class="spot-media">${media(spot, photo)}<div class="spot-shade"></div>
      <div class="spot-copy">
        <p class="spot-status ${status.tone}">${esc(status.text)}</p>
        <h2><a href="/hotspots/${spot.slug}">${esc(spot.name)}</a></h2>
        ${summary}
        <p class="spot-actions">${cardActions(spot, featured)}</p>
      </div>
      <p class="spot-credit">${esc(credit(spot, photo, photoIncident || spot.latest))}</p>
    </div>
  </article>`;
}

function newsMatches(item, spot) {
  const text = `${item.title || ''} ${item.summary || ''} ${item.places || ''}`.toLowerCase();
  const labels = [spot?.name, spot?.title, spot?.landmark, ...(spot?.aliases || [])]
    .map((value) => String(value || '').toLowerCase())
    .filter((value) => value.length > 3);
  if (labels.some((label) => text.includes(label))) return true;
  return labels.some((label) => label.split(/[^a-z0-9]+/).some((part) => part.length > 3 && text.includes(part)));
}

function newsCard(item) {
  const official = item.kind === 'official';
  const initials = String(item.source || 'N').split(/\s+/).map((word) => word[0]).join('').slice(0, 4).toUpperCase();
  const image = String(item.image_url || '');
  const safeImage = /^https:\/\//.test(image) ? image : '';
  const text = String(item.summary || item.title || '').trim();
  return `<article class="timeline-card news-card">
    <header>
      <span class="news-logo" aria-hidden="true">${esc(initials)}</span>
      <div><strong>${esc(item.source)}</strong><span>${esc(formatTime(item.published_at))} · ${official ? tr('Official post', 'Hantaran rasmi') : tr('News article', 'Artikel berita')}</span></div>
      <span class="news-badge">${official ? tr('Official', 'Rasmi') : tr('News', 'Berita')}</span>
    </header>
    ${text ? `<p class="timeline-note">${esc(text)}</p>` : ''}
    ${safeImage ? `<div class="timeline-media"><img src="${esc(safeImage)}" alt="${esc(item.title || tr('Flood news photo', 'Foto berita banjir'))}" referrerpolicy="no-referrer"></div>` : ''}
    <p class="news-link"><a href="${esc(item.source_url)}" target="_blank" rel="noopener noreferrer">${official ? tr('View original post', 'Lihat hantaran asal') : tr('Read the full article', 'Baca artikel penuh')} ↗</a></p>
  </article>`;
}

const homePageSize = 6;
let visibleHomeCards = homePageSize;

function renderHome(spots, warnings, recentCount) {
  const alertParts = [];
  for (const warning of warnings.slice(0, 2)) {
    const title = language === 'ms' && warning.titleMs ? warning.titleMs : warning.title;
    const until = new Intl.DateTimeFormat(tr('en-MY', 'ms-MY'), { timeZone, hour: 'numeric', minute: '2-digit' }).format(warning.until);
    alertParts.push(`<span><i class="dot amber"></i>MET: ${esc(title.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()))} ${tr('until', 'sehingga')} ${esc(until)}</span>`);
  }
  alertParts.push(`<span><i class="dot teal"></i>${recentCount} ${tr(recentCount === 1 ? 'community report in the last 6 hours' : 'community reports in the last 6 hours', 'laporan komuniti dalam 6 jam lalu')}</span>`);
  document.getElementById('alert-items').innerHTML = alertParts.join('');

  if (!spots.length) {
    document.getElementById('hotspot-home').innerHTML = `<p class="hotspot-loading">${tr('No Shah Alam or Puchong hotspots are listed yet.', 'Belum ada kawasan tumpuan Shah Alam atau Puchong disenaraikan.')}</p>`;
    return;
  }
  const featured = spots.find((spot) => spot.active.length) || spots.find((spot) => spot.matched.some((incident) => incident.photo_id)) || spots[0];
  const rest = spots.filter((spot) => spot.slug !== featured.slug);
  const shown = rest.slice(0, visibleHomeCards);
  const remaining = rest.length - shown.length;
  document.getElementById('hotspot-home').innerHTML = `
    ${renderCard(featured, true)}
    <div class="spot-grid">${shown.map((spot) => renderCard(spot, false)).join('')}</div>
    ${remaining > 0 ? `<div class="show-more"><button type="button" id="show-more-hotspots">${tr('Show more hotspots', 'Tunjukkan lebih banyak kawasan tumpuan')} · ${remaining} ${tr('more', 'lagi')}</button></div>` : ''}`;
}

function observationCard(spot, item) {
  const photo = item.photo_id ? `/api/incident-photos/${encodeURIComponent(item.photo_id)}` : '';
  const note = String(item.note || '').trim();
  const depth = item.kind === 'clear' ? 'receded' : item.depth;
  const trend = item.kind === 'clear' ? 'receded' : item.depth === 'unknown' ? 'unsure' : 'steady';
  return `<article class="timeline-card">
    <header>
      <span class="avatar" aria-hidden="true">?</span>
      <div><strong>${tr('Anonymous', 'Tanpa nama')}</strong><span>${esc(formatTime(item.observed_at))} · ${tr('via', 'melalui')} ${esc(sourceLabel(item.source))}</span></div>
      <div class="timeline-gauge">${gauge(depth, trend)}</div>
    </header>
    <p class="timeline-kind">${esc(item.kind === 'clear' ? tr('Water receded', 'Air surut') : depthName(depth))}</p>
    ${note ? `<p class="timeline-note">${esc(note)}</p>` : ''}
    ${photo ? `<div class="timeline-media"><img src="${esc(photo)}" alt="${esc(tr('Flood report photo', 'Foto laporan banjir'))}"></div>` : `<p class="timeline-nophoto">${tr('No photo was attached to this report.', 'Tiada foto dilampirkan pada laporan ini.')}</p>`}
  </article>`;
}

let spotFilter = 'all';
let spotState = null;

function findSpot(spots, slug) {
  return spots.find((item) => item.slug === slug) || spots.find((item) => item.matched.some((incident) => incident.id === slug)) || null;
}

function renderSpot() {
  const root = document.getElementById('spot-page');
  if (!root || !spotState) return;
  const { spot, observations } = spotState;
  if (!spot) {
    root.innerHTML = `<p class="back-link"><a href="/">‹ ${tr('All hotspots', 'Semua kawasan tumpuan')}</a></p><h1>${tr('Hotspot unavailable', 'Kawasan tumpuan tidak tersedia')}</h1>`;
    return;
  }
  const status = statusLabel(spot);
  const current = spot.active[0];
  const count = observations.length;
  const trend = trendFor(observations);
  const depth = current ? current.depth : (spot.latest?.status === 'cleared' ? 'receded' : (spot.latest ? spot.latest.depth : null));
  const news = (spotState.news || []).filter((item) => newsMatches(item, spot));
  const officialCount = news.length;
  const timeline = [
    ...observations.map((item) => ({ type: 'report', time: item.observed_at, item })),
    ...news.map((item) => ({ type: 'news', time: item.published_at, item })),
  ].sort((a, b) => b.time - a.time);
  const visible = timeline.filter((entry) => spotFilter === 'all' || (spotFilter === 'people' && entry.type === 'report') || (spotFilter === 'official' && entry.type === 'news'));
  const gaugeBlock = !spot.latest
    ? gauge('none', 'none', 'large')
    : depth === 'receded'
      ? gauge('receded', 'receded', 'large')
      : gauge(depth, depth === 'unknown' ? 'unsure' : trend, 'large');

  root.innerHTML = `
    <p class="back-link"><a href="/">‹ ${tr('All hotspots', 'Semua kawasan tumpuan')}</a></p>
    <header class="spot-head">
      <p class="spot-status ${status.tone}">${esc(status.text)}</p>
      <h1>${esc(spot.title)}</h1>
      ${spot.landmark && pair(spot.landmark) !== spot.title ? `<p class="spot-landmark">${esc(pair(spot.landmark))}</p>` : ''}
      <div class="spot-summary">${gaugeBlock}<p><strong>${count}</strong><span>${tr(count === 1 ? 'report' : 'reports', 'laporan')}</span></p></div>
      <p class="spot-links"><a href="/map?view=history&place=${encodeURIComponent(spot.title)}&lat=${spot.lat}&lng=${spot.lng}">${tr('Flood history', 'Sejarah banjir')} ›</a><a href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener noreferrer">${tr("What's being done", 'Tindakan yang diambil')} ›</a></p>
    </header>
    <div class="notify-banner"><span>${tr('Get a Telegram alert for this area.', 'Dapatkan makluman Telegram untuk kawasan ini.')}</span><a class="button primary" href="${notifyHref(spot)}" target="_blank" rel="noopener noreferrer">${tr('Notify me', 'Maklumkan saya')}</a></div>
    <section class="timeline">
      <h2>${tr('Reports · newest first', 'Laporan · terbaharu dahulu')}</h2>
      <div class="timeline-filters" role="tablist">
        <button type="button" data-filter="all" aria-pressed="${spotFilter === 'all'}">${tr('All', 'Semua')} · ${observations.length + officialCount}</button>
        <button type="button" data-filter="people" aria-pressed="${spotFilter === 'people'}">${tr('People', 'Orang ramai')} · ${observations.length}</button>
        <button type="button" data-filter="official" aria-pressed="${spotFilter === 'official'}">${tr('News & official', 'Berita & rasmi')} · ${officialCount}</button>
      </div>
      <div class="timeline-list">
        ${visible.length
            ? visible.map((entry) => entry.type === 'news' ? newsCard(entry.item) : observationCard(spot, entry.item)).join('')
            : `<p class="timeline-empty">${spotFilter === 'official' ? tr('No news or official posts are listed for this spot.', 'Tiada berita atau hantaran rasmi untuk lokasi ini.') : tr('No community reports are stored for this hotspot yet.', 'Belum ada laporan komuniti disimpan untuk kawasan ini.')}</p>`}
      </div>
    </section>
    <p class="spot-footnote">${tr('Reports are shown as anonymous.', 'Laporan dipaparkan tanpa nama.')}</p>`;
}

function applyChrome() {
  document.documentElement.lang = language;
  const toggle = document.getElementById('language-toggle');
  if (toggle) {
    toggle.textContent = tr('BM', 'EN');
    toggle.setAttribute('aria-label', tr('Show Bahasa Melayu', 'Paparkan bahasa Inggeris'));
  }
  const report = document.getElementById('report-button');
  if (report) report.textContent = `+ ${tr('Report flood', 'Lapor banjir')}`;
  document.querySelectorAll('[data-nav="hotspots"]').forEach((link) => { link.textContent = tr('Hotspots', 'Kawasan tumpuan'); });
  document.querySelectorAll('[data-nav="map"]').forEach((link) => { link.textContent = tr('Live map', 'Peta langsung'); });
  const official = document.getElementById('footer-official');
  if (official) official.textContent = tr('Official sources:', 'Sumber rasmi:');
  const mapLink = document.querySelector('.alert-map');
  if (mapLink) mapLink.textContent = tr('Open live map →', 'Buka peta langsung →');
}

async function loadIncidents() {
  const [recent, history] = await Promise.all([
    api('/api/incidents?view=recent').catch(() => ({ incidents: [] })),
    api('/api/incidents?view=history').catch(() => ({ incidents: [] })),
  ]);
  const byId = new Map();
  for (const incident of [...history.incidents, ...recent.incidents]) byId.set(incident.id, incident);
  return { all: [...byId.values()], recentCount: recent.incidents.reduce((sum, incident) => sum + Number(incident.report_count || 0), 0) };
}

async function attachObservations(spots) {
  await Promise.all(spots.map(async (spot) => {
    if (!spot.matched.length) {
      spot.observations = [];
      return;
    }
    const details = await Promise.all(spot.matched.map((incident) => api(`/api/incidents?id=${encodeURIComponent(incident.id)}`).catch(() => null)));
    spot.observations = details.flatMap((detail) => detail?.observations || []).sort((a, b) => b.observed_at - a.observed_at);
  }));
}

async function boot() {
  const params = new URLSearchParams(location.search);
  if (params.get('incident') && location.pathname === '/') {
    location.replace(`/map?incident=${encodeURIComponent(params.get('incident'))}`);
    return;
  }
  applyChrome();
  const [loadedCoverage, official, news] = await Promise.all([
    api('/api/hotspots'),
    api('/api/official-context').catch(() => ({ warnings: [] })),
    api('/api/news').catch(() => ({ items: [] })),
  ]);
  coverage = { hotspots: loadedCoverage.hotspots || [] };
  const { all, recentCount } = await loadIncidents();
  const spots = buildServiceSpots(all, coverage.hotspots).map(withActivity);
  await attachObservations(spots);
  window.__hotspotState = { spots, warnings: official.warnings || [], recentCount, news: news.items || [] };

  const spotRoot = document.getElementById('spot-page');
  if (spotRoot) {
    const spot = findSpot(spots, spotRoot.dataset.slug);
    spotState = { spot, observations: spot?.observations || [], news: news.items || [] };
    renderSpot();
  } else {
    renderHome(spots, official.warnings || [], recentCount);
  }
}

document.getElementById('language-toggle')?.addEventListener('click', () => {
  language = language === 'ms' ? 'en' : 'ms';
  pref('banjir-language', language);
  applyChrome();
  const state = window.__hotspotState;
  if (document.getElementById('spot-page')) renderSpot();
  else if (state) renderHome(state.spots, state.warnings, state.recentCount);
});

document.addEventListener('click', (event) => {
  if (event.target.closest('#show-more-hotspots')) {
    const state = window.__hotspotState;
    if (!state) return;
    visibleHomeCards += homePageSize;
    renderHome(state.spots, state.warnings, state.recentCount);
    const next = document.getElementById('show-more-hotspots');
    if (next) next.focus({ preventScroll: true });
    return;
  }
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  spotFilter = button.dataset.filter;
  renderSpot();
});

boot().catch(() => {
  const target = document.getElementById('hotspot-home') || document.getElementById('spot-page');
  if (target) target.innerHTML = `<p class="hotspot-loading">${tr('Hotspots are temporarily unavailable.', 'Kawasan tumpuan tidak tersedia buat sementara waktu.')} <a href="/map">${tr('Open live map', 'Buka peta langsung')}</a></p>`;
});
