import { districts, places as towns, states } from './malaysia-places.mjs';

export { districts, states };

export const places = towns.map((place) => [`${place.name}, ${place.state}`, place.lat, place.lng]);

export function searchLocalPlaces(query, limit = 12) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const rows = [
    ...towns.map((place) => ({ name: `${place.name}, ${place.state}`, lat: place.lat, lng: place.lng })),
    ...districts.map((district) => ({ name: `${district.name}, ${district.state}`, lat: district.lat, lng: district.lng })),
    ...states.map((state) => ({ name: state.name, lat: state.lat, lng: state.lng })),
  ];
  return rows.filter((row) => row.name.toLowerCase().includes(needle)).slice(0, limit);
}
