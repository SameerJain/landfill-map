// cuts WorldPop's world grid into the small files the page loads.
// node scripts/build-population.mjs <global_pop_2026_CN_1km_R2025A_UA_v1.tif>
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';

const OUT = new URL('../public/population/', import.meta.url);
const SIZE = 512;

const image = await (await fromFile(process.argv[2])).getImage();
const [west, north] = image.getOrigin();
const width = image.getWidth();
const height = image.getHeight();

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const tiles = [];
let source = 0;
let kept = 0;
for (let y = 0; y < height; y += SIZE) {
  for (let x = 0; x < width; x += SIZE) {
    const right = Math.min(x + SIZE, width);
    const bottom = Math.min(y + SIZE, height);
    const [cells] = await image.readRasters({ window: [x, y, right, bottom] });
    // three byte planes, low byte first: the high ones are nearly all zero, so they compress away
    const planes = new Uint8Array(SIZE * SIZE * 3);
    let people = 0;
    let carry = 0;
    for (let i = 0; i < cells.length; i++) {
      if (!(cells[i] > 0)) continue;
      source += cells[i];
      // whole people only, passing the remainder on so thin rural areas don't round to nobody
      const exact = cells[i] + carry;
      const count = Math.max(0, Math.round(exact));
      carry = exact - count;
      const at = Math.floor(i / (right - x)) * SIZE + (i % (right - x));
      planes[at] = count & 255;
      planes[at + SIZE * SIZE] = (count >> 8) & 255;
      planes[at + SIZE * SIZE * 2] = count >> 16;
      people += count;
    }
    if (!people) continue;
    kept += people;
    const name = `${x / SIZE}_${y / SIZE}`;
    tiles.push(name);
    await writeFile(new URL(`${name}.bin`, OUT), gzipSync(planes, { level: 9 }));
  }
}

// 1/120 of a degree. the file's own rounded step drifts a fifth of a cell by the far edge
const grid = { west: Math.round(west), north: Math.round(north), perDegree: 120, width, height, size: SIZE, tiles };
await writeFile(new URL('index.json', OUT), JSON.stringify(grid));
console.log(`${tiles.length} tiles, ${kept.toLocaleString()} people kept of ${Math.round(source).toLocaleString()}`);
