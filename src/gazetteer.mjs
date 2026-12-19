import { districts, places, states } from '../public/malaysia-places.mjs';

const stateCodes = {
  Johor: '01', Kedah: '02', Kelantan: '03', Melaka: '04', 'Negeri Sembilan': '05', Pahang: '06',
  'Pulau Pinang': '07', Perak: '08', Perlis: '09', Selangor: '10', Terengganu: '11', Sabah: '12',
  Sarawak: '13', 'Kuala Lumpur': '14', Labuan: '15', Putrajaya: '16',
};
const codeStates = Object.fromEntries(Object.entries(stateCodes).map(([name, code]) => [code, name]));

function clean(value) {
  return String(value ?? '').replace(/'/g, "''").slice(0, 80);
}

export function localPlaceSearch(query, { state, district, limit = 8 } = {}) {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  return places
    .filter((place) => (!state || place.state === state) && (!district || place.district.toLowerCase() === district.toLowerCase()) && place.name.toLowerCase().includes(needle))
    .slice(0, limit)
    .map((place) => ({ name: `${place.name}, ${place.state}`, lat: place.lat, lng: place.lng }));
}

export async function searchGazetteer(query, options = {}) {
  const found = localPlaceSearch(query, options);
  const needle = clean(query.trim());
  if (needle.length < 2) return found;
  const stateCode = options.state ? stateCodes[options.state] : '';
  const where = [`UPPER(OFFICIAL_NAME) LIKE UPPER('%${needle}%')`, stateCode ? `NEGERI='${stateCode}'` : '', options.district ? `UPPER(Daerah)=UPPER('${clean(options.district)}')` : ''].filter(Boolean).join(' AND ');
  for (const layer of [0, 1]) {
    const url = new URL(`https://mygos.mygeoportal.gov.my/gisserver/rest/services/MyGeoname/MyGeoName_BaseMap/MapServer/${layer}/query`);
    url.searchParams.set('where', where);
    url.searchParams.set('outFields', 'OFFICIAL_NAME,NEGERI');
    url.searchParams.set('returnGeometry', 'true');
    url.searchParams.set('outSR', '4326');
    url.searchParams.set('resultRecordCount', '8');
    url.searchParams.set('f', 'json');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(4000) });
      const data = await response.json();
      for (const feature of data.features ?? []) {
        const state = codeStates[feature.attributes.NEGERI] ?? options.state ?? '';
        const name = `${feature.attributes.OFFICIAL_NAME}, ${state}`.replace(/, $/, '');
        const lat = feature.geometry?.y;
        const lng = feature.geometry?.x;
        if (!feature.attributes.OFFICIAL_NAME || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        if (found.some((row) => row.name === name && Math.abs(row.lat - lat) < 0.01 && Math.abs(row.lng - lng) < 0.01)) continue;
        found.push({ name, lat, lng });
        if (found.length >= (options.limit ?? 8)) return found;
      }
    } catch {}
  }
  return found.slice(0, options.limit ?? 8);
}

export function districtsIn(state) {
  return districts.filter((district) => district.state === state);
}

export { districts, places, states };
