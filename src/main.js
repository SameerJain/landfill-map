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
let filled = 0;
let mapReady = false;

const map = new Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: [-73.99, 40.728],
  zoom: 10.6,
  minZoom: 2,
  maxZoom: 17,
});
map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

const pin = document.createElement('div');
pin.className = 'pin';
const marker = new Marker({ element: pin, draggable: true }).setLngLat(point).addTo(map);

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

function draw(polygons, outline) {
  map.getSource('land').setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polygons } });
  map.getSource('edge').setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: outline } });
  const bounds = new LngLatBounds();
  for (const [outer] of polygons) for (const corner of outer) bounds.extend(corner);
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
    const rough = filled < ROUGH_BELOW ? ' Rough at this size.' : '';
    return setPopulation(Math.round(data.people).toLocaleString(), `WorldPop 2026 estimate.${rough}`);
  }
  filled = data.area;
  setBusy(false);
  const digits = filled < 10 ? 2 : 1;
  $('result-number').textContent = filled.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  setStatus('Rivers, lakes and sea left out.');
  setPopulation('…', 'Counting people inside the red area…');
  draw(data.polygons, data.outline);
}

function startFill() {
  if (!mapReady || !$('area-form').reportValidity()) return;
  // a new worker each time is the only way to stop one that's mid calculation
  worker?.terminate();
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onResult;
  worker.onerror = () => fillFailed('The fill could not finish. Try again or choose a smaller area.');
  map.getSource('land').setData(EMPTY);
  map.getSource('edge').setData(EMPTY);
  $('result-number').textContent = '—';
  setPopulation('—', 'Waiting for the land area…');
  setBusy(true);
  setStatus('Reading the shoreline…');
  worker.postMessage({ center: [point.lng, point.lat], area: Number(areaInput.value) });
}

map.on('load', () => {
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
  startFill();
});
map.on('error', () => {
  if (!mapReady) setStatus('The map could not load. Check your connection and reload.', true);
});
map.on('click', (event) => moveTo(event.lngLat));
marker.on('dragend', () => moveTo(marker.getLngLat()));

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
$('center').addEventListener('click', () => moveTo(map.getCenter()));
$('population-retry').addEventListener('click', () => {
  setPopulation('…', 'Counting people inside the red area…');
  worker.postMessage({});
});
markPreset();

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
    if (!mapReady) throw Error('The map is still loading.');
    if (!(Math.abs(longitude) <= 180 && Math.abs(latitude) <= 85 && areaKm2 >= 0.1 && areaKm2 <= 1_000_000))
      throw Error('Invalid coordinates or area.');
    setArea(areaKm2);
    moveTo({ lng: longitude, lat: latitude });
    return { status: 'started', areaKm2 };
  },
});
