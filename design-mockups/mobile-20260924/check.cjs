const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),lib=require('lucide-react');
const source='C:/Users/PC/.codex/visualizations/2026/09/21/01a0c3c8-81bd-7ee3-95f9-69a4ac1a8429';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
app.setPath('userData',fs.mkdtempSync(path.join(os.tmpdir(),'sali-mobile-draft-')));app.disableHardwareAcceleration();app.on('window-all-closed',()=>{});
let win;const errors=[],results=[];
app.whenReady().then(async()=>{try{
 for(const design of (process.argv.includes('--netflix')?['netflix']:process.argv.includes('--mono')?['mono']:process.argv.includes('--kadraj')?['kadraj']:['nocturne','frame'])){
  const fragment=fs.readFileSync(path.join(source,'mobile-'+design+'.html'),'utf8');
  const scripts=[...fragment.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]);for(const s of scripts)new Function(s);
  const names=['signal','wifi','battery-full','search','user-round','play','pause','arrow-up-right','check','house','bookmark','bookmark-check','arrow-left','rotate-ccw','rotate-cw','volume-2','captions','gauge','x','cast','download','bell','plus','chevron-down','panels-top-left','film','info','smile'];
  const icons=Object.fromEntries(names.map(n=>[n,renderToStaticMarkup(React.createElement(lib[n.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join('')],{size:20}))]));
  const shim=`<script>const iconMap=${JSON.stringify(icons)};window.lucide={createIcons(){document.querySelectorAll('i[data-lucide]').forEach(n=>{n.outerHTML=iconMap[n.dataset.lucide]||''})}};<\/script>`;
  const target=path.join(__dirname,'preview-'+design+'.html');
  fs.writeFileSync(target,'<!doctype html><html lang="tr"><head><meta charset="utf-8"><style>html{color-scheme:dark}body{margin:0;background:#171b20}</style></head><body>'+shim+fragment+'</body></html>');
  win=new BrowserWindow({width:736,height:1300,show:false,useContentSize:true,webPreferences:{offscreen:true,backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});
  win.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message)});
  const run=s=>win.webContents.executeJavaScript(s,true);
  await win.loadFile(target);await wait(400);
  assert.ok(await run("[...document.images].every(i=>i.complete&&i.naturalWidth>0)"),'all artwork loaded');
  for(const width of [736,390,320]){
   win.setContentSize(width,1300);await wait(100);
   assert.ok(await run('document.documentElement.scrollWidth<=innerWidth'),`${design} overflow at ${width}`);
  }
  win.setContentSize(736,design==='netflix'?1500:1300);await wait(100);
  fs.writeFileSync(path.join(__dirname,design+'-home.png'),(await win.webContents.capturePage()).toPNG());
  if(design==='netflix'){
   await run("document.querySelector('.bottom-nav [data-action=list]').click()");
   assert.ok(await run("Boolean(document.querySelector('.clip-stage'))"),'clips navigation');
   await run("document.querySelector('.bottom-nav [data-action=search]').click()");
   assert.ok(await run("Boolean(document.querySelector('.search-box'))"),'search navigation');
   await run("document.querySelector('.bottom-nav [data-action=profile]').click()");
   assert.ok(await run("Boolean(document.querySelector('.profile-row'))"),'profile navigation');
   await run("document.querySelector('.bottom-nav [data-action=home]').click()");
   await run("document.querySelector('[data-sheet=categories]').click()");
   assert.ok(await run("document.querySelector('[role=dialog]').getAttribute('aria-label')==='Kategoriler'"));
   await run("document.querySelector('[data-action=close-sheet]').click()");
  }
  await run("document.querySelector('[data-view=detail]').click()");
  assert.ok(await run("Boolean(document.querySelector('.detail-copy'))"));
  await run("document.querySelector('[data-action=bookmark]').click()");
  assert.ok(await run("document.querySelector('[data-action=bookmark]').getAttribute('aria-pressed')==='true'"));
  await run("document.querySelector('[data-view=player]').click()");
  await run("document.querySelector('[data-sheet=subtitle]').click()");
  assert.ok(await run("Boolean(document.querySelector('[role=dialog]'))"));
  const choose=async value=>run(`(()=>{const e=document.querySelector('input[type=radio][value="${value}"]');e.checked=true;e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await choose('English');
  await run("document.querySelector('[data-action=close-sheet]').click()");
  assert.ok(await run("document.querySelector('[data-sheet=subtitle] small').textContent==='English'"));
  await run("document.querySelector('[data-sheet=audio]').click()");await choose('English');
  await run("document.querySelector('[data-action=close-sheet]').click()");
  assert.ok(await run("document.querySelector('[data-sheet=audio] small').textContent==='English'"));
  await run("document.querySelector('[data-sheet=speed]').click()");await choose('1.5×');
  await run("document.querySelector('[data-action=close-sheet]').click()");
  assert.ok(await run("document.querySelector('[data-sheet=speed] small').textContent==='1.5×'"));
  await run("document.querySelector('[data-action=pause]').click()");
  assert.ok(await run("document.querySelector('[data-action=pause]').getAttribute('aria-label')==='Duraklat'"));
  await run("document.querySelector('[data-seek=\"10\"]').click()");
  assert.ok(await run("document.querySelector('.elapsed').textContent==='14:13'"));
  await run("document.querySelector('[data-sheet=subtitle]').click()");
  fs.writeFileSync(path.join(__dirname,design+'-subtitle.png'),(await win.webContents.capturePage()).toPNG());
  for(const width of [390,320]){win.setContentSize(width,1300);await wait(80);assert.ok(await run("(()=>{const r=document.querySelector('.sheet').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()"));}
  results.push({design,artworkLoaded:true,widths:[736,390,320],detail:true,bookmark:true,subtitleSelection:true,audioSelection:true,speed:true,playPause:true,seek:true,menuFits:true});
  win.destroy();
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(path.join(__dirname,'checks.json'),JSON.stringify({ok:true,results,errors},null,2));console.log(JSON.stringify({ok:true,results}));
}catch(e){console.error(e);process.exitCode=1;}finally{if(win&&!win.isDestroyed())win.destroy();app.exit(process.exitCode||0)}});
