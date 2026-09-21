import * as maplibregl from 'maplibre-gl';
import './style.css';

const $=id=>document.getElementById(id);
const empty={type:'FeatureCollection',features:[]};
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');
let point=[-74.006,40.7128],worker,ready=false;
const map=new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/positron',center:[-73.99,40.728],zoom:10.6,minZoom:2,maxZoom:17,attributionControl:true});
map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
map.addControl(new maplibregl.ScaleControl({unit:'metric'}),'bottom-left');
const pin=document.createElement('div');pin.className='pin';
const marker=new maplibregl.Marker({element:pin,draggable:true}).setLngLat(point).addTo(map);
function status(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error);}
function choose(p,name='Selected point'){
  point=[((p.lng+180)%360+360)%360-180,p.lat];marker.setLngLat(point);
  $('place').textContent=name;
  $('coordinates').textContent=`${Math.abs(point[1]).toFixed(3)}° ${point[1]>=0?'N':'S'}, ${Math.abs(point[0]).toFixed(3)}° ${point[0]>=0?'E':'W'}`;
  fill();
}
function fill(){
  if(!ready)return;
  if(!$('area-form').reportValidity())return;
  worker?.terminate();worker=new Worker('/worker.js');
  map.getSource('land-area').setData(empty);
  $('result-number').textContent='—';$('result-state').textContent='FILLING';
  $('fill').disabled=true;$('fill').textContent='Filling land…';status('Reading shorelines and nearby islands…');
  worker.onmessage=({data})=>{
    if(data.progress){status(data.progress);return;}
    $('fill').disabled=false;$('fill').innerHTML='Fill this area <span>↗</span>';
    if(data.error){status(data.error,true);$('result-state').textContent='TRY AGAIN';return;}
    const {result,actual}=data.done;
    map.getSource('land-area').setData(result);
    $('result-number').textContent=actual.toLocaleString(undefined,{minimumFractionDigits:actual<10?2:1,maximumFractionDigits:actual<10?2:1});
    $('result-state').textContent='APPROXIMATE';status('Land combined. Rivers, lakes and sea left out.');
    const bounds=new maplibregl.LngLatBounds();
    result.geometry.coordinates.forEach(p=>p[0].forEach(c=>bounds.extend(c)));
    if(!bounds.isEmpty())map.fitBounds(bounds,{padding:70,maxZoom:15,duration:700});
  };
  worker.onerror=()=>{status('The fill could not finish. Try again or choose a smaller area.',true);$('fill').disabled=false;$('fill').textContent='Fill this area ↗';$('result-state').textContent='TRY AGAIN';};
  worker.postMessage({center:point,target:Number($('area').value)});
}
map.on('load',()=>{
  for(const l of map.getStyle().layers)if(l.type==='fill'&&l['source-layer']==='water')map.setPaintProperty(l.id,'fill-color','#bfd9e5');
  map.addSource('land-area',{type:'geojson',data:empty});
  const labels=map.getStyle().layers.find(l=>l.type==='symbol')?.id;
  map.addLayer({id:'land-fill',type:'fill',source:'land-area',paint:{'fill-color':'#dc3042','fill-opacity':.42}},labels);
  map.addLayer({id:'land-outline',type:'line',source:'land-area',paint:{'line-color':'#c72538','line-width':1.2,'line-opacity':.75}},labels);
  ready=true;fill();
});
map.on('error',e=>{if(!ready)status('The map could not load. Check your connection and reload.',true);});
map.on('click',e=>choose(e.lngLat));
marker.on('dragend',()=>choose(marker.getLngLat()));
$('area-form').addEventListener('submit',e=>{e.preventDefault();fill();});
$('area').addEventListener('input',()=>{document.querySelectorAll('[data-area]').forEach(b=>b.classList.toggle('active',Number(b.dataset.area)===Number($('area').value)));});
document.querySelectorAll('[data-area]').forEach(b=>b.addEventListener('click',()=>{$('area').value=b.dataset.area;$('area').dispatchEvent(new Event('input'));fill();}));
$('nyc').addEventListener('click',()=>choose({lng:-74.006,lat:40.7128},'Lower Manhattan'));
$('center').addEventListener('click',()=>choose(map.getCenter()));
if(document.modelContext?.registerTool){
  const lifecycle=new AbortController();
  try{Promise.resolve(document.modelContext.registerTool({
    name:'start_land_fill',title:'Start a land area fill',
    description:'Set a starting point and area, then start filling land on the map. Calculation continues visibly in the page.',
    inputSchema:{type:'object',properties:{longitude:{type:'number',minimum:-180,maximum:180},latitude:{type:'number',minimum:-75,maximum:75},areaKm2:{type:'number',minimum:.1,maximum:1000000}},required:['longitude','latitude','areaKm2'],additionalProperties:false},
    annotations:{readOnlyHint:false},
    execute(input){
      if(!ready)throw Error('Map is still loading.');
      if(!input||![input.longitude,input.latitude,input.areaKm2].every(Number.isFinite)||Math.abs(input.longitude)>180||Math.abs(input.latitude)>75||input.areaKm2<.1||input.areaKm2>1000000)throw Error('Invalid coordinates or area.');
      $('area').value=input.areaKm2;$('area').dispatchEvent(new Event('input'));choose({lng:input.longitude,lat:input.latitude});
      return {status:'started',areaKm2:input.areaKm2};
    }
  },{signal:lifecycle.signal})).catch(()=>{});}catch{}
  window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});
}

