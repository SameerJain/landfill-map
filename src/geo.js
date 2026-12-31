// area and circle math. points are [longitude, latitude] in degrees, areas are km².
const RAD = Math.PI / 180;
const EARTH_RADIUS = 6371.0088;

// WGS84, the ellipsoid GPS uses. treating the earth as a ball is off by up to 0.5%
const EQUATOR_RADIUS = 6378.137;
const FLATTENING = 1 / 298.257223563;
const ECCENTRICITY = Math.sqrt(FLATTENING * (2 - FLATTENING));

// km² between the equator and a latitude, per radian of longitude
function areaBelow(latitude) {
  const sin = Math.sin(latitude * RAD);
  const e = ECCENTRICITY;
  return (EQUATOR_RADIUS ** 2 / 2) * (1 - e * e) * (sin / (1 - (e * sin) ** 2) + Math.atanh(e * sin) / e);
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    area += ((x2 - x1) * RAD * (areaBelow(y1) + areaBelow(y2))) / 2;
  }
  return Math.abs(area);
}

// a polygon is its outer ring, then its holes
function polygonsArea(polygons) {
  let area = 0;
  for (const [outer, ...holes] of polygons) {
    area += ringArea(outer);
    for (const hole of holes) area -= ringArea(hole);
  }
  return area;
}

// every point the same distance over the ground from the center
function circle([longitude, latitude], radiusKm, points = 720) {
  const angle = radiusKm / EARTH_RADIUS;
  const sin = Math.sin(latitude * RAD);
  const cos = Math.cos(latitude * RAD);
  const ring = [];
  for (let i = 0; i < points; i++) {
    const bearing = (i / points) * 2 * Math.PI;
    const y = Math.asin(sin * Math.cos(angle) + cos * Math.sin(angle) * Math.cos(bearing));
    const x = Math.atan2(Math.sin(bearing) * Math.sin(angle) * cos, Math.cos(angle) - sin * Math.sin(y));
    ring.push([longitude + x / RAD, y / RAD]);
  }
  ring.push(ring[0]);
  return ring;
}

function distance([x1, y1], [x2, y2]) {
  const a =
    Math.sin(((y2 - y1) * RAD) / 2) ** 2 +
    Math.cos(y1 * RAD) * Math.cos(y2 * RAD) * Math.sin(((x2 - x1) * RAD) / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export { RAD, circle, distance, polygonsArea };
