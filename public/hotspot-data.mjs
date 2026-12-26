export function serviceBounds(areas) {
  if (!areas?.length) return null;
  return [
    [Math.min(...areas.map((area) => area.west)), Math.min(...areas.map((area) => area.south))],
    [Math.max(...areas.map((area) => area.east)), Math.max(...areas.map((area) => area.north))],
  ];
}

function inBox(lat, lng, area) {
  return lat >= area.south && lat <= area.north && lng >= area.west && lng <= area.east;
}

function nameMatches(place, hotspot) {
  const name = String(place || '').toLowerCase();
  if (!name) return false;
  if (name.includes(String(hotspot.name || '').toLowerCase())) return true;
  return (hotspot.aliases || []).some((alias) => name.includes(String(alias).toLowerCase()));
}

export function inServiceArea(lat, lng, place = '', areas = [], hotspots = []) {
  if (hotspots.some((hotspot) => nameMatches(place, hotspot))) return true;
  return Number.isFinite(lat) && Number.isFinite(lng) && areas.some((area) => inBox(lat, lng, area));
}

export function distanceKm(aLat, aLng, bLat, bLng) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function matchScore(incident, hotspot) {
  const place = String(incident.place || '').toLowerCase();
  const name = String(hotspot.name || '').toLowerCase();
  if (place && name && place.includes(name)) return 1000 + name.length;
  let aliasLength = 0;
  for (const alias of hotspot.aliases || []) {
    const value = String(alias || '').toLowerCase();
    if (value && place.includes(value)) aliasLength = Math.max(aliasLength, value.length);
  }
  if (aliasLength) return 100 + aliasLength;
  const distance = distanceKm(incident.lat, incident.lng, hotspot.lat, hotspot.lng);
  return distance <= 1.1 ? 10 - distance : 0;
}

export function bestHotspot(incident, hotspots) {
  let chosen = null;
  let score = 0;
  for (const hotspot of hotspots) {
    const next = matchScore(incident, hotspot);
    if (next > score) {
      chosen = hotspot;
      score = next;
    }
  }
  return chosen;
}

export function slugForIncident(incident) {
  return incident.id;
}

export function buildServiceSpots(incidents, hotspots) {
  const local = incidents.filter((incident) => Number(incident.report_count || 0) > 0);
  const claimed = new Set();
  const assigned = new Map(hotspots.map((hotspot) => [hotspot.slug, []]));
  for (const incident of local) {
    const hotspot = bestHotspot(incident, hotspots);
    if (!hotspot) continue;
    assigned.get(hotspot.slug).push(incident);
    claimed.add(incident.id);
  }
  const spots = hotspots.map((hotspot) => {
    const matched = assigned.get(hotspot.slug)
      .sort((a, b) => (b.cleared_at ?? b.observed_at) - (a.cleared_at ?? a.observed_at));
    return {
      ...hotspot,
      title: hotspot.name,
      aliases: hotspot.aliases || [],
      scene: 'report',
      matched,
      latest: matched[0] || null,
    };
  });

  for (const incident of local) {
    if (claimed.has(incident.id)) continue;
    spots.push({
      slug: incident.id,
      name: incident.place,
      title: incident.place,
      landmark: '',
      aliases: [],
      lat: incident.lat,
      lng: incident.lng,
      scene: 'report',
      matched: [incident],
      latest: incident,
    });
  }

  return spots.sort((a, b) => {
    const aTime = a.latest ? (a.latest.cleared_at ?? a.latest.observed_at) : 0;
    const bTime = b.latest ? (b.latest.cleared_at ?? b.latest.observed_at) : 0;
    if (aTime !== bTime) return bTime - aTime;
    return a.name.localeCompare(b.name);
  });
}
