import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader as Pbf} from 'pbf';
import clipping from 'polygon-clipping';
import area from '@turf/area';

const N = 360, SAMPLE = 2;
const cache = new Map();
let template;
const rad = Math.PI / 180;
const tileX = (lon,z) => Math.floor((lon+180)/360*2**z);
const tileY = (lat,z) => Math.floor((1-Math.asinh(Math.tan(lat*rad))/Math.PI)/2*2**z);
const feature = coordinates => ({type:'Feature',properties:{},geometry:{type:'MultiPolygon',coordinates}});

async function waterIn(bounds) {
  if (!template) {
    const r=await fetch('https://tiles.openfreemap.org/planet',{signal:AbortSignal.timeout(20000)});
    if(!r.ok) throw Error('Map data is unavailable. Try again.');
    template=(await r.json()).tiles[0];
  }
  let z=14, x0,x1,y0,y1;
  do {
    x0=tileX(bounds[0],z);x1=tileX(bounds[2],z);y0=tileY(bounds[3],z);y1=tileY(bounds[1],z);
    if((x1-x0+1)*(y1-y0+1)<=36) break;
    z--;
  } while(z>1);
  const jobs=[];
  for(let x=x0;x<=x1;x++) for(let y=y0;y<=y1;y++) jobs.push([x,y]);
  const output=[];
  let cursor=0;
  await Promise.all(Array.from({length:6},async()=>{
    while(cursor<jobs.length){
      const [x,y]=jobs[cursor++], key=`${z}/${x}/${y}`;
      let polys=cache.get(key);
      if(!polys){
        const r=await fetch(template.replace('{z}',z).replace('{x}',x).replace('{y}',y),{signal:AbortSignal.timeout(20000)});
        if(!r.ok) throw Error('Could not load coastline data. Try again.');
        const layer=new VectorTile(new Pbf(await r.arrayBuffer())).layers.water;
        polys=[];
        if(layer) for(let i=0;i<layer.length;i++){
          const f=layer.feature(i);
          if(f.type!==3 || f.properties.brunnel==='tunnel') continue;
          const g=f.toGeoJSON(x,y,z).geometry;
          polys.push(...(g.type==='Polygon'?[g.coordinates]:g.coordinates));
        }
        if(cache.size>200) cache.delete(cache.keys().next().value);
        cache.set(key,polys);
      }
      output.push(...polys);
    }
  }));
  return output;
}

// A weighted wave travels cheaply on land and can cross water to reach islands.
function orderedCells(coverage) {
  const distances=new Float64Array(N*N).fill(Infinity),heap=[];
  const push=(id,cost)=>{let i=heap.length;heap.push([id,cost]);while(i){const p=(i-1)>>1;if(heap[p][1]<=cost)break;heap[i]=heap[p];i=p;}heap[i]=[id,cost];};
  const pop=()=>{const first=heap[0],last=heap.pop();if(heap.length){let i=0;while(2*i+1<heap.length){let c=2*i+1;if(c+1<heap.length&&heap[c+1][1]<heap[c][1])c++;if(heap[c][1]>=last[1])break;heap[i]=heap[c];i=c;}heap[i]=last;}return first;};
  const start=(N/2|0)*N+(N/2|0);distances[start]=0;push(start,0);
  const order=[];
  while(heap.length){
    const [id,cost]=pop();if(cost!==distances[id])continue;
    if(coverage[id]>0)order.push(id);
    const x=id%N,y=Math.floor(id/N);
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy)continue;
      const nx=x+dx,ny=y+dy;if(nx<0||nx>=N||ny<0||ny>=N)continue;
      const next=ny*N+nx;
      const penalty=1+11*(1-(coverage[id]+coverage[next])/2);
      const value=cost+Math.hypot(dx,dy)*penalty;
      if(value<distances[next]){distances[next]=value;push(next,value);}
    }
  }
  return order;
}

