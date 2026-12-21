const sixHours = 6 * 60 * 60_000;
const timeZone = 'Asia/Kuala_Lumpur';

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
function clock(value) {
  return new Intl.DateTimeFormat(tr('en-MY', 'ms-MY'), { timeZone, hour: 'numeric', minute: '2-digit' }).format(value);
}
function relative(value) {
  const min = Math.max(0, Math.floor((Date.now() - value) / 60_000));
  if (min < 1) return tr('Just now', 'Baru sahaja');
  if (min < 60) return tr(`${min} min ago`, `${min} min lalu`);
  if (min < 1440) return tr(`${Math.floor(min / 60)} h ago`, `${Math.floor(min / 60)} jam lalu`);
  return formatTime(value);
}

function distanceKm(aLat, aLng, bLat, bLng) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function isRecent(incident) {
  return Date.now() - (incident.cleared_at ?? incident.observed_at) <= sixHours;
}

function spotsFromIncidents(incidents) {
  return incidents
    .filter((incident) => Number(incident.report_count || 0) > 0)
    .sort((a, b) => (b.cleared_at ?? b.observed_at) - (a.cleared_at ?? a.observed_at))
    .map((incident) => {
      const recent = isRecent(incident) ? [incident] : [];
      return {
        slug: incident.id,
        name: incident.place,
        title: incident.place,
        landmark: '',
        aliases: [],
        lat: incident.lat,
        lng: incident.lng,
        scene: 'report',
        matched: [incident],
        recent,
        active: recent.filter((item) => item.status !== 'cleared'),
        latest: incident,
      };
    });
}

function statusLabel(spot) {
  const current = spot.active[0];
  if (current) return { text: tr(`Flooded now · ${relative(current.observed_at)}`, `Banjir sekarang · ${relative(current.observed_at)}`), tone: 'flooded' };
  const cleared = spot.recent.find((incident) => incident.status === 'cleared');
  if (cleared) return { text: tr(`Water receded · ${relative(cleared.cleared_at ?? cleared.observed_at)}`, `Air surut · ${relative(cleared.cleared_at ?? cleared.observed_at)}`), tone: 'clear' };
  if (spot.latest?.status === 'cleared') return { text: tr(`Water receded · ${formatTime(spot.latest.cleared_at ?? spot.latest.observed_at)}`, `Air surut · ${formatTime(spot.latest.cleared_at ?? spot.latest.observed_at)}`), tone: 'clear' };
  if (spot.latest) return { text: tr(`Past report · ${formatTime(spot.latest.observed_at)}`, `Laporan lepas · ${formatTime(spot.latest.observed_at)}`), tone: 'past' };
  return { text: tr('No reports now', 'Tiada laporan sekarang'), tone: 'clear' };
}

function storedCount(spot) {
  return spot.matched.reduce((sum, incident) => sum + Number(incident.report_count || 0), 0);
}

function realSummary(spot) {
  const incident = spot.latest;
  if (!incident) return tr('No community reports stored', 'Tiada laporan komuniti disimpan');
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
  }[depth] || tr('Depth unsure', 'Kedalaman tidak pasti');
}

function sourceLabel(source) {
  return { telegram: 'Telegram', web: tr('Website', 'Laman web'), whatsapp: 'WhatsApp', threads: 'Threads', partner: tr('Partner', 'Rakan kongsi') }[source] || tr('Community', 'Komuniti');
}

function rain() {
  let lines = '';
  for (let i = 0; i < 46; i += 1) {
    const x = (i * 47) % 800;
    const y = (i * 83) % 430;
    lines += `<line x1="${x}" y1="${y}" x2="${x - 14}" y2="${y + 38}" />`;
  }
  return `<g class="scene-rain">${lines}</g>`;
}

