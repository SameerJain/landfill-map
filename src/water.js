// reads water shapes from OpenFreeMap's OpenStreetMap tiles.
// shapes stay in whole tile units, "world units" below, since clipping whole numbers is steadier.
import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { RAD } from './geo.js';

const EXTENT = 4096;
const MAX_ZOOM = 14;
const MAX_TILES = 40;
const cache = new Map();
let template;

const toWorld = ([longitude, latitude], zoom) => {
  const size = EXTENT * 2 ** zoom;
  return [
    Math.round(((longitude + 180) / 360) * size),
    Math.round(((1 - Math.asinh(Math.tan(latitude * RAD)) / Math.PI) / 2) * size),
  ];
};

const toDegrees = ([x, y], zoom) => {
  const size = EXTENT * 2 ** zoom;
  return [(x / size) * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) / RAD];
};

// a problem the person can do something about, so its message goes on the page
class FillError extends Error {}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (response.ok) return response;
    } catch {
      // tried again below
    }
    if (attempt === 3) throw new FillError('Could not load the coastline. Check your connection and try again.');
  }
}

async function tileWater(zoom, x, y) {
  const key = `${zoom}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  template ??= (await (await get('https://tiles.openfreemap.org/planet')).json()).tiles[0];
  const response = await get(template.replace('{z}', zoom).replace('{x}', x).replace('{y}', y));
  const layer = new VectorTile(new PbfReader(await response.arrayBuffer())).layers.water;
  const polygons = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const feature = layer.feature(i);
    const { brunnel, class: kind } = feature.properties;
    // a river in a tunnel has land on top, and a backyard pool is still part of the yard
    if (feature.type !== 3 || brunnel === 'tunnel' || kind === 'swimming_pool') continue;
    const scale = EXTENT / layer.extent;
    for (const rings of classifyRings(feature.loadGeometry()))
      polygons.push(rings.map((ring) => ring.map((point) => [point.x * scale, point.y * scale])));
  }
  if (cache.size >= 200) cache.delete(cache.keys().next().value);
  cache.set(key, polygons);
  return polygons;
}

// the box is [west, south, east, north] and can run past the date line
async function waterTiles([west, south, east, north]) {
  let zoom = MAX_ZOOM;
  let tiles;
  for (; ; zoom--) {
    const [left, top] = toWorld([west, north], zoom).map((v) => Math.floor(v / EXTENT));
    const [right, bottom] = toWorld([east, south], zoom).map((v) => Math.floor(v / EXTENT));
    if ((right - left + 1) * (bottom - top + 1) > MAX_TILES) continue;
    tiles = [];
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) tiles.push([x, y]);
    break;
  }
  const across = 2 ** zoom;
  const loaded = [];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let next; (next = tiles.pop()); ) {
        const [x, y] = next;
        const [left, top] = [x * EXTENT, y * EXTENT];
        const water = await tileWater(zoom, ((x % across) + across) % across, y);
        loaded.push({
          left,
          top,
          water: water.map((rings) => rings.map((ring) => ring.map((p) => [p[0] + left, p[1] + top]))),
        });
      }
    }),
  );
  return { zoom, tiles: loaded };
}

export { EXTENT, FillError, toDegrees, toWorld, waterTiles };
