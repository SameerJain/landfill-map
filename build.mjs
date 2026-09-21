import {build} from 'esbuild';
import {copyFile} from 'node:fs/promises';
await build({entryPoints:['src/app.js','src/worker.js'],bundle:true,minify:true,outdir:'dist'});
for(const file of ['maplibre-gl-worker.mjs','maplibre-gl-shared.mjs'])await copyFile('node_modules/maplibre-gl/dist/'+file,'dist/'+file);
