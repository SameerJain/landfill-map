// adds up WorldPop's 2026 estimate inside a shape
const cache = new Map();
let gridRequest;

// WorldPop counts people per 1/120 degree cell, about 1 km
const CELL = 1 / 120;

async function get(path) {
  const response = await fetch(`/population/${path}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw Error(`${path}: ${response.status}`);
  return response;
}

function loadGrid() {
  gridRequest ??= get('index.json')
    .then((response) => response.json())
    .then((grid) => ({ ...grid, tiles: new Set(grid.tiles) }))
    .catch((error) => {
      gridRequest = undefined;
      throw error;
    });
  return gridRequest;
}

async function loadTile(name) {
  if (cache.has(name)) return cache.get(name);
  const { body } = await get(`${name}.bin`);
  const planes = new Uint8Array(await new Response(body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  if (cache.size >= 60) cache.delete(cache.keys().next().value);
  cache.set(name, planes);
  return planes;
}

// how much of each cell the polygons cover, 0 to 1. cells count right and down from the top left one
function coverage(polygons, { left, top, columns, rows, perDegree }, lines) {
  const covered = new Float32Array(columns * rows);
  const crossings = Array.from({ length: rows * lines }, () => []);
  for (const rings of polygons)
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        if (y1 === y2) continue;
        const row = (y) => (top - y) * perDegree * lines - 0.5;
        const [from, to] = [row(Math.max(y1, y2)), row(Math.min(y1, y2))];
        for (let line = Math.max(0, Math.ceil(from)); line < to && line < crossings.length; line++) {
          const y = top - (line + 0.5) / lines / perDegree;
          crossings[line].push((x1 + ((y - y1) / (y2 - y1)) * (x2 - x1) - left) * perDegree);
        }
      }
  crossings.forEach((xs, line) => {
    const start = Math.floor(line / lines) * columns;
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const [from, to] = [Math.max(0, xs[i]), Math.min(columns, xs[i + 1])];
      for (let column = Math.floor(from); column < to; column++)
        covered[start + column] += (Math.min(to, column + 1) - Math.max(from, column)) / lines;
    }
  });
  return covered;
}

// everyone in a cell lives on its land, so a cell counts by how much of its land is filled.
// counting by the whole cell instead would lose people all along a shoreline
async function countPeople(filled, land, { grid, tile = loadTile } = {}) {
  grid ??= await loadGrid();
  const { west, north, perDegree, width, height, size } = grid;
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [outer] of filled)
    for (const [x, y] of outer) [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
  const firstColumn = Math.floor((x1 - west) * perDegree);
  const firstRow = Math.floor((north - y2) * perDegree);
  const columns = Math.ceil((x2 - west) * perDegree) - firstColumn;
  const rows = Math.ceil((north - y1) * perDegree) - firstRow;
  const area = { left: west + firstColumn / perDegree, top: north - firstRow / perDegree, columns, rows, perDegree };
  // more sample lines when only a few cells are involved
  const lines = Math.max(4, Math.min(64, Math.ceil(400 / rows)));
  const filledShare = coverage(filled, area, lines);
  const landShare = coverage(land, area, lines);

  const names = new Map();
  for (let i = 0; i < filledShare.length; i++) {
    if (!filledShare[i]) continue;
    const row = firstRow + Math.floor(i / columns);
    if (row < 0 || row >= height) continue;
    const column = (((firstColumn + (i % columns)) % width) + width) % width;
    const name = `${Math.floor(column / size)}_${Math.floor(row / size)}`;
    if (!grid.tiles.has(name)) continue;
    if (!names.has(name)) names.set(name, []);
    names.get(name).push([(row % size) * size + (column % size), Math.min(1, filledShare[i] / landShare[i])]);
  }
  let people = 0;
  await Promise.all(
    [...names].map(async ([name, cells]) => {
      const planes = await tile(name);
      const plane = size * size;
      for (const [at, share] of cells)
        people += share * (planes[at] + planes[at + plane] * 256 + planes[at + plane * 2] * 65536);
    }),
  );
  return people;
}

export { CELL, countPeople, coverage };
