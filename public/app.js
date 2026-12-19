import { isMalaysiaLocation, malaysiaBounds } from './malaysia.mjs';

const $ = (name) => document.getElementById(name);
const dialog = $('dialog');
const params = new URLSearchParams(location.search);
const center = [109.6, 4.3];
const sixHours = 6 * 60 * 60_000;
const timeZone = 'Asia/Kuala_Lumpur';
const sampleStories = {
  'Kuala Lumpur': { depth: 'medium', minutesAgo: 38, reportCount: 4, status: 'active', note: ['Water covering the lane beside Jalan Tun Razak after heavy rain.', 'Air meliputi lorong di tepi Jalan Tun Razak selepas hujan lebat.'] },
  'Kuching, Sarawak': { depth: 'shallow', minutesAgo: 75, reportCount: 2, status: 'active', note: ['Ponding across the junction near the waterfront.', 'Air bertakung di persimpangan berhampiran kawasan tepian air.'] },
  'Kota Kinabalu, Sabah': { depth: 'deep', minutesAgo: 118, reportCount: 3, status: 'active', note: ['Knee-deep water along the coastal road. Cars are turning back.', 'Air paras lutut di sepanjang jalan pantai. Kereta berpatah balik.'] },
  'George Town, Pulau Pinang': { depth: 'medium', minutesAgo: 185, clearedMinutesAgo: 40, reportCount: 2, status: 'cleared', note: ['Floodwater along Lebuh Chulia has receded.', 'Air banjir di sepanjang Lebuh Chulia sudah surut.'] },
  'Johor Bahru, Johor': { depth: 'shallow', minutesAgo: 25, reportCount: 5, status: 'active', note: ['Ankle-deep water at the city-centre junction. The road is still open.', 'Air paras buku lali di persimpangan pusat bandar. Jalan masih dibuka.'] },
};
const places = [
  ['Kuala Lumpur', 3.139, 101.687], ['George Town, Pulau Pinang', 5.414, 100.329],
  ['Alor Setar, Kedah', 6.124, 100.367], ['Kangar, Perlis', 6.441, 100.198],
  ['Ipoh, Perak', 4.598, 101.091], ['Seremban, Negeri Sembilan', 2.726, 101.940],
  ['Bandar Melaka', 2.190, 102.250], ['Johor Bahru, Johor', 1.492, 103.742],
  ['Kuantan, Pahang', 3.812, 103.326], ['Kuala Terengganu, Terengganu', 5.330, 103.140],
  ['Kota Bharu, Kelantan', 6.125, 102.238], ['Putrajaya', 2.926, 101.697],
  ['Kuching, Sarawak', 1.553, 110.359], ['Miri, Sarawak', 4.399, 113.991],
  ['Kota Kinabalu, Sabah', 5.980, 116.073], ['Sandakan, Sabah', 5.840, 118.119],
  ['Labuan', 5.280, 115.247], ['Shah Alam, Selangor', 3.071, 101.526],
  ['Dataran Kemerdekaan', 3.0742, 101.5199], ['Masjid Sultan Salahuddin Abdul Aziz', 3.0787, 101.5201],
  ['Seksyen 7', 3.0647, 101.4847], ['UiTM Shah Alam', 3.0673, 101.4991],
  ['Seksyen 13', 3.0811, 101.5458], ['Stadium Shah Alam', 3.0827, 101.5472],
  ['TTDI Jaya', 3.0962, 101.5542], ['Batu Tiga', 3.079, 101.56],
  ['Seksyen 19', 3.0506, 101.5296], ['Stesen KTM Shah Alam', 3.0564, 101.5254],
  ['Padang Jawa', 3.0529, 101.4854], ['Seksyen 24', 3.0433, 101.5167],
];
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
let session = { moderator: false, photos: false };
let toastTimer;
let retrieval = 0;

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
  $('search').placeholder = tr('Search cities and landmarks','Cari bandar dan mercu tanda');
  $('search').ariaLabel = tr('Search a street or landmark','Cari jalan atau mercu tanda');
  $('map-controls').innerHTML = [ ['plus',tr('Zoom in','Zum masuk')],['minus',tr('Zoom out','Zum keluar')],['target',tr('Reset map','Tetapkan semula peta')] ].map(([name,label])=>`<button class="map-control" aria-label="${label}" title="${label}" data-map="${name}">${icon(name)}</button>`).join('');
  $('map-legend').innerHTML = `<span><i class="swatch"></i>${tr('Reported','Dilaporkan')}</span><span><i class="swatch deep"></i>${tr('Deeper water','Air lebih dalam')}</span><span><i class="swatch cleared"></i>${tr('Receded','Surut')}</span>`;
  $('footer').innerHTML = `<span>${tr('Community observations · Malaysia time','Pemerhatian komuniti · Waktu Malaysia')}</span><div>${session.moderator || session.moderatorSignIn ? `<button class="text-button" id="moderation-button">${tr('Moderation','Moderasi')}</button>` : ''}</div>`;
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
    if (!incidents.length) {
      const { locations } = await api('/api/simulated-incidents');
      if (generation !== retrieval) return;
      incidents = locations.map(inventSample);
    }
    rows = incidents;
    if (selected) {
      const previous = selected;
      const current = rows.find((row) => row.id === previous.id);
      if (current) selected = current;
      else if ((previous.cleared_at ?? previous.observed_at) >= Date.now() - (view === 'history' ? 30 * 24 * 60 * 60_000 : sixHours)) selected = null;
    }
    status = 'ready';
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
  else $('reports').innerHTML = visible.map((row) => `<button type="button" data-incident="${esc(row.id)}" class="report-card${selected?.id===row.id?' selected':''}"><span class="card-top">${badge(row)}<span>${esc(relative(row.cleared_at ?? row.observed_at))}</span></span><span class="card-title">${esc(row.place)}</span><span class="card-sub"><span>${tr('Community observation','Pemerhatian komuniti')}</span><span>${row.report_count} ${tr(row.report_count === 1 ? 'report' : 'reports','laporan')}</span></span></button>`).join('');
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
    map = createMap($('map'), center, 5, () => {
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
function openIncident(row) {
  selected = row;
  map?.easeTo({ center:[row.lng,row.lat], zoom:Math.max(map.getZoom(),13.5), duration:450 });
  render();
  if (matchMedia('(max-width: 760px)').matches && !$('map-panel').parentElement.classList.contains('list-only')) $('map-panel').scrollIntoView({ block:'nearest' });
}
function detailContents() {
  const row = selected;
  const note = Array.isArray(row.note) ? `<p>${esc(tr(row.note[0], row.note[1]))}</p>` : '';
  const actions = row.simulated ? '' : `<div class="detail-actions"><button id="share-incident" class="button secondary">${icon('share')} ${tr('Share','Kongsi')}</button><button id="confirm-incident" class="button secondary">${tr('Still flooded','Masih banjir')}</button><button id="clear-incident" class="button secondary">${tr('Water receded','Air surut')}</button></div>`;
  const photo = row.photo_id ? `<img class="incident-photo" src="/api/incident-photos/${encodeURIComponent(row.photo_id)}" alt="${esc(tr('Flood report photo','Foto laporan banjir'))}" loading="lazy" style="display:block;width:100%;max-height:180px;object-fit:contain">` : '';
  return `${badge(row)}<h2>${esc(row.place)}</h2><p>${tr('Observed','Diperhatikan')} ${esc(formatTime(row.observed_at))} · ${esc(depthLabel(row.depth))}</p>${row.cleared_at ? `<p>${tr('Reported receded','Dilaporkan surut')} ${esc(formatTime(row.cleared_at))}</p>` : ''}${note}${photo}<p>${row.report_count} ${tr(row.report_count === 1 ? 'community report' : 'community reports','laporan komuniti')}</p>${actions}`;
}
function renderDetail() {
  $('map-detail').hidden = !selected;
  if (selected) $('map-detail').innerHTML = `<button class="icon-button" id="close-incident" aria-label="${tr('Close','Tutup')}">${icon('close')}</button>${detailContents()}`;
}
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(()=>$('toast').hidden=true,3300);
}
async function share(id) {
  const link = new URL('/', location.origin);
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
  const title = kind === 'clear' ? tr('Report receded water','Lapor air surut') : tr('Report a flooded spot','Lapor lokasi banjir');
  modal(title, `<form id="report-form"><p>${tr('Mark where you saw flooding and when you observed it.','Tandakan lokasi dan masa anda melihat banjir.')}</p>
    <div class="field"><label for="place-select">${tr('Flood location','Lokasi banjir')}</label><div class="field-actions"><button class="button secondary" id="use-location" type="button">${icon('target')} ${tr('Use my location','Guna lokasi saya')}</button></div>
    <select id="place-select"><option value="">${tr('Choose a nearby landmark','Pilih mercu tanda berdekatan')}</option>${places.map(([name],i)=>`<option value="${i}">${esc(name)}</option>`).join('')}</select>
    <div id="picker" class="picker" aria-label="${tr('Pin location map','Peta lokasi pin')}"></div><small id="pin-status" aria-live="polite"></small></div>
    <div class="field-row"><div class="field"><label for="observed">${tr('Observed time (MYT)','Masa diperhatikan (MYT)')}</label><input id="observed" type="datetime-local" required value="${localNow()}"></div>
    ${kind==='clear'?'':`<div class="field"><label for="depth">${tr('Estimated depth','Anggaran kedalaman')}</label><select id="depth" required><option value="">${tr('Choose a depth','Pilih kedalaman')}</option>${['shallow','medium','deep','unknown'].map((key)=>`<option value="${key}">${depthLabel(key)}</option>`).join('')}</select></div>`}</div>
    ${session.photos ? `<div class="field"><label for="photo">${tr('Photo (optional)','Foto (pilihan)')}</label><input id="photo" type="file" accept="image/*"><small>${tr('Visible only to moderators.','Hanya boleh dilihat oleh moderator.')}</small></div>` : ''}
    <div class="field"><label for="note">${tr('Note (optional)','Nota (pilihan)')}</label><textarea id="note" maxlength="300" placeholder="${tr('Nearest junction','Persimpangan terdekat')}"></textarea></div>
    <p class="message" id="form-error" role="status" hidden></p><div class="modal-actions"><button class="button secondary" type="button" data-close>${tr('Cancel','Batal')}</button><button class="button primary" id="submit-report">${tr('Submit report','Hantar laporan')}</button></div></form>`);
  let marker = null;
  const showPin = (move=false) => {
    $('pin-status').textContent = pin ? `${tr('Pin','Pin')} ${locationLabel(pin.lat,pin.lng)}${pin.accuracy !== null ? ` · ±${pin.accuracy} m` : ''}` : tr('Tap the map to drop a pin, or select a landmark.','Ketik peta untuk menetapkan pin, atau pilih mercu tanda.');
    if (pin && picker) {
      if (!marker) {
        marker = new maplibregl.Marker({ color:'#1557d7', draggable:true }).setLngLat([pin.lng,pin.lat]).addTo(picker);
        marker.on('dragend', onDrag);
      }
      marker.setLngLat([pin.lng,pin.lat]);
      if (move) picker.easeTo({ center:[pin.lng,pin.lat], zoom:14, duration:350 });
    }
  };
  function onDrag() { const point = marker.getLngLat(); pin = { lat:point.lat,lng:point.lng,method:'pin',accuracy:null }; showPin(); }
  try {
    picker = createMap($('picker'), pin ? [pin.lng,pin.lat] : center, pin ? 13 : 5);
    if (!pin) picker.fitBounds(malaysiaBounds, { padding: 12, duration: 0 });
    picker.on('click',(event)=>{ pin = { lat:event.lngLat.lat,lng:event.lngLat.lng,method:'pin',accuracy:null }; showPin(); });
  } catch { $('picker').hidden = true; }
  showPin();
  $('place-select').onchange = (e) => {
    const place = e.target.value === '' ? null : places[Number(e.target.value)];
    if (place) { pin = { lat:place[1],lng:place[2],method:'pin',accuracy:null }; showPin(true); }
  };
  $('use-location').onclick = () => {
    if (!navigator.geolocation) return toast(tr('Choose a landmark or drop a pin.','Pilih mercu tanda atau letakkan pin.'));
    $('use-location').disabled = true;
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (!$('use-location')) return;
      $('use-location').disabled = false;
      if (!isMalaysiaLocation(coords.latitude,coords.longitude)) return toast(tr('You are outside Malaysia. Drop a pin for the flood location.','Anda berada di luar Malaysia. Letakkan pin di lokasi banjir.'));
      pin = { lat:coords.latitude,lng:coords.longitude,method:'gps',accuracy:Math.round(coords.accuracy) };
      showPin(true);
    }, () => {
      if (!$('use-location')) return;
      $('use-location').disabled = false;
      toast(tr('Location unavailable. Search a landmark or drop a pin.','Lokasi tidak tersedia. Cari mercu tanda atau letakkan pin.'));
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
    const landmark = $('place-select').value === '' ? initialPlace?.[0] : places[Number($('place-select').value)][0];
    const values = { ...pin, kind, depth:$('depth')?.value || 'unknown', place:landmark || '', observedAt:localIso($('observed').value), note:$('note').value, incidentId:incident?.id, source:params.get('source') };
    if (lastPayload && lastPayload !== JSON.stringify(values)) receipt.submissionId = crypto.randomUUID();
    lastPayload = JSON.stringify(values);
    button.disabled = true;
    const file = $('photo')?.files[0];
    try {
      const saved = await post('/api/reports', { ...values,...receipt });
      let photoFailed = false;
      if (file) {
        try { await uploadPhoto(file,saved.receipt,receipt.attachmentKey); }
        catch { photoFailed = true; }
      }
      showReceipt(saved.receipt, photoFailed ? file : null, receipt.attachmentKey);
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
function showReceipt(receipt, failedFile, key) {
  modal(tr('Report received','Laporan diterima'), `<div class="receipt-icon">${icon('check')}</div><p>${tr('Your observation is in the moderation queue.','Pemerhatian anda menunggu semakan moderator.')}</p><p class="subtle">${tr('Receipt','Resit')} <code>${esc(receipt)}</code></p>${failedFile?`<p class="message" id="attachment-status">${tr('The photo could not be uploaded. Your report was saved.','Foto tidak dapat dimuat naik. Laporan anda disimpan.')}</p><button class="button secondary" id="retry-photo">${tr('Retry photo','Cuba muat naik foto lagi')}</button>`:''}<div class="modal-actions"><button class="button primary" data-close>${tr('Done','Selesai')}</button></div>`);
  if (failedFile) $('retry-photo').onclick = async (event) => {
    event.target.disabled = true;
    try { await uploadPhoto(failedFile,receipt,key); showReceipt(receipt,null,key); }
    catch { $('attachment-status').textContent = tr('The photo is still unavailable.','Foto masih tidak tersedia.'); event.target.disabled = false; }
  };
}

function distance(a,b) { return 111_000 * Math.hypot(a.lat-b.lat,(a.lng-b.lng)*.9985); }
function moderatorSignIn() {
  modal(tr('Moderator sign-in','Log masuk moderator'), `<form id="moderator-sign-in" class="field"><label for="moderator-key">${tr('Moderator access key','Kunci akses moderator')}</label><input id="moderator-key" type="password" autocomplete="current-password" required><p id="moderator-sign-in-error" role="alert" hidden></p><button class="button primary">${tr('Sign in','Log masuk')}</button></form>`);
  $('moderator-sign-in').onsubmit = async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    button.disabled = true;
    try {
      await post('/api/moderator/sign-in', { accessKey: $('moderator-key').value });
      session = await api('/api/session');
      setText();
      await moderation();
    } catch (error) {
      const errorText = $('moderator-sign-in-error');
      errorText.textContent = error.message;
      errorText.hidden = false;
      button.disabled = false;
    }
  };
}

async function moderation() {
  const title = tr('Moderation','Moderasi');
  if (!session.moderator) return modal(title, `<p>${tr('This queue is available to approved moderators.','Senarai ini tersedia untuk moderator yang diluluskan.')}</p>${session.signedIn ? '' : `<a class="button primary" href="/signin-with-chatgpt?return_to=%2F" target="_top">${tr('Sign in with ChatGPT','Log masuk dengan ChatGPT')}</a>`}`);
  modal(title, `<p role="status">${tr('Loading review queue…','Memuatkan senarai semakan…')}</p>`);
  try {
    const { pending, incidents } = await api('/api/moderation/queue');
    const options = (entries) => entries.map((row) => `<option value="${row.id}">${esc(row.place)}</option>`).join('');
    modal(title, `<div class="field-actions">${session.moderatorSignIn ? `<button class="button secondary" id="moderator-sign-out">${tr('Sign out','Log keluar')}</button>` : ''}<button id="moderation-refresh" class="button secondary">${tr('Refresh queue','Muat semula')}</button><button id="export-incidents" class="button secondary">${tr('Export incident CSV','Eksport CSV insiden')}</button></div><h3>${tr('Pending reports','Laporan menunggu semakan')} (${pending.length})</h3><p class="message" id="moderation-message" role="status" hidden></p>
    ${pending.length ? pending.map((row) => {
      const linked = incidents.find((incident)=>incident.id===row.incident_id);
      const ordered = [...incidents].sort((a,b)=>distance(a,row)-distance(b,row));
      const near = ordered.find((a)=>distance(a,row)<=100 && Math.abs(a.observed_at-row.observed_at)<=2*3600_000);
      return `<details class="queue-card" data-observation="${row.id}"><summary>${esc(row.place || locationLabel(row.lat,row.lng))} · ${row.kind==='clear'?tr('Receded','Surut'):depthLabel(row.depth)}</summary><p>${esc(formatTime(row.observed_at))} · ${esc(locationLabel(row.lat,row.lng))} · ${esc(row.source)}${row.accuracy===null?'':` · GPS ±${row.accuracy} m`}</p>${row.note ? `<p>${esc(row.note)}</p>` : ''}${row.photo ? `<img alt="${tr('Private observation photo','Foto pemerhatian peribadi')}" src="/api/moderation/photos/${row.id}" loading="lazy">` : ''}
      ${row.kind==='flood' ? `<div class="field"><label for="street-${row.id}">${tr('Public street or landmark','Jalan atau mercu tanda awam')}</label><input id="street-${row.id}" maxlength="100" value="${esc(row.place)}" placeholder="${tr('Enter a public place','Masukkan tempat awam')}"></div><div class="field-row"><div class="field"><label for="lat-${row.id}">${tr('Public latitude','Latitud awam')}</label><input id="lat-${row.id}" type="number" step="0.001" value="${row.lat.toFixed(3)}"></div><div class="field"><label for="lng-${row.id}">${tr('Public longitude','Longitud awam')}</label><input id="lng-${row.id}" type="number" step="0.001" value="${row.lng.toFixed(3)}"></div></div><div class="field-actions"><button class="button primary" data-review="publish">${tr('Publish','Terbitkan')}</button><button class="button danger" data-review="reject">${tr('Reject','Tolak')}</button></div>${ordered.length?`<div class="field"><label for="merge-${row.id}">${near?tr('Possible duplicate nearby','Kemungkinan laporan pendua berdekatan'):tr('Link to existing incident','Pautkan pada insiden sedia ada')}</label><select id="merge-${row.id}"><option value="">${tr('Choose an incident','Pilih insiden')}</option>${options(ordered)}</select><button class="button secondary" data-review="merge">${tr('Merge report','Gabungkan laporan')}</button></div>`:''}` : `<div class="field-actions">${linked?`<button class="button primary" data-review="clear" data-target="${linked.id}">${tr('Mark receded','Tandakan surut')}</button>`:''}<button class="button danger" data-review="reject">${tr('Reject','Tolak')}</button></div>`}</details>`;
    }).join('') : `<p>${tr('The queue is empty.','Senarai semakan kosong.')}</p>`}<h3>${tr('Published incidents','Insiden diterbitkan')} (${incidents.length})</h3>${incidents.map((row) => `<div class="queue-card"><strong>${esc(row.place)}</strong> ${badge(row)}<div class="field-actions">${row.status==='cleared'?'':`<button class="button secondary" data-review="clear" data-target="${row.id}">${tr('Mark receded','Tandakan surut')}</button>`}<button class="button danger" data-review="hide" data-target="${row.id}">${tr('Hide','Sembunyikan')}</button></div></div>`).join('')}`);
    $('moderation-refresh').onclick = moderation;
    $('export-incidents').onclick = () => exportIncidents(incidents);
    $('modal-body').querySelectorAll('[data-review]').forEach((button)=>button.onclick = async () => {
      const observationId = button.closest('[data-observation]')?.dataset.observation;
      const action = button.dataset.review;
      const incidentId = button.dataset.target || (action==='merge' ? $(`merge-${observationId}`).value : undefined);
      const incident = incidents.find((row)=>row.id===incidentId);
      const body = { action, observationId, incidentId, version:incident?.version };
      if (action === 'publish' && !$(`street-${observationId}`).value.trim()) {
        const field = $(`street-${observationId}`);
        field.required = true;
        field.value = '';
        field.reportValidity();
        return;
      }
      if (action === 'publish') Object.assign(body,{ place:$(`street-${observationId}`).value, lat:Number($(`lat-${observationId}`).value), lng:Number($(`lng-${observationId}`).value) });
      button.disabled = true;
      try { await post('/api/moderation/actions',body); await loadRows(); await moderation(); }
      catch (error) { $('moderation-message').hidden = false; $('moderation-message').textContent = error.message; $('moderation-message').scrollIntoView({ block:'nearest' }); button.disabled = false; }
    });
  } catch (error) { modal(title,`<p class="message">${esc(error.message)}</p>`); }
}
function exportIncidents(incidents) {
  const cell = (value) => `"${String(value ?? '').replace(/^[=+\-@\t\r\n]/,"'$&").replaceAll('"','""')}"`;
  const lines = incidents.map((row)=>[row.id,row.place,row.lat,row.lng,row.depth,row.status,new Date(row.first_at).toISOString(),new Date(row.observed_at).toISOString(),row.report_count,'community','approximate street or landmark'].map(cell).join(','));
  const url = URL.createObjectURL(new Blob([['id,place,latitude,longitude,depth,status,first_observed_utc,last_observed_utc,report_count,source,location_precision',...lines].join('\r\n')],{type:'text/csv'}));
  const link = document.createElement('a'); link.href=url; link.download='banjir-malaysia-incidents.csv'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}

document.querySelectorAll('[data-icon]').forEach((item)=>item.innerHTML=icon(item.dataset.icon));
$('language-toggle').onclick = () => { language = tr('ms','en'); pref('banjir-language',language); setText(); };
$('report-button').onclick = () => openReport();
$('mobile-view').onclick = () => { $('map-panel').parentElement.classList.toggle('list-only'); setMobileLabel(); map?.resize(); };
$('search').oninput = () => {
  const query = $('search').value.trim().toLowerCase();
  const matched = query ? places.map((entry,i)=>[entry,i]).filter(([entry])=>entry[0].toLowerCase().includes(query)) : [];
  $('suggestions').hidden = !query;
  $('suggestions').innerHTML = matched.length ? matched.map(([entry,i])=>`<button type="button" data-place="${i}">${esc(entry[0])}</button>`).join('') : `<div class="empty">${tr('No matching landmark. You can still drop a pin.','Tiada mercu tanda sepadan. Anda masih boleh meletakkan pin.')}</div>`;
  if (!query && area) { area=null; selected=null; resetMap(300); render(); }
};
$('search').onkeydown = (e) => {
  if (e.key==='Enter') { e.preventDefault(); $('suggestions').querySelector('button')?.click(); }
  if (e.key==='Escape') $('suggestions').hidden = true;
  if (e.key==='ArrowDown') $('suggestions').querySelector('button')?.focus();
};
dialog.addEventListener('close',()=>{ picker?.remove(); picker=null; });
document.addEventListener('click',(event)=>{
  const button = event.target.closest('button');
  if (!event.target.closest('.search,.suggestions')) $('suggestions').hidden=true;
  if (!button) return;
  if (button.hasAttribute('data-close')) return dialog.close();
  if (button.dataset.place !== undefined) {
    area=places[Number(button.dataset.place)]; $('search').value=area[0]; $('suggestions').hidden=true;
    map?.easeTo({center:[area[2],area[1]],zoom:14,duration:400}); selected=null; render(); return;
  }
  if (button.dataset.view) { view=button.dataset.view; selected=null; status='loading'; render(); loadRows(); return; }
  if (button.dataset.incident) {
    const row=rows.find((item)=>item.id===button.dataset.incident);
    if (row) {
      openIncident(row);
      if ($('map-panel').parentElement.classList.contains('list-only') || $('map-fallback').hidden===false) modal(esc(row.place),detailContents());
    }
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
  if (button.id==='moderator-sign-out') {
    post('/api/moderator/sign-out', {}).then(async () => {
      session = await api('/api/session');
      setText();
      dialog.close();
    }).catch(error => toast(error.message));
  }
  if (button.id==='moderation-button') {
    if (session.moderator) moderation();
    else moderatorSignIn();
  }
});
setText();
setupMap();
const first = loadRows();
first.then(async () => {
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
