const {app, BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const ts = require('typescript');
const output = path.resolve('release/diagnostics/menu-performance');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-grid-test-')));

function testLogoCache() {
  const source = fs.readFileSync('src/components/StudioLogo.tsx','utf8');
  const start = source.indexOf('const logoLightnessCache');
  const end = source.indexOf('const StudioLogoComponent', start);
  let reads = 0, fail = false, shade = 0;
  const context = { document:{createElement:()=>({ getContext:()=>({drawImage(){},getImageData(){
    reads++; if(fail) throw Error('tainted canvas');
    return {data:new Uint8ClampedArray(Array.from({length:100},()=>[shade,shade,shade,255]).flat())};
  }})})}};
  vm.createContext(context);
  vm.runInContext(ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
  const image = src=>({currentSrc:src,naturalWidth:10,naturalHeight:10});
  assert.equal(context.shouldLightenStudioLogo(image('dark')),true);
  for(let i=0;i<100;i++)assert.equal(context.shouldLightenStudioLogo(image('dark')),true);
  assert.equal(reads,1, 'same asset must be analyzed once');
  shade=255; assert.equal(context.shouldLightenStudioLogo(image('bright')),false);
  assert.equal(context.shouldLightenStudioLogo(image('bright')),false);
  assert.equal(reads,2, 'false results must also be cached');
  fail=true;assert.equal(context.shouldLightenStudioLogo(image('retry')),false);
  fail=false;shade=0;assert.equal(context.shouldLightenStudioLogo(image('retry')),true);
  for(let i=0;i<140;i++)context.shouldLightenStudioLogo(image('asset-'+i));
  assert.equal(vm.runInContext('logoLightnessCache.size',context),128);
  return {repeatedLoads:101,pixelReads:1,brightLogo:true,taintedRetry:true,boundedCache:true};
}

app.whenReady().then(async()=>{
  let win;
  try {
    fs.mkdirSync(output,{recursive:true});
    const logo = testLogoCache();
    const entry = `
import React,{Profiler} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {MediaGrid} from './src/components/MediaGrid';
import {MediaCard} from './src/components/MediaCard';
const root=createRoot(document.getElementById('root'));
const poster='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="217" height="310"><rect width="217" height="310" fill="#17392e"/></svg>');
const all=Array.from({length:1200},(_,i)=>({id:'movie-'+i,title:'Film '+i,type:'movie',posterUrl:poster,backdropUrl:poster,rating:8,year:2020,runtime:'2s',overview:''}));
let durations=[],selection=null,items=all,columns=6;
function render(mode,focus,version=1){flushSync(()=>root.render(<Profiler id="grid" onRender={(_,phase,duration)=>{if(phase!=='mount')durations.push(duration)}}><div data-grid style={{display:'grid',gridTemplateColumns:'repeat('+columns+',217px)',gap:24}}>{mode==='optimized'?<MediaGrid items={items} columns={columns} focusedIndex={focus} onSelectMedia={m=>selection={id:m.id,version}}/>:items.map((m,i)=><MediaCard key={m.id} media={m} isFocused={i===focus} id={i===focus?'is-focused-card':undefined} onClick={()=>selection={id:m.id,version}}/>)}</div></Profiler>));}
const snapshot=()=>{const cards=[...document.querySelector('[data-grid]').children];return {count:cards.length,focus:document.querySelector('#is-focused-card')?.querySelector('img')?.alt,rects:[0,5,6,1199].filter(i=>cards[i]).map(i=>{const r=cards[i].getBoundingClientRect();return [r.x,r.y,r.width,r.height]})}};
window.fixture={render,snapshot,setColumns:v=>columns=v,resetItems:()=>items=all,filter:()=>items=all.slice(1100).reverse(),take:()=>{const d=durations;durations=[];return d},selection:()=>selection};
`;
    const bundle = require('esbuild').buildSync({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"development"'}}).outputFiles[0].text;
    fs.writeFileSync(path.join(output,'fixture.js'),bundle);
    const css=fs.readdirSync('dist/assets').filter(x=>/^index-.*\.css$/.test(x)).map(x=>fs.readFileSync(path.join('dist/assets',x),'utf8')).join('\n');
    fs.writeFileSync(path.join(output,'fixture.html'),`<!doctype html><style>${css}body{margin:0;background:#050505}</style><div id="root"></div><script src="fixture.js"></script>`);
    win=new BrowserWindow({width:1500,height:900,show:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
    await win.loadFile(path.join(output,'fixture.html'));
    const run=code=>win.webContents.executeJavaScript(code);
    const result={logo,grids:{}};
    await run(`fixture.render('baseline',0);document.querySelectorAll('[data-grid] > *').forEach(card=>card.style.contentVisibility='visible')`);
    await run(`document.fonts.ready.then(()=>true)`);
    await new Promise(resolve=>setTimeout(resolve,500));
    const beforeImage=await win.webContents.capturePage();
    await run(`fixture.render('optimized',0)`);
    await new Promise(resolve=>setTimeout(resolve,500));
    const afterImage=await win.webContents.capturePage();
    fs.writeFileSync(path.join(output,'grid-before.png'),beforeImage.toPNG());
    fs.writeFileSync(path.join(output,'grid-after.png'),afterImage.toPNG());
    assert.ok(beforeImage.toBitmap().equals(afterImage.toBitmap()),'visible grid pixels must stay identical');
    result.identicalVisiblePixels=true;
    for(const mode of ['baseline','optimized']) {
      result.grids[mode]=await run(`(async()=>{fixture.resetItems();fixture.setColumns(6);fixture.render('${mode}',0);await new Promise(r=>setTimeout(r,100));const first=fixture.snapshot();fixture.take();for(let i=1;i<=60;i++){fixture.render('${mode}',i);await new Promise(requestAnimationFrame);}const durations=fixture.take();return {first,last:fixture.snapshot(),totalMs:durations.reduce((a,b)=>a+b,0),updates:durations.length};})()`);
    }
    assert.deepEqual(result.grids.optimized.first,result.grids.baseline.first,'same grid geometry and all 1200 posters');
    assert.deepEqual(result.grids.optimized.last,result.grids.baseline.last,'same focus and geometry after 60 arrows');
    const checks=await run(`(()=>{fixture.render('optimized',60,2);document.querySelector('#is-focused-card').click();const callback=fixture.selection();fixture.setColumns(3);fixture.render('optimized',60);const resized=fixture.snapshot();fixture.filter();fixture.render('optimized',99);const filtered=fixture.snapshot();fixture.render('optimized',-1);const cleared=fixture.snapshot();return {callback,resized,filtered,cleared};})()`);
    assert.deepEqual(checks.callback,{id:'movie-60',version:2},'latest callback reaches memoized card');
    assert.equal(checks.resized.focus,'Film 60');assert.equal(checks.filtered.focus,'Film 1100');assert.equal(checks.filtered.count,100);assert.equal(checks.cleared.focus,undefined);
    result.checks={callback:true,resize:true,filter:true,focusClear:true,allCardsRetained:true};
    // Timings are evidence, not a pass/fail gate that fluctuates with system load.
    result.reconciliationReductionPercent=100*(1-result.grids.optimized.totalMs/result.grids.baseline.totalMs);
    result.ok=true;
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(result,null,2));
    win.destroy();app.exit(0);
  } catch(error) {fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({ok:false,error:String(error),stack:error.stack},null,2));win?.destroy();app.exit(1);}
});