async function calculate(center,target) {
  if(!Number.isFinite(target)||target<.1||target>1000000)throw Error('Enter an area from 0.1 to 1,000,000 km².');
  if(Math.abs(center[1])>75)throw Error('Choose a point between 75° S and 75° N.');
  for(let attempt=0;attempt<3;attempt++){
    const radius=Math.sqrt(target/Math.PI)*3*1.8**attempt;
    const dy=radius/111.195,dx=dy/Math.cos(center[1]*rad);
    const bounds=[center[0]-dx,center[1]-dy,center[0]+dx,center[1]+dy];
    if(bounds[0]<-180||bounds[2]>180||bounds[1]<-85||bounds[3]>85)throw Error('Choose a smaller area or a point farther from the date line or poles.');
    postMessage({progress:'Reading shorelines and nearby islands…'});
    const water=await waterIn(bounds);
    const size=N*SAMPLE,canvas=new OffscreenCanvas(size,size),ctx=canvas.getContext('2d',{willReadFrequently:true});
    const project=([lon,lat])=>[(lon-bounds[0])/(2*dx)*size,(bounds[3]-lat)/(2*dy)*size];
    ctx.fillStyle='#000';
    for(const poly of water){
      ctx.beginPath();
      for(const ring of poly){ring.forEach((p,i)=>{const [x,y]=project(p);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});ctx.closePath();}
      ctx.fill('evenodd');
    }
    const pixels=ctx.getImageData(0,0,size,size).data,coverage=new Float32Array(N*N);
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){
      let land=0;
      for(let sy=0;sy<SAMPLE;sy++)for(let sx=0;sx<SAMPLE;sx++)land+=1-pixels[((y*SAMPLE+sy)*size+x*SAMPLE+sx)*4+3]/255;
      coverage[y*N+x]=land/(SAMPLE*SAMPLE);
    }
    const lon=x=>bounds[0]+x/N*2*dx,lat=y=>bounds[3]-y/N*2*dy;
    const weights=Array.from({length:N},(_,y)=>6371008.8**2*(2*dx/N*rad)*(Math.sin(lat(y)*rad)-Math.sin(lat(y+1)*rad))/1e6);
    postMessage({progress:'Filling land around your point…'});
    const order=orderedCells(coverage),selected=new Uint8Array(N*N);
    let sum=0,count=0;
    while(count<order.length&&sum<target){const id=order[count++];sum+=coverage[id]*weights[Math.floor(id/N)];}
    if(sum<target*1.02 && count===order.length)continue;
    let result,actual;
    // Refine against the real shoreline geometry, not the sampled cell count.
    for(let refine=0;refine<5;refine++){
      selected.fill(0);for(let i=0;i<count;i++)selected[order[i]]=1;
      if(order.slice(0,count).some(id=>id%N===0||id%N===N-1||id<N||id>=N*(N-1)))break;
      const rows=[];
      for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        if(!selected[y*N+x])continue;
        const start=x;while(x+1<N&&selected[y*N+x+1])x++;
        rows.push([[[lon(start),lat(y)],[lon(x+1),lat(y)],[lon(x+1),lat(y+1)],[lon(start),lat(y+1)],[lon(start),lat(y)]]]);
      }
      const footprint=clipping.union(...rows);
      result=feature(water.length?clipping.difference(footprint,...water):footprint);
      actual=area(result)/1e6;
      if(Math.abs(actual-target)/target<.003) return {result,actual,bounds};
      const adjustment=Math.round((target-actual)/(sum/count));
      const next=Math.max(1,Math.min(order.length,count+adjustment));
      if(next===count)return {result,actual,bounds};
      count=next;
    }
    if(result && Math.abs(actual-target)/target<.02)return {result,actual,bounds};
  }
  throw Error('Not enough nearby land for this area. Try a point closer to land or a smaller area.');
}
self.onmessage=async({data})=>{try{postMessage({done:await calculate(data.center,data.target)});}catch(e){postMessage({error:e.message||'Could not fill this area. Try another point.'});}};

