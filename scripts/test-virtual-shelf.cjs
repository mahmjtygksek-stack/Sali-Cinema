const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const output = path.resolve('release/diagnostics/virtual-shelf');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-shelf-test-')));
app.whenReady().then(async () => {
  let win;
  try {
    fs.mkdirSync(output,{recursive:true});
    const hasBaseline = fs.existsSync(path.join(output,'CardBaseline.tsx'));
    const entry = `
      import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
      import {VirtualShelf} from './src/components/VirtualShelf';
      import {MediaCard} from './src/components/MediaCard';
      import {MediaCard as BaselineCard} from '${hasBaseline ? './release/diagnostics/virtual-shelf/CardBaseline' : './src/components/MediaCard'}';
      const root=createRoot(document.getElementById('root'));
      const poster='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="217" height="310"><rect width="217" height="310" fill="#17392e"/></svg>');
      const all=Array.from({length:120},(_,i)=>({id:'m-'+i,title:'Film '+i,type:'movie',posterUrl:poster,backdropUrl:poster,rating:8,year:2020,runtime:'2s',overview:''}));
      let items=all, rowId='test', selection;
      const render=(focus,active,layout='landscape')=>flushSync(()=>root.render(<div style={{width:900}}><VirtualShelf rowId={rowId} items={items} focusedIndex={focus} isRowFocused={active} layout={layout} threshold={8} onSelectMedia={m=>selection=m.id}/></div>));
      const cards=()=>[...document.querySelectorAll('[class*="focused-card-index-"]')];
      window.fixture={render,cards,selection:()=>selection,replace:()=>items=all.slice(0,40).reverse(),row:()=>rowId='other',few:()=>items=all.slice(0,3),empty:()=>items=[],remember:()=>window.saved=cards(),unchanged:()=>cards().every((c,i)=>c===window.saved[i]),indices:()=>cards().map(c=>Number(c.className.match(/index-([0-9]+)/)[1])),scroll:left=>{const c=document.querySelector('.overflow-x-auto');c.scrollLeft=left;c.dispatchEvent(new Event('scroll',{bubbles:true}));},frame:()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))};
      window.fixture.card=(baseline,layout,active)=>{const Card=baseline?BaselineCard:MediaCard;flushSync(()=>root.render(<div style={{padding:60}}><Card media={all[0]} layout={layout} isFocused={active} onClick={()=>{}}/></div>))};
    `;
    const js=require('esbuild').buildSync({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',define:{'process.env.NODE_ENV':'"development"'}}).outputFiles[0].text;
    const css=fs.readdirSync('dist/assets').filter(f=>/^index-.*\.css$/.test(f)).map(f=>fs.readFileSync(path.join('dist/assets',f),'utf8')).join('\n');
    fs.writeFileSync(path.join(output,'fixture.js'),js);
    fs.writeFileSync(path.join(output,'fixture.html'),`<!doctype html><style>${css}body{margin:0}</style><div id="root"></div><script src="fixture.js"></script>`);
    win=new BrowserWindow({width:1200,height:800,show:false,webPreferences:{offscreen:true,backgroundThrottling:false}});
    await win.loadFile(path.join(output,'fixture.html'));const run=c=>win.webContents.executeJavaScript(c);
    await run(`fixture.render(14,true);fixture.remember();fixture.render(0,false)`);
    assert.equal(await run('fixture.unchanged()'),true,'blur keeps the exact same card DOM');
    assert.equal(await run(`document.querySelectorAll('#is-focused-card').length`),0);
    await run(`fixture.scroll(12*450);fixture.frame()`);
    assert.equal(await run('fixture.unchanged()'),true,'late glide events keep a covered window');
    await run(`fixture.scroll(70*450);fixture.frame()`);
    assert.ok((await run('fixture.indices()')).includes(70),'inactive touch scroll renders incoming items');
    await run(`fixture.render(0,true);fixture.frame()`);
    assert.equal(await run(`document.querySelector('#is-focused-card img').alt`),'Film 0','return preserves App column-zero behavior');
    await run(`fixture.render(60,true);fixture.render(0,false);fixture.replace();fixture.render(0,false);fixture.frame()`);
    assert.equal((await run('fixture.indices()'))[0],0,'new dataset resets parked window');
    await run(`fixture.render(20,true);fixture.render(0,false);fixture.row();fixture.render(0,false);fixture.frame()`);
    assert.equal((await run('fixture.indices()'))[0],0,'new row resets parked window');
    await run(`fixture.render(15,true,'poster');fixture.remember();fixture.render(0,false,'poster');fixture.frame()`);
    assert.equal(await run('fixture.unchanged()'),true,'poster window also survives blur');
    await run(`fixture.few();fixture.render(1,true,'poster');fixture.frame();document.querySelector('#is-focused-card').click()`);
    assert.equal(await run('fixture.cards().length'),3);assert.equal(await run('fixture.selection()'),'m-1');
    assert.equal(await run(`document.querySelector('#is-focused-card').getBoundingClientRect().width`),217);
    assert.equal(await run(`document.querySelector('#is-focused-card img').sizes`),'217px');
    await run(`fixture.render(1,true,'landscape')`);
    assert.equal(await run(`document.querySelector('#is-focused-card').getBoundingClientRect().width`),410);
    assert.equal(await run(`document.querySelector('#is-focused-card img').sizes`),'(min-width: 522px) 410px, calc(100vw - 7rem)');
    await run(`fixture.empty();fixture.render(0,false);fixture.frame()`);assert.equal(await run('fixture.cards().length'),0);
    const pixels=[];
    if(hasBaseline)for(const layout of ['poster','landscape'])for(const active of [true,false]){
      await run(`fixture.card(true,${JSON.stringify(layout)},${active});document.fonts.ready.then(()=>true)`);await new Promise(r=>setTimeout(r,350));const old=await win.webContents.capturePage();
      await run(`fixture.card(false,${JSON.stringify(layout)},${active})`);await new Promise(r=>setTimeout(r,350));const next=await win.webContents.capturePage();
      fs.writeFileSync(path.join(output,layout+'-'+active+'-before.png'),old.toPNG());fs.writeFileSync(path.join(output,layout+'-'+active+'-after.png'),next.toPNG());
      const before=old.toBitmap(),after=next.toBitmap();let different=0,max=0;for(let i=0;i<before.length;i++){const d=Math.abs(before[i]-after[i]);if(d){different++;max=Math.max(max,d);}}pixels.push({layout,active,different,max});
      assert.ok(different===0,`${layout}/${active} final pixels differ: ${different}, max ${max}`);
    }
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({ok:true,pixels,hasBaseline,checks:['deep blur DOM identity','late glide','inactive touch scroll','column-zero return','dataset/row reset','poster blur','small/empty lists','selection','exact card dimensions and responsive sizes',...(hasBaseline?['focus and unfocused final pixels']:[])]}));
    win.destroy();app.exit(0);
  } catch(error) {fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({ok:false,error:String(error),stack:error.stack}));win?.destroy();app.exit(1);}
});
