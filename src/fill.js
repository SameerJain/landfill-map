// grows a circle until the land inside it adds up to the area asked for
import clip from 'polygon-clipping';
import { circle, distance, polygonsArea, RAD } from './geo.js';
import { EXTENT, FillError, toDegrees, toWorld, waterTiles } from './water.js';

const MIN_AREA = 0.1;
const MAX_AREA = 1_000_000;
const CLOSE_ENOUGH = 0.0005;
// how far past an all-land circle to look, before calling it too far out at sea
const REACH = [1.4, 2.2, 4];
const KM_PER_DEGREE = 110.5;

// the land in one map tile. working tile by tile means a new radius only
// has to cut the tiles its edge runs through
function landIn({ left, top, water }, zoom, center) {
  const [right, bottom] = [left + EXTENT, top + EXTENT];
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
  const shape = clip.difference([[...corners, corners[0]]], ...water);
  const polygons = inDegrees(shape, zoom);
  const farthest = Math.max(...corners.map((corner) => distance(center, toDegrees(corner, zoom))));
  return { left, top, right, bottom, shape, polygons, area: polygonsArea(polygons), farthest };
}

const inDegrees = (shape, zoom) => shape.map((rings) => rings.map((ring) => ring.map((p) => toDegrees(p, zoom))));

function landInside(center, radius, tiles, zoom) {
  const ring = circle(center, radius).map((p) => toWorld(p, zoom));
  const xs = ring.map((p) => p[0]);
  const ys = ring.map((p) => p[1]);
  const [west, east, north, south] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const parts = [];
  let area = 0;
  for (const tile of tiles) {
    if (tile.left >= east || tile.right <= west || tile.top >= south || tile.bottom <= north) continue;
    if (tile.farthest <= radius) {
      parts.push(tile);
      area += tile.area;
      continue;
    }
    const shape = clip.intersection([ring], tile.shape);
    const polygons = inDegrees(shape, zoom);
    parts.push({ shape, polygons });
    area += polygonsArea(polygons);
  }
  return { area, radius, parts };
}

// the edge to draw: every line of the shape apart from the seams between tiles
function outline(parts, zoom) {
  const lines = [];
  const onSeam = (a, b) => [0, 1].some((axis) => a[axis] === b[axis] && a[axis] % EXTENT === 0);
  for (const ring of parts.flatMap((part) => part.shape.flat())) {
    let line = [ring[0]];
    for (let i = 1; i < ring.length; i++) {
      if (onSeam(ring[i - 1], ring[i])) {
        if (line.length > 1) lines.push(line);
        line = [];
      }
      line.push(ring[i]);
    }
    if (line.length > 1) lines.push(line);
  }
  return lines.map((line) => line.map((p) => toDegrees(p, zoom)));
}

// margin is extra land to return around the circle, in degrees
async function fill(center, target, { loadTiles = waterTiles, margin = 0 } = {}) {
  if (!(target >= MIN_AREA && target <= MAX_AREA)) throw new FillError('Enter an area from 0.1 to 1,000,000 km².');
  const allLand = Math.sqrt(target / Math.PI);
  for (const reach of REACH) {
    const limit = allLand * reach;
    const up = limit / KM_PER_DEGREE + margin;
    const [south, north] = [center[1] - up, center[1] + up];
    if (south < -85 || north > 85) throw new FillError('Too close to a pole. Choose a smaller area or a point farther away.');
    const across = limit / KM_PER_DEGREE / Math.cos(Math.max(Math.abs(south), Math.abs(north)) * RAD) + margin;

    const { zoom, tiles } = await loadTiles([center[0] - across, south, center[0] + across, north]);
    const land = tiles.map((tile) => landIn(tile, zoom, center));
    const within = (radius) => landInside(center, radius, land, zoom);

    let high = within(limit);
    if (high.area < target) continue;
    let low = { area: 0, radius: 0 };
    let best = high;
    // area grows with the radius squared, so guess on that scale. every third guess
    // halves the range instead, which gets past a lake or a strait
    for (let step = 1; step < 30 && Math.abs(best.area - target) > target * CLOSE_ENOUGH; step++) {
      const share = step % 3 ? (target - low.area) / (high.area - low.area) : 0.5;
      best = within(Math.sqrt(low.radius ** 2 + share * (high.radius ** 2 - low.radius ** 2)));
      if (best.area < target) low = best;
      else high = best;
    }
    return {
      area: best.area,
      radius: best.radius,
      polygons: best.parts.flatMap((part) => part.polygons),
      outline: outline(best.parts, zoom),
      land: land.flatMap((tile) => tile.polygons),
    };
  }
  throw new FillError('Not enough land near this point. Move it closer to shore or choose a smaller area.');
}

export { fill };
