// Regional envelopes include the islands and leave room for approximate pins near borders.
const regions = [
  [99.5, 0.9, 104.7, 7.6],
  [109.4, 0.7, 119.7, 7.9],
];

export const malaysiaBounds = [
  [regions[0][0], regions[1][1]],
  [regions[1][2], regions[1][3]],
];

export function isMalaysiaLocation(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) &&
    regions.some(([west, south, east, north]) =>
      lng >= west && lng <= east && lat >= south && lat <= north);
}
