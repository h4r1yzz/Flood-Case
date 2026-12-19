import { districts, places } from '../public/malaysia-places.mjs';

const cache = new Map();

function metres(lat, lng, placeLat, placeLng) {
  return 111_000 * Math.hypot(lat - placeLat, (lng - placeLng) * 0.9985);
}

function nearestPlace(lat, lng) {
  let best = null;
  let bestDistance = 8000;
  for (const place of [...places, ...districts]) {
    const distance = metres(lat, lng, place.lat, place.lng);
    if (distance < bestDistance) {
      best = place.state ? `${place.name}, ${place.state}` : place.name;
      bestDistance = distance;
    }
  }
  return best;
}

function usable(value) {
  return value && !/council|majlis|perbandaran|bandaraya/i.test(value) ? value : '';
}

function shortName(data) {
  const address = data.address ?? {};
  const local = usable(data.name) || usable(address.amenity) || usable(address.road) || usable(address.neighbourhood) || usable(address.quarter) || usable(address.suburb) || usable(address.village);
  const area = [address.quarter, address.suburb, address.village, address.town, address.city, address.municipality, address.state].map(usable).find((value) => value && value !== local);
  return [local, area].filter(Boolean).join(', ').slice(0, 100);
}

async function mukimName(lat, lng) {
  const url = new URL('https://mygos.mygeoportal.gov.my/gisserver/rest/services/MyGeomap/Msia_Coverage/MapServer/3/query');
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'NAM');
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');
  const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
  const data = await response.json();
  return data.features?.[0]?.attributes?.NAM?.trim() || '';
}

export async function placeName(lat, lng, language = 'en') {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)},${language === 'ms' ? 'ms' : 'en'}`;
  if (cache.has(key)) return cache.get(key);
  let name = '';
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('zoom', '16');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', language === 'ms' ? 'ms' : 'en');
    const response = await fetch(url, {
      headers: { 'User-Agent': 'BanjirMalaysia/0.1 (community flood reporting)', Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) name = shortName(await response.json());
  } catch {}
  if (!name) {
    try { name = await mukimName(lat, lng); } catch {}
  }
  const resolved = name || nearestPlace(lat, lng) || `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
  cache.set(key, resolved);
  return resolved;
}
