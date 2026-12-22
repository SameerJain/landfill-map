export const POPULATION_YEAR=2025;
const RECENT_SERVICE='https://di-worldpop.img.arcgis.com/arcgis/rest/services/WP2_TotalPop_2025/ImageServer';
const ARCGIS_BASE='https://worldpop.arcgis.com/arcgis/rest/services/WorldPop_Total_Population_';
const FALLBACK_YEAR=2020;
const cache=new Map();

// ArcGIS expects clockwise outer rings and counterclockwise holes.
function arcgisRings(geometry){
  const polygons=geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates;
  return polygons.flatMap(poly=>poly.map((ring,index)=>{
    let signed=0;
    for(let i=0;i<ring.length-1;i++)signed+=ring[i][0]*ring[i+1][1]-ring[i+1][0]*ring[i][1];
    const clockwise=signed<0;
    return clockwise===(index===0)?ring:[...ring].reverse();
  }));
}

export async function countPopulation(geometry,signal,onProgress){
  const resolution='1km';
  const key=`${POPULATION_YEAR}:${resolution}:${JSON.stringify(geometry)}`;
  if(cache.has(key))return cache.get(key);
  try{
    const result=await countRecentPopulation(geometry,signal,onProgress);
    cache.set(key,result);
    return result;
  }catch(error){
    if(signal.aborted)throw error;
    onProgress('Newer population data is unavailable here. Trying the 2020 service…');
    const result=await countArcgisPopulation(geometry,resolution,signal);
    cache.set(key,result);
    return result;
  }
}

async function countRecentPopulation(geometry,signal,onProgress){
  onProgress(`Counting people with WorldPop Global2 ${POPULATION_YEAR} data…`);
  return readArcgisImageService(RECENT_SERVICE,geometry,'1km',POPULATION_YEAR,'WorldPop Global2',signal);
}

async function countArcgisPopulation(geometry,resolution,signal){
  return readArcgisImageService(`${ARCGIS_BASE}${resolution}/ImageServer`,geometry,resolution,FALLBACK_YEAR,'WorldPop',signal,Date.UTC(FALLBACK_YEAR,0,1));
}

async function readArcgisImageService(url,geometry,resolution,year,source,signal,time){
  const pixelSize=resolution==='1km'?0.0083333333:0.0008333323579634333;
  const body=new URLSearchParams({
    f:'json',geometryType:'esriGeometryPolygon',
    geometry:JSON.stringify({rings:arcgisRings(geometry),spatialReference:{wkid:4326}}),
    pixelSize:JSON.stringify({x:pixelSize,y:pixelSize,spatialReference:{wkid:4326}})
  });
  if(time)body.set('time',String(time));
  const response=await fetch(`${url}/computeStatisticsHistograms`,{
    method:'POST',body,signal:AbortSignal.any([signal,AbortSignal.timeout(90000)])
  });
  if(!response.ok)throw Error('Population service is unavailable. Try again later.');
  const data=await response.json();
  if(data.error)throw Error('Population data could not be calculated. Try a smaller area or retry later.');
  const stats=data.statistics?.[0];
  if(!stats||!Number.isFinite(stats.sum)||stats.sum<0||!stats.count)throw Error('No population data is available for this area.');
  if(stats.skipX!==1||stats.skipY!==1)throw Error('Population service returned a sampled count. Try a smaller area.');
  return {total:Math.round(stats.sum),resolution,year,source};
}
