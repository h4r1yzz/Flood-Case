import { isMalaysiaLocation, malaysiaBounds } from './malaysia.mjs';
import { searchLocalPlaces } from './places.mjs';

const $ = (name) => document.getElementById(name);
const dialog = $('dialog');
const params = new URLSearchParams(location.search);
const center = [101.55, 3.04];
const sixHours = 6 * 60 * 60_000;
const timeZone = 'Asia/Kuala_Lumpur';
const sampleStories = {
  'Kuala Lumpur': { depth: 'medium', minutesAgo: 38, reportCount: 4, status: 'active', note: ['Water covering the lane beside Jalan Tun Razak after heavy rain.', 'Air meliputi lorong di tepi Jalan Tun Razak selepas hujan lebat.'] },
  'Kuching, Sarawak': { depth: 'shallow', minutesAgo: 75, reportCount: 2, status: 'active', note: ['Ponding across the junction near the waterfront.', 'Air bertakung di persimpangan berhampiran kawasan tepian air.'] },
  'Kota Kinabalu, Sabah': { depth: 'deep', minutesAgo: 118, reportCount: 3, status: 'active', note: ['Knee-deep water along the coastal road. Cars are turning back.', 'Air paras lutut di sepanjang jalan pantai. Kereta berpatah balik.'] },
  'George Town, Pulau Pinang': { depth: 'medium', minutesAgo: 185, clearedMinutesAgo: 40, reportCount: 2, status: 'cleared', note: ['Floodwater along Lebuh Chulia has receded.', 'Air banjir di sepanjang Lebuh Chulia sudah surut.'] },
  'Johor Bahru, Johor': { depth: 'shallow', minutesAgo: 25, reportCount: 5, status: 'active', note: ['Ankle-deep water at the city-centre junction. The road is still open.', 'Air paras buku lali di persimpangan pusat bandar. Jalan masih dibuka.'] },
};
const iconPaths = {
  waves: '<path d="M2 8c3-3 5 3 8 0s5 3 8 0 3 0 4 1M2 15c3-3 5 3 8 0s5 3 8 0 3 0 4 1"/>',
  pin: '<path d="M20 10c0 5-8 10-8 10S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', minus:'<path d="M5 12h14"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18m0-18a14 14 0 0 0 0 18"/>',
  share:'<path d="M12 15V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  target:'<circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="1"/>',
  check:'<path d="m5 12 4 4L19 6"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8v.01"/>',
  cloud:'<path d="M5 14a4 4 0 1 1 1-7 6 6 0 0 1 11 2 3 3 0 1 1 1 5H5m3 3-1 3m6-3-1 3m6-3-1 3"/>',
  layers:'<path d="m3 9 9-5 9 5-9 5-9-5Zm0 4 9 5 9-5M3 17l9 5 9-5"/>',
};
function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name] ?? ''}</svg>`;
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function pref(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch { return null; }
}
let language = pref('banjir-language') === 'ms' ? 'ms' : 'en';
const tr = (en, ms) => language === 'ms' ? ms : en;
let view = 'recent';
let rows = [];
let selected = null;
let area = null;
let map = null;
let picker = null;
let markers = [];
let status = 'loading';
let official = null;
let session = { photos: false };
let toastTimer;
let retrieval = 0;
let placeMatches = [];

function formatTime(value) {
  return new Intl.DateTimeFormat(tr('en-MY','ms-MY'), { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(value);
}
function relative(value) {
  const min = Math.max(0, Math.floor((Date.now() - value) / 60_000));
  if (min < 1) return tr('Just now','Baru sahaja');
  if (min < 60) return tr(`${min} min ago`,`${min} min lalu`);
  if (min < 1440) return tr(`${Math.floor(min/60)} h ago`,`${Math.floor(min/60)} jam lalu`);
  return formatTime(value);
}
function state(incident) {
  if (incident.status === 'cleared') return 'cleared';
  return Date.now() - incident.observed_at > sixHours ? 'expired' : 'active';
}
function depthLabel(depth) {
  return { shallow: '< 15 cm', medium: '15–49 cm', deep: '≥ 50 cm', unknown: tr('Depth unsure','Kedalaman tidak pasti'), mixed: tr('Depth varies','Kedalaman berbeza') }[depth];
}
function depthMeaning(depth) {
  return {
    shallow: tr('Water below 15 cm. Walking is usually still possible.','Air bawah 15 cm. Biasanya masih boleh berjalan.'),
    medium: tr('Water about 15–49 cm. The road is harder to pass.','Air kira-kira 15–49 cm. Jalan lebih sukar dilalui.'),
    deep: tr('Water 50 cm or deeper. Avoid the area if you can.','Air 50 cm atau lebih. Elakkan kawasan itu jika boleh.'),
    unknown: tr('The reporter was unsure of the depth.','Pelapor tidak pasti tentang kedalaman.'),
    mixed: tr('Reports at this spot gave different depths.','Laporan di lokasi ini memberikan kedalaman berbeza.'),
  }[depth] || '';
}
function sourceLabel(source) {
  return { telegram: 'Telegram', web: tr('Website','Laman web'), whatsapp: 'WhatsApp', threads: 'Threads', partner: tr('Partner','Rakan kongsi') }[source] || tr('Community','Komuniti');
}
function methodLabel(method) {
  if (method === 'gps') return tr('Shared location','Lokasi dikongsi');
  if (method === 'pin') return tr('Map pin','Pin peta');
  return tr('Location method unknown','Kaedah lokasi tidak diketahui');
}
function kindLabel(kind) {
  return kind === 'clear' ? tr('Water receded','Air surut') : tr('Flood report','Laporan banjir');
}
function statusText(row) {
  if (state(row) === 'cleared') return tr('Water was reported receded at this spot.','Air dilaporkan sudah surut di lokasi ini.');
  if (state(row) === 'expired') return tr('This observation is older than 6 hours and is shown as a past report.','Pemerhatian ini lebih lama daripada 6 jam dan dipaparkan sebagai laporan lepas.');
  return tr('Flooding is still reported at this spot.','Banjir masih dilaporkan di lokasi ini.');
}
function usesModalDetail() {
  return matchMedia('(max-width: 760px)').matches || $('map-panel').parentElement.classList.contains('list-only') || $('map-fallback').hidden === false;
}
function noteText(row) {
  if (Array.isArray(row.note)) return tr(row.note[0], row.note[1]);
  return String(row.note || '').trim();
}
function appearance(row) { return state(row) === 'active' ? row.depth : state(row); }
function badge(row) {
  return `<span class="badge ${appearance(row)}">${esc(state(row) === 'cleared' ? tr('Water receded','Air surut') : state(row) === 'expired' ? tr('Past report','Laporan lepas') : depthLabel(row.depth))}</span>`;
}
async function api(path, options) {
  const response = await fetch(path, options);
  let payload;
  try { payload = await response.json(); } catch { throw new Error(tr('The service is unavailable.','Perkhidmatan tidak tersedia.')); }
  if (!response.ok) throw new Error(payload.error || tr('Please try again.','Sila cuba lagi.'));
  return payload;
}
const post = (path, body) => api(path, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });

function setText() {
  document.documentElement.lang = language;
  $('language-toggle').innerHTML = `${icon('globe')} ${tr('BM','EN')}`;
  $('language-toggle').ariaLabel = tr('Show Bahasa Melayu','Paparkan bahasa Inggeris');
  $('report-button').innerHTML = `${icon('plus')} ${tr('Report flood','Lapor banjir')}`;
  document.querySelectorAll('[data-nav="hotspots"]').forEach((link) => { link.textContent = tr('Hotspots','Kawasan tumpuan'); });
  document.querySelectorAll('[data-nav="map"]').forEach((link) => { link.textContent = tr('Live map','Peta langsung'); });
  $('search').placeholder = tr('Search cities and landmarks','Cari bandar dan mercu tanda');
  $('search').ariaLabel = tr('Search a street or landmark','Cari jalan atau mercu tanda');
  $('map-controls').innerHTML = [ ['plus',tr('Zoom in','Zum masuk')],['minus',tr('Zoom out','Zum keluar')],['target',tr('Reset map','Tetapkan semula peta')] ].map(([name,label])=>`<button class="map-control" aria-label="${label}" title="${label}" data-map="${name}">${icon(name)}</button>`).join('');
  $('map-legend').innerHTML = `<span><i class="swatch"></i>${tr('Reported','Dilaporkan')}</span><span><i class="swatch medium"></i>${tr('Medium','Sederhana')}</span><span><i class="swatch deep"></i>${tr('Deeper water','Air lebih dalam')}</span><span><i class="swatch cleared"></i>${tr('Receded','Surut')}</span>`;
  $('footer').innerHTML = `<span>${tr('Community observations · Malaysia time','Pemerhatian komuniti · Waktu Malaysia')}</span>`;
  setMobileLabel();
  renderOfficial();
  render();
}
function setMobileLabel() {
  const listOnly = $('map-panel').parentElement.classList.contains('list-only');
  $('mobile-view').innerHTML = `${icon('layers')} ${listOnly ? tr('Show map','Tunjukkan peta') : tr('Show list only','Tunjukkan senarai sahaja')}`;
}
function renderOfficial() {
  const warning = official?.warnings?.[0];
  const message = warning ? `${esc((language === 'ms' && warning.titleMs) || warning.title)} · ${tr('until','sehingga')} ${esc(formatTime(warning.until))}` : tr('Check current weather and river conditions.','Semak keadaan cuaca dan sungai semasa.');
  $('official').innerHTML = `<div class="source-top">${icon('cloud')} ${tr('Official sources','Sumber rasmi')}</div><div>${message}</div><div class="source-links"><a href="https://www.met.gov.my/" target="_blank" rel="noopener noreferrer">MET Malaysia</a><a href="https://publicinfobanjir.water.gov.my/" target="_blank" rel="noopener noreferrer">Public InfoBanjir</a></div>`;
}
async function loadRows() {
  const generation = ++retrieval;
  try {
    const data = await api(`/api/incidents?view=${view}`);
    if (generation !== retrieval) return;
    let incidents = data.incidents;
    if (!data.incidents.length) {
      const { locations } = await api('/api/simulated-incidents');
      if (generation !== retrieval) return;
      incidents = locations.map(inventSample);
    }
    rows = incidents;
    const previous = selected;
    if (selected) {
      const current = rows.find((row) => row.id === previous.id);
      if (current) selected = { ...current, observations: previous.observations };
      else if ((previous.cleared_at ?? previous.observed_at) >= Date.now() - (view === 'history' ? 30 * 24 * 60 * 60_000 : sixHours)) selected = null;
    }
    status = 'ready';
    if (selected && previous?.id === selected.id && (selected.version !== previous.version || !previous.observations)) refreshSelected();
  } catch {
    if (generation !== retrieval) return;
    status = 'error';
  }
  render();
}
function inventSample(row) {
  const story = sampleStories[row.place] ?? { depth: row.depth || 'unknown', minutesAgo: 45, reportCount: 1, status: 'active', note: ['Standing water reported at this location.', 'Air bertakung dilaporkan di lokasi ini.'] };
  return {
    ...row,
    simulated: true,
    depth: story.depth,
    status: story.status,
    observed_at: Date.now() - story.minutesAgo * 60_000,
    cleared_at: story.clearedMinutesAgo == null ? null : Date.now() - story.clearedMinutesAgo * 60_000,
    report_count: story.reportCount,
    note: story.note,
    source: 'web',
    method: 'pin',
    received_at: Date.now() - story.minutesAgo * 60_000,
    observations: [{
      id: `${row.id}-sample`,
      kind: story.status === 'cleared' ? 'clear' : 'flood',
      depth: story.depth,
      note: story.note,
      method: 'pin',
      source: 'web',
      observed_at: Date.now() - story.minutesAgo * 60_000,
      received_at: Date.now() - story.minutesAgo * 60_000,
      photo_id: null,
    }],
  };
}
function shownRows() {
  return rows.filter((row) => (row.simulated || view === 'history' || (row.cleared_at ?? row.observed_at) >= Date.now() - sixHours) &&
    (!area || Math.hypot(row.lat-area[1],row.lng-area[2]) < 0.014));
}
function render() {
  const visible = shownRows();
  const presenting = rows.some(row => row.simulated);
  $('map-place').textContent = presenting ? tr('Presentation demo','Demo pembentangan') : tr('Nationwide coverage','Liputan seluruh negara');
  $('tabs').innerHTML = [['recent',tr('Recent','Terkini')],['history',tr('History','Sejarah')]].map(([key,label]) => `<button type="button" data-view="${key}" aria-pressed="${view===key}">${label}</button>`).join('');
  $('list-title').textContent = area ? area[0] : view === 'history' ? tr('Report history','Sejarah laporan') : presenting ? tr('Locations','Lokasi') : tr('Recent reports','Laporan terkini');
  $('count').textContent = `${visible.length}`;
  if (status === 'loading') $('reports').innerHTML = `<div class="empty" role="status">${tr('Loading reports…','Memuatkan laporan…')}</div>`;
  else if (status === 'error') $('reports').innerHTML = `<div class="empty"><strong>${tr('Reports are temporarily unavailable','Laporan tidak tersedia buat sementara waktu')}</strong><button class="text-button" id="retry-reports">${tr('Try again','Cuba lagi')}</button></div>`;
  else if (!visible.length) $('reports').innerHTML = `<div class="empty"><strong>${view === 'recent' ? tr('No recent reports in this area','Tiada laporan terkini di kawasan ini') : tr('No reports in the past 30 days','Tiada laporan dalam 30 hari lalu')}</strong><p>${tr('Share a location and the estimated depth if you see flooding.','Kongsi lokasi dan anggaran kedalaman jika anda melihat banjir.')}</p><button class="text-button" id="empty-report">${tr('Report a flooded spot','Lapor lokasi banjir')}</button></div>`;
  else $('reports').innerHTML = visible.map((row) => {
    const note = noteText(row);
    return `<button type="button" data-incident="${esc(row.id)}" class="report-card${selected?.id===row.id?' selected':''}"><span class="card-top">${badge(row)}<span>${esc(relative(row.cleared_at ?? row.observed_at))}</span></span><span class="card-title">${esc(row.place)}</span><span class="card-note">${esc(note || depthMeaning(row.depth))}</span><span class="card-meta">${esc(formatTime(row.cleared_at ?? row.observed_at))} MYT</span><span class="card-sub"><span>${esc([sourceLabel(row.source), row.method ? methodLabel(row.method) : '', row.photo_id ? tr('Photo','Foto') : ''].filter(Boolean).join(' · '))}</span><span>${row.report_count} ${tr(row.report_count === 1 ? 'report' : 'reports','laporan')}</span></span></button>`;
  }).join('');
  syncMarkers(visible);
  renderDetail();
}
function rasterStyle() {
  return {
    version: 8,
    sources: {
      osm: {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
      },
    },
    layers: [{ id: 'osm', type: 'raster', source: 'osm', paint: { 'raster-fade-duration': 0 } }],
  };
}
function mapOptions(element, mapCenter, zoom) {
  return { container:element, style:rasterStyle(), center:mapCenter, zoom, minZoom:3, maxZoom:18,
    maxPitch:0, dragRotate:false, touchPitch:false, attributionControl:{ compact:false } };
}
function resetMap(duration=0) {
  map?.fitBounds(malaysiaBounds, { padding:{ top:40,bottom:42,left:35,right:35 },duration,maxZoom:13.2 });
}
function createMap(element, mapCenter, zoom, onReady, onUnavailable) {
  const instance = new maplibregl.Map(mapOptions(element, mapCenter, zoom));
  let triedFallback = false;
  let timer = setTimeout(useFallback, 3500);

  function ready() {
    clearTimeout(timer);
    instance.off('error', handleError);
    onReady?.(instance);
  }

  function useFallback() {
    if (triedFallback) return;
    triedFallback = true;
    clearTimeout(timer);
    instance.setStyle('https://tiles.openfreemap.org/styles/positron', { diff: false });
    timer = setTimeout(() => onUnavailable?.(), 7000);
  }

  function handleError() {
    if (!triedFallback) useFallback();
    else onUnavailable?.();
  }

  instance.once('load', ready);
  instance.on('error', handleError);
  instance.once('remove', () => clearTimeout(timer));
  return instance;
}
function setupMap() {
  const fallback = $('map-fallback');
  fallback.hidden = false;
  fallback.textContent = tr('Loading map…','Memuatkan peta…');
  try {
    map = createMap($('map'), center, 11, () => {
      fallback.hidden = true;
      syncMarkers(shownRows());
    }, showMapFallback);
    resetMap();
    map.on('resize', () => {
      if (!area && !selected && map.getZoom() < 7 && $('map').clientWidth) resetMap();
    });
  } catch { showMapFallback(); }
}
function showMapFallback() {
  $('map-fallback').hidden = false;
  $('map-fallback').textContent = tr('Map tiles are temporarily unavailable. Check reports in the list.','Peta tidak tersedia buat sementara waktu. Semak laporan dalam senarai.');
}
function syncMarkers(visible) {
  if (!map) return;
  markers.forEach((marker) => marker.remove());
  markers = visible.map((row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `marker ${appearance(row)}${selected?.id===row.id?' selected':''}`;
    button.ariaLabel = row.place;
    button.innerHTML = icon(state(row)==='cleared'?'check':'waves');
    button.addEventListener('click', () => openIncident(row));
    return new maplibregl.Marker({ element:button }).setLngLat([row.lng,row.lat]).addTo(map);
  });
}
async function openIncident(row) {
  selected = row;
  map?.easeTo({ center:[row.lng,row.lat], zoom:Math.max(map.getZoom(),13.5), duration:450 });
  render();
  if (matchMedia('(max-width: 760px)').matches && !$('map-panel').parentElement.classList.contains('list-only')) $('map-panel').scrollIntoView({ block:'nearest' });
  if (usesModalDetail()) showIncidentModal();
  await refreshSelected();
}
function showIncidentModal() {
  if (!selected) return;
  modal(tr('Flood report','Laporan banjir'), detailContents());
}
async function refreshSelected() {
  if (!selected || selected.simulated) return;
  const id = selected.id;
  try {
    const full = await api(`/api/incidents?id=${encodeURIComponent(id)}`);
    if (selected?.id !== id) return;
    selected = full;
    const index = rows.findIndex((row) => row.id === id);
    if (index >= 0) rows[index] = { ...rows[index], ...full };
    render();
    if (usesModalDetail() && dialog.open && $('modal-title')?.textContent === tr('Flood report','Laporan banjir')) showIncidentModal();
  } catch {}
}
function observationItems(row) {
  const items = Array.isArray(row.observations) ? row.observations : [];
  if (!items.length) {
    return `<p class="detail-empty">${row.report_count ? tr('Loading the individual reports…','Memuatkan laporan individu…') : tr('No individual community reports are stored for this entry.','Tiada laporan komuniti individu disimpan untuk entri ini.')}</p>`;
  }
  return `<ol class="observation-list">${items.map((item) => {
    const note = noteText(item);
    const photo = item.photo_id && item.photo_id !== row.photo_id ? `<a href="/api/incident-photos/${encodeURIComponent(item.photo_id)}" target="_blank" rel="noopener noreferrer"><img class="incident-photo" src="/api/incident-photos/${encodeURIComponent(item.photo_id)}" alt="${esc(tr('Flood report photo','Foto laporan banjir'))}"></a>` : item.photo_id ? `<p>${tr('Photo attached','Foto dilampirkan')}</p>` : '';
    const accuracy = item.accuracy == null ? '' : ` · ±${Math.round(item.accuracy)} m`;
    return `<li><strong>${esc(kindLabel(item.kind))}${item.kind === 'clear' ? '' : ` · ${esc(depthLabel(item.depth))}`}</strong><span>${esc(formatTime(item.observed_at))} MYT · ${esc(sourceLabel(item.source))} · ${esc(methodLabel(item.method))}${esc(accuracy)}</span>${note ? `<p>${esc(note)}</p>` : ''}${photo}</li>`;
  }).join('')}</ol>`;
}
function detailContents() {
  const row = selected;
  const note = noteText(row);
  const actions = row.simulated ? '' : `<div class="detail-actions"><button id="share-incident" class="button secondary">${icon('share')} ${tr('Share','Kongsi')}</button><button id="confirm-incident" class="button secondary">${tr('Still flooded','Masih banjir')}</button><button id="clear-incident" class="button secondary">${tr('Water receded','Air surut')}</button></div>`;
  const photo = row.photo_id ? `<a class="photo-link" href="/api/incident-photos/${encodeURIComponent(row.photo_id)}" target="_blank" rel="noopener noreferrer"><img class="incident-photo" src="/api/incident-photos/${encodeURIComponent(row.photo_id)}" alt="${esc(tr('Flood report photo','Foto laporan banjir'))}"></a>` : '';
  const accuracy = row.accuracy == null ? '' : ` · ±${Math.round(row.accuracy)} m`;
  const facts = [
    [tr('Depth','Kedalaman'), `${depthLabel(row.depth)}. ${depthMeaning(row.depth)}`.trim()],
    [tr('Last observed','Kali terakhir dilihat'), `${formatTime(row.observed_at)} MYT · ${relative(row.observed_at)}`],
    row.first_at && row.first_at !== row.observed_at ? [tr('First reported','Mula dilaporkan'), `${formatTime(row.first_at)} MYT`] : null,
    row.received_at ? [tr('Published','Diterbitkan'), `${formatTime(row.received_at)} MYT`] : null,
    row.cleared_at ? [tr('Reported receded','Dilaporkan surut'), `${formatTime(row.cleared_at)} MYT`] : null,
    [tr('Location','Lokasi'), `${Number(row.lat).toFixed(3)}, ${Number(row.lng).toFixed(3)}`],
    [tr('How it was located','Cara lokasi ditetapkan'), `${methodLabel(row.method)}${accuracy}`],
    [tr('Source','Sumber'), sourceLabel(row.source)],
    [tr('Reports','Laporan'), `${row.report_count} ${tr(row.report_count === 1 ? 'community report' : 'community reports','laporan komuniti')}`],
  ].filter(Boolean).map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
  const mapLink = `<p class="detail-map-link"><a href="https://www.openstreetmap.org/?mlat=${encodeURIComponent(row.lat)}&mlon=${encodeURIComponent(row.lng)}#map=16/${encodeURIComponent(row.lat)}/${encodeURIComponent(row.lng)}" target="_blank" rel="noopener noreferrer">${tr('Open this pin on the map','Buka pin ini pada peta')}</a></p>`;
  return `${badge(row)}<h2>${esc(row.place)}</h2><p class="detail-status">${esc(statusText(row))}</p>${photo}${note ? `<p class="detail-note">${esc(note)}</p>` : ''}<dl class="detail-facts">${facts}</dl>${mapLink}${actions}<h3>${tr('Community reports','Laporan komuniti')}</h3>${observationItems(row)}<p class="detail-disclaimer">${tr('These are community observations. Check official sources before travelling.','Ini pemerhatian komuniti. Semak sumber rasmi sebelum bergerak.')}</p>`;
}
function renderDetail() {
  const compact = usesModalDetail();
  $('map-detail').hidden = !selected || compact;
  if (selected && !compact) $('map-detail').innerHTML = `<button class="icon-button" id="close-incident" aria-label="${tr('Close','Tutup')}">${icon('close')}</button>${detailContents()}`;
}
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(()=>$('toast').hidden=true,3300);
}
async function share(id) {
  const link = new URL('/map', location.origin);
  if (id) link.searchParams.set('incident',id);
  try {
    if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title:document.title,url:link.href });
    else { await navigator.clipboard.writeText(link.href); toast(tr('Link copied','Pautan disalin')); }
  } catch (error) {
    if (error.name !== 'AbortError') modal(tr('Share link','Kongsi pautan'), `<div class="field"><input readonly aria-label="Link" value="${esc(link.href)}" onclick="this.select()"></div>`);
  }
}
function modal(title, html) {
  picker?.remove();
  picker = null;
  $('modal-body').innerHTML = `<section class="modal-content"><header class="modal-head"><h2 id="modal-title">${title}</h2><button class="icon-button" type="button" data-close aria-label="${tr('Close','Tutup')}">${icon('close')}</button></header>${html}</section>`;
  dialog.setAttribute('aria-labelledby','modal-title');
  if (!dialog.open) dialog.showModal();
}
function localNow() {
  const local = new Date(Date.now()+8*3600_000);
  return local.toISOString().slice(0,16);
}
function localIso(value) { return Date.parse(`${value}+08:00`); }
function locationLabel(lat,lng) { return `${lat.toFixed(5)}, ${lng.toFixed(5)}`; }

function openReport(kind='flood', incident=null) {
  const receipt = { submissionId:crypto.randomUUID(), attachmentKey:Array.from(crypto.getRandomValues(new Uint8Array(32)), n=>n.toString(16).padStart(2,'0')).join('') };
  let lastPayload = '';
  const initialPlace = incident ? [incident.place,incident.lat,incident.lng] : area;
  let pin = initialPlace ? { lat:initialPlace[1],lng:initialPlace[2],method:'pin',accuracy:null } : null;
  let chosenPlace = initialPlace?.[0] || '';
  let reportMatches = [];
  let lookup = 0;
  const title = kind === 'clear' ? tr('Report receded water','Lapor air surut') : tr('Report a flooded spot','Lapor lokasi banjir');
  modal(title, `<form id="report-form"><p>${tr('Mark where you saw flooding and when you observed it.','Tandakan lokasi dan masa anda melihat banjir.')}</p>
    <div class="field"><label for="place-search">${tr('Flood location','Lokasi banjir')}</label><div class="field-actions"><button class="button secondary" id="use-location" type="button">${icon('target')} ${tr('Use my location','Guna lokasi saya')}</button></div>
    <input id="place-search" type="search" autocomplete="off" placeholder="${tr('Type a town, district, or landmark','Taip bandar, daerah, atau mercu tanda')}" value="${esc(chosenPlace)}">
    <div id="place-matches" class="place-matches" hidden></div>
    <div id="picker" class="picker" aria-label="${tr('Pin location map','Peta lokasi pin')}"></div><small id="pin-status" aria-live="polite"></small></div>
    <div class="field-row"><div class="field"><label for="observed">${tr('Observed time (MYT)','Masa diperhatikan (MYT)')}</label><input id="observed" type="datetime-local" required value="${localNow()}"></div>
    ${kind==='clear'?'':`<div class="field"><label for="depth">${tr('Estimated depth','Anggaran kedalaman')}</label><select id="depth" required><option value="">${tr('Choose a depth','Pilih kedalaman')}</option>${['shallow','medium','deep','unknown'].map((key)=>`<option value="${key}">${depthLabel(key)}</option>`).join('')}</select></div>`}</div>
    ${session.photos ? `<div class="field"><label for="photo">${tr('Photo (optional)','Foto (pilihan)')}</label><input id="photo" type="file" accept="image/*"><small>${tr('Shown with the report on the map.','Dipaparkan bersama laporan pada peta.')}</small></div>` : ''}
    <div class="field"><label for="note">${tr('Note (optional)','Nota (pilihan)')}</label><textarea id="note" maxlength="300" placeholder="${tr('Nearest junction','Persimpangan terdekat')}"></textarea></div>
    <p class="message" id="form-error" role="status" hidden></p><div class="modal-actions"><button class="button secondary" type="button" data-close>${tr('Cancel','Batal')}</button><button class="button primary" id="submit-report">${tr('Submit report','Hantar laporan')}</button></div></form>`);
  let marker = null;
  const showPin = (move=false) => {
    const named = chosenPlace ? `${chosenPlace} · ` : '';
    $('pin-status').textContent = pin ? `${named}${tr('Pin','Pin')} ${locationLabel(pin.lat,pin.lng)}${pin.accuracy !== null ? ` · ±${pin.accuracy} m` : ''}` : tr('Type a place name, or tap the map to drop a pin.','Taip nama tempat, atau ketik peta untuk menetapkan pin.');
    if (pin && picker) {
      if (!marker) {
        marker = new maplibregl.Marker({ color:'#1557d7', draggable:true }).setLngLat([pin.lng,pin.lat]).addTo(picker);
        marker.on('dragend', onDrag);
      }
      marker.setLngLat([pin.lng,pin.lat]);
      if (move) picker.easeTo({ center:[pin.lng,pin.lat], zoom:14, duration:350 });
    }
  };
  const lookupPlace = async () => {
    if (!pin || !$('place-search')) return;
    const token = ++lookup;
    $('pin-status').textContent = tr('Looking up the place name…','Mencari nama tempat…');
    try {
      const found = await api(`/api/place?lat=${encodeURIComponent(pin.lat)}&lng=${encodeURIComponent(pin.lng)}&lang=${language}`);
      if (token !== lookup || !$('place-search')) return;
      if (found.place) {
        chosenPlace = found.place;
        $('place-search').value = found.place;
      }
    } catch {}
    showPin();
  };
  const setPin = (next, { name = '', move = true } = {}) => {
    pin = next;
    if (name) {
      chosenPlace = name;
      if ($('place-search')) $('place-search').value = name;
      $('place-matches').hidden = true;
      showPin(move);
      return;
    }
    showPin(move);
    lookupPlace();
  };
  function onDrag() { const point = marker.getLngLat(); setPin({ lat:point.lat,lng:point.lng,method:'pin',accuracy:null }, { move:false }); }
  const drawReportMatches = () => {
    $('place-matches').hidden = !$('place-search').value.trim();
    $('place-matches').innerHTML = reportMatches.length ? reportMatches.map((entry,i)=>`<button type="button" data-report-place="${i}">${esc(entry.name)}</button>`).join('') : `<div class="empty">${tr('No matching place. You can still drop a pin.','Tiada tempat sepadan. Anda masih boleh meletakkan pin.')}</div>`;
  };
  try {
    picker = createMap($('picker'), pin ? [pin.lng,pin.lat] : center, pin ? 13 : 11);
    if (!pin) picker.fitBounds(malaysiaBounds, { padding: 12, duration: 0 });
    picker.on('click',(event)=>setPin({ lat:event.lngLat.lat,lng:event.lngLat.lng,method:'pin',accuracy:null }));
  } catch { $('picker').hidden = true; }
  showPin();
  if (pin && !chosenPlace) lookupPlace();
  $('place-search').oninput = async () => {
    const query = $('place-search').value.trim();
    chosenPlace = query;
    reportMatches = query ? searchLocalPlaces(query) : [];
    if (!query) { $('place-matches').hidden = true; return; }
    drawReportMatches();
    if (query.length < 2) return;
    try {
      const remote = await api(`/api/places?q=${encodeURIComponent(query)}`);
      if ($('place-search')?.value.trim() !== query) return;
      for (const place of remote.places) {
        if (!reportMatches.some((entry) => entry.name === place.name)) reportMatches.push(place);
      }
      reportMatches = reportMatches.slice(0, 12);
      drawReportMatches();
    } catch {}
  };
  $('place-matches').onclick = (event) => {
    const button = event.target.closest('button');
    if (!button || button.dataset.reportPlace === undefined) return;
    const place = reportMatches[Number(button.dataset.reportPlace)];
    if (place) setPin({ lat:place.lat,lng:place.lng,method:'pin',accuracy:null }, { name:place.name });
  };
  $('use-location').onclick = () => {
    if (!navigator.geolocation) return toast(tr('Search a place or drop a pin.','Cari tempat atau letakkan pin.'));
    $('use-location').disabled = true;
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!$('use-location')) return;
      $('use-location').disabled = false;
      if (!isMalaysiaLocation(coords.latitude,coords.longitude)) return toast(tr('You are outside Malaysia. Drop a pin for the flood location.','Anda berada di luar Malaysia. Letakkan pin di lokasi banjir.'));
      setPin({ lat:coords.latitude,lng:coords.longitude,method:'gps',accuracy:Math.round(coords.accuracy) });
    }, () => {
      if (!$('use-location')) return;
      $('use-location').disabled = false;
      toast(tr('Location unavailable. Search a place or drop a pin.','Lokasi tidak tersedia. Cari tempat atau letakkan pin.'));
    }, { enableHighAccuracy:true, timeout:6500 });
  };
  $('report-form').onsubmit = async (event) => {
    event.preventDefault();
    const message = $('form-error');
    const button = $('submit-report');
    message.hidden = true;
    if (!pin || !isMalaysiaLocation(pin.lat,pin.lng)) {
      message.textContent = tr('Place the pin within Malaysia.','Letakkan pin dalam Malaysia.'); message.hidden = false; return;
    }
    const landmark = $('place-search').value.trim() || chosenPlace || '';
    const values = { ...pin, kind, depth:$('depth')?.value || 'unknown', place:landmark, observedAt:localIso($('observed').value), note:$('note').value, incidentId:incident?.id, source:params.get('source') };
    if (lastPayload && lastPayload !== JSON.stringify(values)) receipt.submissionId = crypto.randomUUID();
    lastPayload = JSON.stringify(values);
    button.disabled = true;
    const file = $('photo')?.files[0];
    try {
      const saved = await post('/api/reports', { ...values,...receipt, photoExpected: Boolean(file) });
      let photoFailed = false;
      if (file) {
        try { await uploadPhoto(file,saved.receipt,receipt.attachmentKey); }
        catch { photoFailed = true; }
      }
      await loadRows();
      showReceipt(saved.receipt, photoFailed ? file : null, receipt.attachmentKey, {
        kind: values.kind,
        place: values.place,
        depth: values.depth,
        observedAt: values.observedAt,
        note: values.note,
        photo: Boolean(file) && !photoFailed,
      });
    } catch (error) { message.textContent = error.message; message.hidden = false; }
    finally { button.disabled = false; }
  };
}
async function uploadPhoto(file, receipt, key) {
  if (file.size > 20*1024*1024) throw new Error('Photo too large');
  const image = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1,1400/Math.max(image.width,image.height));
  canvas.width = Math.max(1,Math.round(image.width*ratio));
  canvas.height = Math.max(1,Math.round(image.height*ratio));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const jpeg = await new Promise((resolve)=>canvas.toBlob(resolve,'image/jpeg',.8));
  if (!jpeg) throw new Error('Unable to read photo');
  await api(`/api/reports/${receipt}/attachment`, { method:'POST', headers:{ 'x-attachment-key':key, 'Content-Type':'image/jpeg' }, body:jpeg });
}
function showReceipt(receipt, failedFile, key, summary = {}) {
  dialog.classList.add('receipt-modal');
  const clear = summary.kind === 'clear';
  const facts = [
    [tr('Place','Tempat'), summary.place || tr('Pinned location','Lokasi pin')],
    clear ? null : [tr('Depth','Kedalaman'), depthLabel(summary.depth) || depthLabel('unknown')],
    [tr('Observed','Diperhatikan'), `${formatTime(summary.observedAt || Date.now())} MYT`],
    summary.note?.trim() ? [tr('Note','Nota'), summary.note.trim()] : null,
    [tr('Photo','Foto'), summary.photo ? tr('Attached','Dilampirkan') : tr('None','Tiada')],
  ].filter(Boolean).map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('');
  modal(clear ? tr('Water receded reported','Air surut dilaporkan') : tr('Report published','Laporan diterbitkan'), `<div class="receipt"><div class="receipt-icon">${icon('check')}</div><p class="receipt-lead">${clear ? tr('This spot is now marked as receded.','Lokasi ini kini ditanda sebagai surut.') : tr('Your observation is now on the map.','Pemerhatian anda kini ada pada peta.')}</p><dl class="receipt-summary">${facts}</dl><div class="receipt-ref"><span>${tr('Reference','Rujukan')}</span><code>${esc(receipt.slice(0,8).toUpperCase())}</code><button class="text-button" type="button" id="copy-receipt" data-receipt="${esc(receipt)}">${tr('Copy','Salin')}</button></div>${failedFile?`<p class="message" id="attachment-status">${tr('The photo could not be uploaded. Your report was saved.','Foto tidak dapat dimuat naik. Laporan anda disimpan.')}</p><button class="button secondary" id="retry-photo">${tr('Retry photo','Cuba muat naik foto lagi')}</button>`:''}<div class="modal-actions"><button class="button primary" data-close>${tr('Done','Selesai')}</button></div></div>`);
  if (failedFile) $('retry-photo').onclick = async (event) => {
    event.target.disabled = true;
    try { await uploadPhoto(failedFile,receipt,key); showReceipt(receipt,null,key,{ ...summary, photo:true }); }
    catch { $('attachment-status').textContent = tr('The photo is still unavailable.','Foto masih tidak tersedia.'); event.target.disabled = false; }
  };
}

document.querySelectorAll('[data-icon]').forEach((item)=>item.innerHTML=icon(item.dataset.icon));
$('language-toggle').onclick = () => { language = tr('ms','en'); pref('banjir-language',language); setText(); };
$('report-button').onclick = () => openReport();
$('mobile-view').onclick = () => { $('map-panel').parentElement.classList.toggle('list-only'); setMobileLabel(); map?.resize(); };
$('search').oninput = async () => {
  const query = $('search').value.trim();
  placeMatches = query ? searchLocalPlaces(query) : [];
  $('suggestions').hidden = !query;
  const draw = () => { $('suggestions').innerHTML = placeMatches.length ? placeMatches.map((entry,i)=>`<button type="button" data-place="${i}">${esc(entry.name)}</button>`).join('') : `<div class="empty">${tr('No matching landmark. You can still drop a pin.','Tiada mercu tanda sepadan. Anda masih boleh meletakkan pin.')}</div>`; };
  draw();
  if (!query && area) { area=null; selected=null; resetMap(300); render(); }
  if (query.length < 3) return;
  try {
    const remote = await api(`/api/places?q=${encodeURIComponent(query)}`);
    if ($('search').value.trim() !== query) return;
    for (const place of remote.places) {
      if (!placeMatches.some((entry) => entry.name === place.name)) placeMatches.push(place);
    }
    placeMatches = placeMatches.slice(0, 12);
    draw();
  } catch {}
};
$('search').onkeydown = (e) => {
  if (e.key==='Enter') { e.preventDefault(); $('suggestions').querySelector('button')?.click(); }
  if (e.key==='Escape') $('suggestions').hidden = true;
  if (e.key==='ArrowDown') $('suggestions').querySelector('button')?.focus();
};
dialog.addEventListener('close',()=>{ picker?.remove(); picker=null; dialog.classList.remove('receipt-modal'); });
document.addEventListener('click',(event)=>{
  const button = event.target.closest('button');
  if (!event.target.closest('.search,.suggestions')) $('suggestions').hidden=true;
  if (!button) return;
  if (button.hasAttribute('data-close')) return dialog.close();
  if (button.dataset.place !== undefined) {
    const place = placeMatches[Number(button.dataset.place)];
    if (!place) return;
    area = [place.name, place.lat, place.lng]; $('search').value = place.name; $('suggestions').hidden = true;
    map?.easeTo({center:[place.lng, place.lat], zoom:14, duration:400}); selected=null; render(); return;
  }
  if (button.dataset.view) { view=button.dataset.view; selected=null; status='loading'; render(); loadRows(); return; }
  if (button.dataset.incident) {
    const row=rows.find((item)=>item.id===button.dataset.incident);
    if (row) openIncident(row);
    return;
  }
  if (button.dataset.map==='plus') map?.zoomIn();
  if (button.dataset.map==='minus') map?.zoomOut();
  if (button.dataset.map==='target') { area=null; selected=null; $('search').value=''; resetMap(350); render(); }
  if (button.id==='retry-reports') loadRows();
  if (button.id==='empty-report') openReport();
  if (button.id==='close-incident') { selected=null; render(); }
  if (button.id==='share-incident' && selected) share(selected.id);
  if (button.id==='confirm-incident' && selected) openReport('flood',selected);
  if (button.id==='clear-incident' && selected) openReport('clear',selected);
  if (button.id==='copy-receipt' && button.dataset.receipt) {
    const value = button.dataset.receipt;
    const copied = () => toast(tr('Reference copied','Rujukan disalin'));
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(value).then(copied).catch(() => {
      const field = document.createElement('textarea');
      field.value = value;
      document.body.append(field);
      field.select();
      document.execCommand('copy') ? copied() : toast(tr('Could not copy the reference.','Tidak dapat menyalin rujukan.'));
      field.remove();
    });
    else toast(tr('Could not copy the reference.','Tidak dapat menyalin rujukan.'));
  }
});
async function startMap() {
  setText();
  setupMap();
  const first = loadRows();
  await first;
  return first;
}
const first = startMap().catch(() => {
  status = 'error';
  setText();
  setupMap();
});
first.then(async () => {
  if (params.get('view') === 'history' && view !== 'history') {
    view = 'history';
    selected = null;
    status = 'loading';
    render();
    await loadRows();
  }
  const place = params.get('place');
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  if (place) {
    $('search').value = place;
    if (Number.isFinite(lat) && Number.isFinite(lng) && params.has('lat') && params.has('lng')) {
      area = [place, lat, lng];
      map?.easeTo({ center: [lng, lat], zoom: 14, duration: 400 });
      render();
    }
  }
  if (params.get('report') === '1') {
    const hotspotPlace = place || '';
    openReport('flood', hotspotPlace && Number.isFinite(lat) && Number.isFinite(lng) && params.has('lat') ? { place: hotspotPlace, lat, lng } : null);
  }
  const id = params.get('incident');
  if (!id) return;
  try {
    const row=rows.find((item)=>item.id===id) || await api(`/api/incidents?id=${encodeURIComponent(id)}`);
    if (row) openIncident(row); else toast(tr('Report unavailable.','Laporan tidak tersedia.'));
  } catch { toast(tr('Report unavailable.','Laporan tidak tersedia.')); }
});
api('/api/official-context').then((data)=>{ official=data; renderOfficial(); }).catch(()=>{});
api('/api/session').then((data)=>{ session=data; setText(); }).catch(()=>{});
setInterval(() => { if (!document.hidden) loadRows(); }, 45_000);
