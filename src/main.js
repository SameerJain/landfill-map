import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { LngLatBounds, Map, Marker, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

setWorkerUrl(mapWorkerUrl);

const NEW_YORK = { lng: -74.006, lat: 40.7128 };
const EMPTY = { type: 'FeatureCollection', features: [] };
// a circle this small covers a handful of the population grid's 1 km cells
const ROUGH_BELOW = 10;

const $ = (id) => document.getElementById(id);
const areaInput = $('area');
const presets = document.querySelectorAll('[data-area]');

let point = NEW_YORK;
let worker;
let shape;
let map;
let mapReady = false;

const pin = document.createElement('div');
pin.className = 'pin';
const marker = new Marker({ element: pin, draggable: true }).setLngLat(point);

function setStatus(text, failed = false) {
  $('status').textContent = text;
  $('status').classList.toggle('error', failed);
}

function setPopulation(number, note, canRetry = false) {
  $('population-number').textContent = number;
  $('population-note').textContent = note;
  $('population-retry').hidden = !canRetry;
}

function setBusy(busy) {
  $('fill').disabled = busy;
  $('fill').textContent = busy ? 'Filling land…' : 'Fill this area';
}

function moveTo({ lng, lat }, name = 'Selected point') {
  point = { lng: ((((lng + 180) % 360) + 360) % 360) - 180, lat };
  marker.setLngLat(point);
  $('place').textContent = name;
  const side = (value, positive, negative) => `${Math.abs(value).toFixed(3)}° ${value >= 0 ? positive : negative}`;
  $('coordinates').textContent = `${side(point.lat, 'N', 'S')}, ${side(point.lng, 'E', 'W')}`;
  startFill();
}

function setArea(value) {
  areaInput.value = value;
  markPreset();
}

function markPreset() {
  for (const button of presets) {
    const active = Number(button.dataset.area) === Number(areaInput.value);
    button.setAttribute('aria-pressed', active);
  }
}

// the fill doesn't need the map, so whichever is ready last draws the shape
function draw() {
  if (!mapReady) return;
  const feature = (type, coordinates) => ({ type: 'Feature', properties: {}, geometry: { type, coordinates } });
  map.getSource('land').setData(shape ? feature('MultiPolygon', shape.polygons) : EMPTY);
  map.getSource('edge').setData(shape ? feature('MultiLineString', shape.outline) : EMPTY);
  if (!shape) return;
  const bounds = new LngLatBounds();
  for (const [outer] of shape.polygons) for (const corner of outer) bounds.extend(corner);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.fitBounds(bounds, { padding: 70, maxZoom: 15, duration: still ? 0 : 700 });
}

function fillFailed(message) {
  setBusy(false);
  setStatus(message, true);
  setPopulation('—', 'Fill a land area to count its population.');
}

function onResult({ data }) {
  if (data.error) return fillFailed(data.error);
  if (data.peopleError) return setPopulation('Unavailable', data.peopleError, true);
  if (data.people !== undefined) {
    const rough = shape.area < ROUGH_BELOW ? ' Rough at this size.' : '';
    return setPopulation(Math.round(data.people).toLocaleString(), `WorldPop 2026 estimate.${rough}`);
  }
  shape = data;
  setBusy(false);
  const digits = shape.area < 10 ? 2 : 1;
  $('result-number').textContent = shape.area.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  setStatus('Rivers, lakes and sea left out.');
  setPopulation('…', 'Counting people inside the red area…');
  draw();
}

function startFill() {
  if (!$('area-form').reportValidity()) return;
  // a new worker each time is the only way to stop one that's mid calculation
  worker?.terminate();
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onResult;
  worker.onerror = () => fillFailed('The fill could not finish. Try again or choose a smaller area.');
  shape = undefined;
  draw();
  $('result-number').textContent = '—';
  setPopulation('—', 'Waiting for the land area…');
  setBusy(true);
  setStatus('Reading the shoreline…');
  worker.postMessage({ center: [point.lng, point.lat], area: Number(areaInput.value) });
}

function mapFailed(message) {
  $('map-message').textContent = message;
  $('map-message').hidden = false;
}

function startMap() {
  try {
    map = new Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/positron',
      center: [-73.99, 40.728],
      zoom: 10.6,
      minZoom: 2,
      maxZoom: 17,
    });
  } catch (error) {
    // no WebGL2, which is usually a setting
    console.error(error);
    document.querySelector('.map-wrap').classList.add('no-map');
    return mapFailed('This browser can’t draw the map, usually because graphics acceleration is off. Turn it on in the browser’s system settings and restart the browser. The numbers still work.');
  }
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
  marker.addTo(map);
  map.on('style.load', addLayers);
  map.on('error', () => {
    if (!mapReady) mapFailed('The map could not load. Check your connection, or any ad blocker, and reload.');
  });
  map.on('click', (event) => moveTo(event.lngLat));
  marker.on('dragend', () => moveTo(marker.getLngLat()));
}

function addLayers() {
  // the map reloads its style after the graphics card resets, with these layers already back
  if (map.getSource('land')) return draw();
  const { layers } = map.getStyle();
  for (const layer of layers)
    if (layer.type === 'fill' && layer['source-layer'] === 'water') map.setPaintProperty(layer.id, 'fill-color', '#bfd9e5');
  const labels = layers.find((layer) => layer.type === 'symbol')?.id;
  map.addSource('land', { type: 'geojson', data: EMPTY });
  map.addSource('edge', { type: 'geojson', data: EMPTY });
  // the shape comes in tile sized pieces, and smoothing each one's edge would show the seams
  map.addLayer({ id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#dc3042', 'fill-opacity': 0.42, 'fill-antialias': false } }, labels);
  map.addLayer({ id: 'edge', type: 'line', source: 'edge', paint: { 'line-color': '#c72538', 'line-width': 1.2, 'line-opacity': 0.75 } }, labels);
  mapReady = true;
  $('map-message').hidden = true;
  draw();
}

$('area-form').addEventListener('submit', (event) => {
  event.preventDefault();
  startFill();
});
areaInput.addEventListener('input', markPreset);
for (const button of presets)
  button.addEventListener('click', () => {
    setArea(button.dataset.area);
    startFill();
  });
$('nyc').addEventListener('click', () => moveTo(NEW_YORK, 'Lower Manhattan'));
$('center').addEventListener('click', () => map && moveTo(map.getCenter()));
$('population-retry').addEventListener('click', () => {
  setPopulation('…', 'Counting people inside the red area…');
  worker.postMessage({});
});
markPreset();
startMap();
startFill();

// lets a browser's AI helper run a fill, where the browser supports it
document.modelContext?.registerTool?.({
  name: 'start_land_fill',
  title: 'Start a land area fill',
  description: 'Set a starting point and area, then fill that much land on the map. The result shows on the page.',
  inputSchema: {
    type: 'object',
    properties: {
      longitude: { type: 'number', minimum: -180, maximum: 180 },
      latitude: { type: 'number', minimum: -85, maximum: 85 },
      areaKm2: { type: 'number', minimum: 0.1, maximum: 1_000_000 },
    },
    required: ['longitude', 'latitude', 'areaKm2'],
    additionalProperties: false,
  },
  execute({ longitude, latitude, areaKm2 }) {
    if (!(Math.abs(longitude) <= 180 && Math.abs(latitude) <= 85 && areaKm2 >= 0.1 && areaKm2 <= 1_000_000))
      throw Error('Invalid coordinates or area.');
    setArea(areaKm2);
    moveTo({ lng: longitude, lat: latitude });
    return { status: 'started', areaKm2 };
  },
});
