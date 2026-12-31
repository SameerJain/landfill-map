import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { countPeople } from '../src/population.js';

const folder = new URL('../public/population/', import.meta.url);
const saved = JSON.parse(await readFile(new URL('index.json', folder)));
const world = {
  grid: { ...saved, tiles: new Set(saved.tiles) },
  tile: async (name) => gunzipSync(await readFile(new URL(`${name}.bin`, folder))),
};
const rectangle = (west, south, east, north) => [[[west, south], [east, south], [east, north], [west, north], [west, south]]];

// a tiny world: 4 cells of 1 degree, 70,000 people in each
const planes = new Uint8Array(12);
planes.fill(70_000 & 255, 0, 4).fill((70_000 >> 8) & 255, 4, 8).fill(70_000 >> 16, 8, 12);
const small = {
  grid: { west: 0, north: 2, perDegree: 1, width: 2, height: 2, size: 2, tiles: new Set(['0_0']) },
  tile: async () => planes,
};
const all = [rectangle(-1, -1, 3, 3)];
const count = async (filled, land, data = small) => Math.round(await countPeople([filled], land, data));

test('a filled cell counts everyone and half a cell counts half', async () => {
  assert.equal(await count(rectangle(0, 0, 1, 1), all), 70_000);
  assert.equal(await count(rectangle(0, 0, 0.5, 1), all), 35_000);
  assert.equal(await count(rectangle(0, 0, 2, 2), all), 280_000);
});

test('a shoreline cell counts by its land, not by its whole square', async () => {
  const westHalfIsLand = [rectangle(0, 0, 0.5, 1)];
  assert.equal(await count(rectangle(0, 0, 0.5, 1), westHalfIsLand), 70_000);
  assert.equal(await count(rectangle(0, 0, 0.25, 1), westHalfIsLand), 35_000);
});

test('columns wrap at the date line', async () => {
  assert.equal(await count(rectangle(2, 0, 3, 1), [rectangle(1, -1, 4, 3)]), 70_000);
});

test('islands with a known population come out close', async () => {
  // Statistics Iceland January 2026, US Census Bureau July 2025, Australian Bureau of Statistics March 2026 (rounded)
  const islands = { iceland: [-25, 63, -13, 67, 394_324], hawaii: [-161, 18.5, -154, 23, 1_432_820], tasmania: [144, -44, 149, -40.4, 580_000] };
  for (const [name, [west, south, east, north, expected]] of Object.entries(islands)) {
    const box = rectangle(west, south, east, north);
    const people = await countPeople([box], [box], world);
    assert.ok(Math.abs(people / expected - 1) < 0.03, `${name}: ${people}`);
  }
});

test('the countryside is not counted as a city', async () => {
  const box = rectangle(-99.75, 41.45, -99.65, 41.55);
  assert.ok((await countPeople([box], [box], world)) < 500);
});
