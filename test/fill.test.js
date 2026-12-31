import assert from 'node:assert/strict';
import test from 'node:test';
import { fill } from '../src/fill.js';
import { circle, distance, polygonsArea } from '../src/geo.js';
import { EXTENT, toWorld } from '../src/water.js';

const near = (actual, expected, share) =>
  assert.ok(Math.abs(actual / expected - 1) <= share, `${actual} is not within ${share * 100}% of ${expected}`);

// one map tile per side, wide enough for the box, with a rectangle of water in degrees
const tilesWith = (lake) => async (box) => {
  const zoom = 9;
  const [left, top] = toWorld([box[0], box[3]], zoom).map((v) => Math.floor(v / EXTENT));
  const [right, bottom] = toWorld([box[2], box[1]], zoom).map((v) => Math.floor(v / EXTENT));
  const water = lake ? [[lake.map((p) => toWorld(p, zoom))]] : [];
  const tiles = [];
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) tiles.push({ left: x * EXTENT, top: y * EXTENT, water });
  return { zoom, tiles };
};
const rectangle = (west, south, east, north) => [[west, south], [east, south], [east, north], [west, north], [west, south]];

test('area matches the WGS84 surface of the whole earth', () => {
  near(polygonsArea([[rectangle(-180, -90, 180, 90)]]), 510_065_622, 1e-6);
});

test('a hole is taken off the area', () => {
  const outer = rectangle(0, 0, 2, 2);
  const hole = rectangle(0, 0, 1, 2);
  near(polygonsArea([[outer, hole]]), polygonsArea([[outer]]) / 2, 1e-9);
});

test('every point of a circle is the same distance away', () => {
  for (const center of [[0, 0], [-74, 40.7], [18, 69], [179.9, -18]])
    for (const point of circle(center, 50)) near(distance(center, point), 50, 1e-6);
});

test('on open land the fill is a plain circle of the right area', async () => {
  for (const area of [10, 100, 5000]) {
    const result = await fill([-99.7, 41.5], area, { loadTiles: tilesWith() });
    near(result.area, area, 0.0005);
    near(result.radius, Math.sqrt(area / Math.PI), 0.003);
    for (const point of result.outline.flat()) near(distance([-99.7, 41.5], point), result.radius, 0.02);
  }
});

test('water never counts, so the circle grows to make up for it', async () => {
  const eastIsWater = rectangle(-74, 39, -72, 42);
  const result = await fill([-74, 40.5], 100, { loadTiles: tilesWith(eastIsWater) });
  near(result.area, 100, 0.0005);
  near(result.radius, Math.sqrt(200 / Math.PI), 0.005);
  assert.ok(result.polygons.flat(2).every(([x]) => x <= -74 + 0.001));
});

test('the drawn edge leaves out the seams between tiles', async () => {
  const center = [-99.7, 41.5];
  const result = await fill(center, 20_000, { loadTiles: tilesWith() });
  assert.ok(result.polygons.length > 4);
  for (const line of result.outline)
    for (let i = 1; i < line.length; i++) assert.ok(distance(line[i - 1], line[i]) < 5);
});

test('the date line is no obstacle', async () => {
  near((await fill([179.99, -17], 500, { loadTiles: tilesWith() })).area, 500, 0.0005);
});

test('bad requests say what to change', async () => {
  const loadTiles = tilesWith(rectangle(-20, -20, 20, 20));
  await assert.rejects(fill([0, 0], 0, { loadTiles }), /0\.1 to 1,000,000/);
  await assert.rejects(fill([0, 0], NaN, { loadTiles }), /0\.1 to 1,000,000/);
  await assert.rejects(fill([0, 84.9], 100_000, { loadTiles }), /pole/);
  await assert.rejects(fill([0, 0], 100, { loadTiles }), /Not enough land/);
});
