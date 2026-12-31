# Landfill

**[Open the map](https://landfill-map.vercel.app)**

People say "a hundred square kilometers" as if you're supposed to know what that looks like. Landfill shows you. Pick a point, type an area, and it fills that much land on the map and estimates how many people live there.

It has nothing to do with garbage dumps. It fills land.

![A red circle of 100 square kilometers of land over Lower Manhattan, Jersey City and Brooklyn, with the rivers cut out](docs/manhattan.jpg)

## The same 100 km² in different places

| Buffalo | Paris |
|---|---|
| ![100 km² around Buffalo, stopping at the shore of Lake Erie](docs/buffalo.jpg) | ![100 km² around the center of Paris, with the Seine cut out](docs/paris.jpg) |
| **About 202,000 people.** Lake Erie doesn't count, so the circle reaches farther inland and into Canada. | **About 2.4 million people.** |

In the middle of Nebraska, the same 100 km² holds about 200 people.

## Using it

- Click the map or drag the pin to move the starting point.
- Type any area from 0.1 to 1,000,000 km², or use one of the four buttons.
- It works on a phone, and across the date line.

<img src="docs/phone.jpg" alt="The map on a phone" width="280">

## How it works

**The shape** is a circle, measured over the ground, that grows until the land inside it matches your number to within 0.05%. Sea, lakes and rivers are cut out and never count. Areas are worked out on the WGS84 ellipsoid, the same model of the Earth that GPS uses.

**The coastline** comes from OpenStreetMap, through OpenFreeMap's tiles. Big areas use simpler tiles, so their shorelines have less detail.

**The population** is WorldPop's estimate for 2026, on a grid of roughly 1 km squares, adjusted to the United Nations' country totals. When the circle covers part of a square, it counts the share of that square's *land* that's inside. Going by the whole square would lose people along every shoreline, because nobody lives on the water half.

### How far to trust the population

WorldPop's grid is a model that spreads census totals over places with buildings. It isn't a headcount.

- Large areas are the most reliable. All of Iceland comes to 400,481, against [394,324 from Statistics Iceland](https://old.statice.is/publications/news-archive/inhabitants/population-1-january-2026/). Hawaii comes to 1,428,572, against [1,432,820 from the US Census Bureau](https://www.census.gov/quickfacts/hawaii).
- Under about 10 km², the circle only touches a few grid squares, so treat the number as rough.
- It counts where people live, so an office district looks emptier than it feels at noon.
- 2026 is a projection from earlier censuses.

If the map area stays blank, the browser's graphics acceleration is probably off. The page says so, and the numbers still work.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

`npm test` runs the tests and `npm run build` makes the site in `dist/`. There are no keys or accounts to set up.

| File | What it does |
|---|---|
| `src/main.js` | the page and the map |
| `src/worker.js` | runs the math in the background so the map stays smooth |
| `src/fill.js` | grows the circle |
| `src/water.js` | loads the water shapes |
| `src/population.js` | counts people |
| `src/geo.js` | areas and distances |

The population grid is already in `public/population`. To rebuild it, download [WorldPop's 1 km world file](https://hub.worldpop.org/geodata/summary?id=80032) (290 MB, the UN-adjusted version) and run:

```sh
node scripts/build-population.mjs global_pop_2026_CN_1km_R2025A_UA_v1.tif
```

## Credits

- Population: [WorldPop](https://www.worldpop.org), Global 2 release R2025A, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changed here by rounding to whole people and cutting it into tiles.
- Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, through [OpenFreeMap](https://openfreemap.org) and [OpenMapTiles](https://openmaptiles.org)
- Map display: [MapLibre GL JS](https://maplibre.org)

The code is under the [MIT license](LICENSE). The data keeps the licenses above.