function buildings(scene) {
  if (scene === 'ampang') {
    return `<rect x="40" y="120" width="150" height="260" fill="#14242c"/><rect x="220" y="80" width="120" height="300" fill="#182b34"/><rect x="560" y="100" width="170" height="280" fill="#15262e"/>
      ${[[70, 150], [110, 150], [70, 200], [250, 120], [290, 170], [600, 140], [650, 190], [690, 140]].map(([x, y]) => `<rect x="${x}" y="${y}" width="12" height="16" fill="#e2c56a" opacity=".7"/>`).join('')}`;
  }
  if (scene === 'langat' || scene === 'puteri') {
    return `<circle cx="120" cy="150" r="70" fill="#1b3530"/><circle cx="650" cy="130" r="85" fill="#19342f"/><circle cx="700" cy="230" r="55" fill="#17302b"/>
      <rect x="180" y="190" width="110" height="150" fill="#24343a"/><rect x="310" y="160" width="140" height="180" fill="#1f3036"/><rect x="470" y="200" width="120" height="140" fill="#26373d"/>`;
  }
  return `<rect x="30" y="150" width="150" height="210" fill="#22343b"/><rect x="200" y="120" width="130" height="240" fill="#1c2e35"/><rect x="350" y="170" width="160" height="190" fill="#24363d"/><rect x="530" y="130" width="120" height="230" fill="#1e3037"/><rect x="670" y="180" width="110" height="180" fill="#26383f"/>
    <rect x="220" y="150" width="18" height="28" fill="#0e1b20"/><rect x="270" y="150" width="18" height="28" fill="#0e1b20"/><rect x="380" y="200" width="20" height="30" fill="#0e1b20"/><rect x="560" y="165" width="18" height="26" fill="#0e1b20"/>`;
}

function car(x, y, color, scale = 1) {
  return `<g transform="translate(${x} ${y}) scale(${scale})"><path d="M8 28h112c4 0 8-3 8-8l-6-10c-2-3-5-4-8-4H96L82 0H40L26 6H14c-4 0-7 2-8 6l-4 10c-1 3 1 6 6 6Z" fill="${color}"/><circle cx="32" cy="29" r="9" fill="#17252b" stroke="#d5e4e6" stroke-width="2"/><circle cx="96" cy="29" r="9" fill="#17252b" stroke="#d5e4e6" stroke-width="2"/></g>`;
}

function sceneArt(scene, variant = 0) {
  const cars = {
    puteri: '',
    icity: car(150, 330, '#3f8f4a', 1.1) + car(520, 345, '#5b4b86', 0.9),
    klang: car(430, 335, '#6f8fb5', 1) + car(560, 340, '#b06a55', 1),
    srimuda: car(120, 320, '#8aa35a', 1.2) + car(210, 350, '#7f9a55', 0.9),
    ampang: car(180, 335, '#c07a58', 1) + car(390, 345, '#4f9aa0', 1),
    langat: '',
  }[scene] || '';
  const shift = variant * 40;
  return `<svg class="scene" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky-${scene}-${variant}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10232c"/><stop offset="1" stop-color="#31464b"/></linearGradient>
      <linearGradient id="water-${scene}-${variant}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d6248"/><stop offset="1" stop-color="#3f3a2c"/></linearGradient>
    </defs>
    <rect width="800" height="450" fill="url(#sky-${scene}-${variant})"/>
    <g transform="translate(${shift} 0)">${buildings(scene)}</g>
    <rect y="300" width="800" height="150" fill="url(#water-${scene}-${variant})"/>
    <path d="M0 330h800M0 365h800M0 400h800" stroke="#8b7d5e" stroke-opacity=".25" stroke-width="2"/>
    ${cars}
    ${rain()}
  </svg>`;
}

