import fs from 'node:fs';
import path from 'node:path';
const dir=path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
const root=path.resolve(dir,'../..');
const out='C:/Users/PC/.codex/visualizations/2026/09/21/01a0c3c8-81bd-7ee3-95f9-69a4ac1a8429';
const template=fs.readFileSync(path.join(dir,'concept-template.html'),'utf8');
const assets={interstellar:'public/netflix/backdrops/movie-008-interstellar.jpg',dune:'public/netflix/backdrops/movie-028-dune.jpg',dunePoster:'public/film-series/posters/079-dune.jpg',lotr:'public/film-series/posters/001-yüzüklerin-efendisi.jpg'};
const images=Object.fromEntries(Object.entries(assets).map(([key,file])=>[key,'data:image/jpeg;base64,'+fs.readFileSync(path.join(root,file)).toString('base64')]));
if(process.argv.includes('--kadraj'))images.featurePoster='data:image/jpeg;base64,'+fs.readFileSync(path.join(root,'public/netflix/posters/movie-028-dune.jpg')).toString('base64');
if(process.argv.includes('--netflix'))images.moviePoster='data:image/jpeg;base64,'+fs.readFileSync(path.join(root,'public/netflix/posters/movie-008-interstellar.jpg')).toString('base64');
const concepts=process.argv.includes('--netflix')?[['05','netflix','Netflix mobil']]:process.argv.includes('--mono')?[['04','mono','Mono']]:process.argv.includes('--kadraj')?[['03','kadraj','Kadraj']]:[['01','nocturne','Nocturne'],['02','frame','Frame']];
for(const [number,design,name] of concepts){
  const selectedTemplate=design==='netflix'?fs.readFileSync(path.join(dir,'concept-netflix.html'),'utf8'):design==='mono'?fs.readFileSync(path.join(dir,'concept-mono.html'),'utf8'):design==='kadraj'?fs.readFileSync(path.join(dir,'concept-kadraj.html'),'utf8')
    .replace("img(images.dunePoster,'Dune afişi')","img(images.featurePoster,'Dune afişi')")
    .replaceAll('10140','9300').replaceAll('2:49:00','2:35:00')
    .replace("frame?'Frame · Açık':'Nocturne · Koyu'","'Kadraj · Kömür ve mercan'"):template;
  const html=selectedTemplate.replaceAll('@@ROOT@@','mobile-'+design).replaceAll('@@DESIGN@@',design).replaceAll('@@NAME@@',name).replaceAll('@@NUMBER@@',number).replace('@@IMAGES@@',JSON.stringify(images));
  if(Buffer.byteLength(html)>=1024*1024)throw Error('Fragment exceeds 1 MiB');
  if(html.includes('@@'))throw Error('Unresolved template token');
  const target=path.join(out,'mobile-'+design+'.html');
  fs.writeFileSync(target,html);
  console.log(JSON.stringify({path:target,bytes:Buffer.byteLength(html)}));
}
