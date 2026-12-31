// the heavy work, off the main thread so the map stays smooth
import { fill } from './fill.js';
import { CELL, countPeople } from './population.js';
import { FillError } from './water.js';

let shape;

async function count() {
  try {
    postMessage({ people: await countPeople(shape.polygons, shape.land) });
  } catch (error) {
    console.error(error);
    postMessage({ peopleError: 'Could not load the population data. Check your connection and try again.' });
  }
}

self.onmessage = async ({ data: { center, area } }) => {
  if (!center) return count();
  shape = undefined;
  try {
    // one cell of margin, so the cells on the edge know all of their land
    const result = await fill(center, area, { margin: CELL });
    shape = result;
    postMessage({ polygons: result.polygons, outline: result.outline, area: result.area });
  } catch (error) {
    if (error instanceof FillError) return postMessage({ error: error.message });
    console.error(error);
    return postMessage({ error: 'The fill could not finish. Try again or choose a smaller area.' });
  }
  count();
};