function gauge(depth, trend, size = 'small') {
  const level = { shallow: 18, medium: 34, deep: 52, mixed: 34, unknown: 14 }[depth] ?? 0;
  const badge = trend === 'rising'
    ? '<circle cx="150" cy="28" r="16" fill="#e2443b"/><path d="M150 36V20m-6 6 6-6 6 6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>'
    : trend === 'down'
      ? '<circle cx="150" cy="28" r="16" fill="#1f9d6a"/><path d="M150 20v16m-6-6 6 6 6-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>'
      : trend === 'unsure'
        ? '<circle cx="150" cy="28" r="16" fill="#c4841d"/><text x="150" y="34" text-anchor="middle" fill="#fff" font-size="18" font-weight="700">?</text>'
        : trend === 'receded'
          ? '<circle cx="150" cy="28" r="16" fill="#1f9d6a"/><path d="m142 28 6 6 11-12" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>'
          : '<circle cx="150" cy="28" r="16" fill="#7d8b90"/><path d="M143 28h14" stroke="#fff" stroke-width="3" stroke-linecap="round"/>';
  const water = level ? `<rect x="38" y="${112 - level}" width="128" height="${level}" fill="#3d9fd0" opacity="${depth === 'unknown' ? '.35' : '.9'}"/>` : '';
  return `<svg class="gauge gauge-${size}" viewBox="0 0 190 130" role="img" aria-label="${esc(depth === 'none' ? tr('No reports', 'Tiada laporan') : depthName(depth))}">
    ${water}
    <path d="M38 ${112 - (level || 0)}h128" stroke="#8fd3f2" stroke-width="2" stroke-dasharray="5 4"/>
    <g stroke="#f4f7f8" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="68" cy="42" r="8"/><path d="M68 50v34M68 84l-12 28M68 84l12 28M68 60 54 74M68 60l14 12"/>
      <path d="M100 90h62c3 0 5-2 5-5l-4-8c-1-2-3-3-5-3h-8l-9-12h-24l-8 12h-8c-3 0-4 2-4 5v6c0 3 1 5 3 5Z"/>
      <circle cx="114" cy="91" r="6"/><circle cx="150" cy="91" r="6"/>
    </g>
    ${depth === 'receded' ? '' : ''}
    ${badge}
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
  return `<a href="${detail}">${tr('Details', 'Butiran')} ›</a><a href="${map}">${tr('See on map', 'Lihat pada peta')} ›</a>`;
}

function media(spot, photo, variant = 0) {
  if (photo) return `<img class="spot-photo" src="${esc(photo)}" alt="${esc(tr(`Flood photo from ${spot.title}`, `Foto banjir dari ${spot.title}`))}">`;
  return '<div class="no-photo" aria-hidden="true"></div>';
}

function credit(spot, photo, incident) {
  if (photo && incident) return tr(`${formatTime(incident.observed_at)} · community photo`, `${formatTime(incident.observed_at)} · foto komuniti`);
  if (incident) return tr(`${formatTime(incident.observed_at)} · no photo attached`, `${formatTime(incident.observed_at)} · tiada foto dilampirkan`);
  return tr('No photo', 'Tiada foto');
}

function renderCard(spot, featured) {
  const status = statusLabel(spot);
  const photoIncident = [...spot.matched].find((incident) => incident.photo_id);
  const photo = photoFor(photoIncident);
  const count = storedCount(spot);
  const current = spot.latest;
  const depth = current?.status === 'cleared' ? 'receded' : current?.depth || 'unknown';
  const summary = featured
    ? `<div class="featured-gauge">${depth === 'receded' ? gauge('shallow', 'receded') : gauge(depth, depth === 'unknown' ? 'unsure' : 'steady')}<p><strong>${count}</strong><span>${tr(count === 1 ? 'report' : 'reports', 'laporan')}</span></p></div><p class="spot-subtitle">${esc(realSummary(spot))}</p>`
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
    document.getElementById('hotspot-home').innerHTML = `<p class="hotspot-loading">${tr('No community reports are stored yet.', 'Belum ada laporan komuniti disimpan.')}</p>`;
    return;
  }
  const withPhoto = spots.find((spot) => spot.matched.some((incident) => incident.photo_id));
  const featured = spots.find((spot) => spot.active.length) || withPhoto || spots[0];
  const rest = spots.filter((spot) => spot.slug !== featured.slug);
  document.getElementById('hotspot-home').innerHTML = `
    ${renderCard(featured, true)}
    <div class="spot-grid">${rest.map((spot) => renderCard(spot, false)).join('')}</div>`;
}

function observationCard(spot, item, index) {
  const photo = item.photo_id ? `/api/incident-photos/${encodeURIComponent(item.photo_id)}` : '';
  const note = String(item.note || '').trim();
  const depth = item.kind === 'clear' ? 'receded' : item.depth;
  return `<article class="timeline-card">
    <header>
      <span class="avatar" aria-hidden="true">?</span>
      <div><strong>${tr('Anonymous', 'Tanpa nama')}</strong><span>${esc(formatTime(item.observed_at))} · ${tr('via', 'melalui')} ${esc(sourceLabel(item.source))}</span></div>
      <div class="timeline-gauge">${item.kind === 'clear' ? gauge('shallow', 'receded') : gauge(item.depth, item.depth === 'unknown' ? 'unsure' : 'steady')}</div>
    </header>
    <p class="timeline-kind">${esc(item.kind === 'clear' ? tr('Water receded', 'Air surut') : depthName(depth))}</p>
    ${note ? `<p class="timeline-note">${esc(note)}</p>` : ''}
    ${photo ? `<div class="timeline-media"><img src="${esc(photo)}" alt="${esc(tr('Flood report photo', 'Foto laporan banjir'))}"></div>` : `<p class="timeline-nophoto">${tr('No photo was attached to this report.', 'Tiada foto dilampirkan pada laporan ini.')}</p>`}
  </article>`;
}

let spotFilter = 'all';
let spotState = null;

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
  const depth = current ? current.depth : (spot.latest?.status === 'cleared' ? 'receded' : null);
  const visible = observations.filter((item) => spotFilter === 'all' || spotFilter === 'people');
  const officialCount = 0;
  const gaugeBlock = depth === 'receded'
    ? gauge('shallow', 'receded', 'large')
    : depth
      ? gauge(depth, depth === 'unknown' ? 'unsure' : trend, 'large')
      : gauge('none', 'none', 'large');

  root.innerHTML = `
    <p class="back-link"><a href="/">‹ ${tr('All hotspots', 'Semua kawasan tumpuan')}</a></p>
    <header class="spot-head">
      <p class="spot-status ${status.tone}">${esc(status.text)}</p>
      <h1>${esc(spot.title)}</h1>
      ${pair(spot.landmark) !== spot.title ? `<p class="spot-landmark">${esc(pair(spot.landmark))}</p>` : ''}
      <div class="spot-summary">${gaugeBlock}<p><strong>${count}</strong><span>${tr(count === 1 ? 'report' : 'reports', 'laporan')}</span></p></div>
      <p class="spot-links"><a href="/map?view=history&place=${encodeURIComponent(spot.title)}">${tr('Flood history', 'Sejarah banjir')} ›</a><a href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener noreferrer">${tr("What's being done", 'Tindakan yang diambil')} ›</a></p>
    </header>
    <div class="notify-banner"><span>${tr('Follow flood reports on Telegram.', 'Ikuti laporan banjir di Telegram.')}</span><a class="button primary" href="https://t.me/BanjirShahAlamBot" target="_blank" rel="noopener noreferrer">${tr('Open Telegram', 'Buka Telegram')}</a></div>
    <section class="timeline">
      <h2>${tr('Reports · newest first', 'Laporan · terbaharu dahulu')}</h2>
      <div class="timeline-filters" role="tablist">
        <button type="button" data-filter="all" aria-pressed="${spotFilter === 'all'}">${tr('All', 'Semua')} · ${observations.length + officialCount}</button>
        <button type="button" data-filter="people" aria-pressed="${spotFilter === 'people'}">${tr('People', 'Orang ramai')} · ${observations.length}</button>
        <button type="button" data-filter="official" aria-pressed="${spotFilter === 'official'}">${tr('News & official', 'Berita & rasmi')} · ${officialCount}</button>
      </div>
      <div class="timeline-list">
        ${spotFilter === 'official'
          ? `<p class="timeline-empty">${tr('No news or official posts with a photo or video are listed for this spot.', 'Tiada berita atau hantaran rasmi dengan foto atau video untuk lokasi ini.')}</p>`
          : visible.length
            ? visible.map((item, index) => observationCard(spot, item, index)).join('')
            : `<p class="timeline-empty">${tr('No community reports are stored for this hotspot yet.', 'Belum ada laporan komuniti disimpan untuk kawasan ini.')}</p>`}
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

async function boot() {
  const params = new URLSearchParams(location.search);
  if (params.get('incident') && location.pathname === '/') {
    location.replace(`/map?incident=${encodeURIComponent(params.get('incident'))}`);
    return;
  }
  applyChrome();
  const [{ all, recentCount }, official] = await Promise.all([
    loadIncidents(),
    api('/api/official-context').catch(() => ({ warnings: [] })),
  ]);
  const spots = spotsFromIncidents(all);
  window.__hotspotState = { spots, warnings: official.warnings || [], recentCount };

  const spotRoot = document.getElementById('spot-page');
  if (spotRoot) {
    const spot = spots.find((item) => item.slug === spotRoot.dataset.slug) || null;
    let observations = [];
    if (spot) {
      const details = await Promise.all(spot.matched.map((incident) => api(`/api/incidents?id=${encodeURIComponent(incident.id)}`).catch(() => null)));
      observations = details.flatMap((detail) => detail?.observations || []).sort((a, b) => b.observed_at - a.observed_at);
    }
    spotState = { spot, observations };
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
  const button = event.target.closest('[data-filter]');
  if (!button) return;
  spotFilter = button.dataset.filter;
  renderSpot();
});

boot().catch(() => {
  const target = document.getElementById('hotspot-home') || document.getElementById('spot-page');
  if (target) target.innerHTML = `<p class="hotspot-loading">${tr('Hotspots are temporarily unavailable.', 'Kawasan tumpuan tidak tersedia buat sementara waktu.')} <a href="/map">${tr('Open live map', 'Buka peta langsung')}</a></p>`;
});
