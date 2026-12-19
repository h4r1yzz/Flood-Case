import { writeFile } from 'node:fs/promises';

const stateNames = {
  '01': 'Johor', '02': 'Kedah', '03': 'Kelantan', '04': 'Melaka', '05': 'Negeri Sembilan',
  '06': 'Pahang', '07': 'Pulau Pinang', '08': 'Perak', '09': 'Perlis', '10': 'Selangor',
  '11': 'Terengganu', '12': 'Sabah', '13': 'Sarawak', '14': 'Kuala Lumpur', '15': 'Labuan', '16': 'Putrajaya',
};
const stateAliases = { Malacca: 'Melaka', Penang: 'Pulau Pinang' };
const districtAliases = { 'Larut & Matang': 'Larut dan Matang', Ledang: 'Tangkak' };

const landmarks = [
  ['Dataran Kemerdekaan', 3.0742, 101.5199, 'Selangor', 'Petaling'],
  ['Masjid Sultan Salahuddin Abdul Aziz', 3.0787, 101.5201, 'Selangor', 'Petaling'],
  ['Seksyen 7', 3.0647, 101.4847, 'Selangor', 'Petaling'],
  ['UiTM Shah Alam', 3.0673, 101.4991, 'Selangor', 'Petaling'],
  ['Seksyen 13', 3.0811, 101.5458, 'Selangor', 'Petaling'],
  ['Stadium Shah Alam', 3.0827, 101.5472, 'Selangor', 'Petaling'],
  ['TTDI Jaya', 3.0962, 101.5542, 'Selangor', 'Petaling'],
  ['Batu Tiga', 3.079, 101.56, 'Selangor', 'Petaling'],
  ['Seksyen 19', 3.0506, 101.5296, 'Selangor', 'Petaling'],
  ['Stesen KTM Shah Alam', 3.0564, 101.5254, 'Selangor', 'Petaling'],
  ['Padang Jawa', 3.0529, 101.4854, 'Selangor', 'Petaling'],
  ['Seksyen 24', 3.0433, 101.5167, 'Selangor', 'Petaling'],
];

function rings(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates[0]];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.map((polygon) => polygon[0]);
  return [];
}

function centroid(geometry) {
  const points = rings(geometry).flat();
  const total = points.reduce((sum, [lng, lat]) => [sum[0] + lng, sum[1] + lat], [0, 0]);
  return [Number((total[1] / points.length).toFixed(5)), Number((total[0] / points.length).toFixed(5))];
}

function contains(geometry, lat, lng) {
  return rings(geometry).some((ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

async function geojson(level) {
  const url = `https://github.com/wmgeolab/geoBoundaries/raw/9469f09/releaseData/gbOpen/MYS/${level}/geoBoundaries-MYS-${level}_simplified.geojson`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not download ${level}`);
  return response.json();
}

async function geonames(layer, type) {
  const features = [];
  for (let offset = 0; ; offset += 1000) {
    const url = new URL(`https://mygos.mygeoportal.gov.my/gisserver/rest/services/MyGeoname/MyGeoName_BaseMap/MapServer/${layer}/query`);
    url.searchParams.set('where', `GEONAME_TYPE='${type}'`);
    url.searchParams.set('outFields', 'OFFICIAL_NAME,NEGERI,Daerah');
    url.searchParams.set('returnGeometry', 'true');
    url.searchParams.set('outSR', '4326');
    url.searchParams.set('f', 'json');
    url.searchParams.set('resultOffset', String(offset));
    url.searchParams.set('resultRecordCount', '1000');
    const response = await fetch(url);
    const data = await response.json();
    if (!response.ok || data.error) throw new Error(`MyGeoName query failed for layer ${layer}`);
    features.push(...(data.features ?? []));
    if (!data.exceededTransferLimit || !(data.features ?? []).length) break;
  }
  return features;
}

const [statesGeo, districtsGeo, ...townGroups] = await Promise.all([
  geojson('ADM1'),
  geojson('ADM2'),
  geonames(0, '3'), geonames(1, '3'), geonames(0, '5'), geonames(1, '5'),
]);

const states = statesGeo.features.map((feature) => {
  const [lat, lng] = centroid(feature.geometry);
  return { name: stateAliases[feature.properties.shapeName] ?? feature.properties.shapeName, lat, lng, geometry: feature.geometry };
}).sort((a, b) => a.name.localeCompare(b.name));

function stateFor(geometry, lat, lng) {
  const votes = new Map();
  for (const ring of rings(geometry)) {
    for (const [pointLng, pointLat] of ring) {
      const state = states.find((entry) => contains(entry.geometry, pointLat, pointLng));
      if (state) votes.set(state.name, (votes.get(state.name) ?? 0) + 1);
    }
  }
  return [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    ?? states.find((entry) => contains(entry.geometry, lat, lng))?.name
    ?? states.map((entry) => ({ entry, distance: Math.hypot(entry.lat - lat, entry.lng - lng) })).sort((a, b) => a.distance - b.distance)[0].entry.name;
}

const districts = districtsGeo.features.map((feature) => {
  const [lat, lng] = centroid(feature.geometry);
  const raw = feature.properties.shapeName;
  return { name: districtAliases[raw] ?? raw, state: stateFor(feature.geometry, lat, lng), lat, lng };
});

const seen = new Set();
const places = [];
for (const feature of townGroups.flat()) {
  const name = feature.attributes.OFFICIAL_NAME?.trim();
  const state = stateNames[feature.attributes.NEGERI];
  const lat = feature.geometry?.y;
  const lng = feature.geometry?.x;
  if (!name || !state || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  const key = `${name.toLowerCase()}|${state}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const district = feature.attributes.Daerah || '';
  places.push({ name, state, district: districtAliases[district] ?? district, lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)) });
}
for (const [name, lat, lng, state, district] of landmarks) {
  places.push({ name, state, district, lat, lng });
}
for (const place of places) {
  if (!place.district || place.district === 'Tiada Daerah') continue;
  if (!districts.some((district) => district.state === place.state && district.name === place.district)) {
    districts.push({ name: place.district, state: place.state, lat: place.lat, lng: place.lng });
  }
}
districts.sort((a, b) => a.state.localeCompare(b.state) || a.name.localeCompare(b.name));
places.sort((a, b) => a.name.localeCompare(b.name) || a.state.localeCompare(b.state));

const output = `// Generated by scripts/build-places.mjs from geoBoundaries and JUPEM MyGeoName.\nexport const states = ${JSON.stringify(states.map(({ geometry, ...state }) => state))};\nexport const districts = ${JSON.stringify(districts)};\nexport const places = ${JSON.stringify(places)};\n`;
await writeFile(new URL('../public/malaysia-places.mjs', import.meta.url), output);
console.log(`Wrote ${states.length} states, ${districts.length} districts, ${places.length} places`);
