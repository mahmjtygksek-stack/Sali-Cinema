// Isolated Electron renderer, real Home/input/scroll code; never opens playback.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const output = path.resolve(process.env.SALI_ROW_REPORT || 'release/diagnostics/home-row-before');
const verify = process.argv.includes('--verify');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-row-test-')));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function serveBuild() {
  const roots = [process.env.SALI_ROW_BUILD || 'dist', 'public'].map(p => path.resolve(p));
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const upstream = http.request(`http://127.0.0.1:3210${req.url}`, { method: req.method, headers: req.headers }, response => {
        res.writeHead(response.statusCode, response.headers); response.pipe(res);
      });
      upstream.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(upstream); return;
    }
    const relative = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = roots.map(root => path.resolve(root, relative)).find(p => roots.some(root => p.startsWith(root + path.sep)) && fs.existsSync(p) && fs.statSync(p).isFile());
    if (!file) { res.writeHead(404); res.end(); return; }
    const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream';
    res.setHeader('Content-Type', type); fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/` };
}

app.whenReady().then(async () => {
  let win, server;
  const report = { scenarios: [], errors: [] };
  try {
    fs.mkdirSync(output, { recursive: true });
    let url = 'http://127.0.0.1:3210/';
    if (process.argv.includes('--source')) { const served = await serveBuild(); server = served.server; url = served.url; }
    win = new BrowserWindow({ width: 1600, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
    const wc = win.webContents;
    wc.on('console-message', (_event, level, message) => { if (level === 3) report.errors.push(message); });
    const run = code => wc.executeJavaScript(code);
    const key = keyCode => { wc.sendInputEvent({ type: 'keyDown', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
    await win.loadURL(url);
    wc.setZoomFactor(1.5);
    for (let i = 0; i < 100; i++) {
      if (await run(`document.querySelectorAll('.sali-home-row').length === 5 && !!document.querySelector('#is-focused-card')`)) break;
      await wait(200);
    }
    await wait(3500);
    await run(`document.fonts.ready.then(()=>true)`);
    wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Performance.enable');
    await wc.debugger.sendCommand('Profiler.enable');
    const snapshotCode = `(() => {
      const container=document.querySelector('#launcher-scroll-viewport'), focus=document.querySelector('#is-focused-card'), rows=[...document.querySelectorAll('.sali-home-row')], row=focus?.closest('.sali-home-row')||rows.find(r=>r.classList.contains('opacity-100'));
      if(!container||!row)throw Error('Home focus missing');
      const c=container.getBoundingClientRect(),r=row.getBoundingClientRect(),scale=c.height/container.offsetHeight;
      return {viewport:[innerWidth,innerHeight,devicePixelRatio],scale,scrollTop:container.scrollTop,row:rows.indexOf(row),rowTop:(r.top-c.top)/scale,inset:Math.max(rows.indexOf(row)===2&&innerWidth<=900?84:28,container.clientHeight*.055),focus:focus?.querySelector('img')?.alt,images:[...row.querySelectorAll('img')].slice(0,4).map(i=>({src:i.currentSrc||i.src,loaded:i.complete&&i.naturalWidth>0})),rendered:rows.slice(0,2).map(r=>[...r.querySelectorAll('[class*="focused-card-index-"]')].map(c=>[...c.classList].find(c=>c.startsWith('focused-card-index-'))))};
    })()`;
    report.initial = await run(snapshotCode);
    let prepareNative;
    if (process.argv.includes('--prepare')) {
      const main=fs.readFileSync(process.env.SALI_ROW_MAIN || 'desktop/main.cjs','utf8'),start=main.indexOf('const prepareHomeNavigationSurfaces ='),end=main.indexOf('const runSmokeValidation =',start);
      const context={Date,delay:wait,console};vm.createContext(context);vm.runInContext(main.slice(start,end)+'globalThis.prepare=prepareHomeNavigationSurfaces;',context);
      prepareNative=context.prepare;
      await context.prepare(win);const prepared=await run(snapshotCode);
      assert.equal(win.isVisible(),false);assert.equal(prepared.row,0);assert.equal(prepared.scrollTop,0);assert.equal(prepared.focus,report.initial.focus,'hidden preparation preserves focus');
      report.preparation={hidden:true,focusPreserved:true,scrollRestored:true};
      if (verify) { let touched=false; await prepareNative({isDestroyed:()=>false,isVisible:()=>true,webContents:{executeJavaScript:()=>{touched=true;return Promise.resolve(0);}}});assert.equal(touched,false,'visible window skips preparation');report.preparation.visibleSkipped=true; }
    }
    async function transition(name, keyCode, screenshot = false) {
      let traceComplete;
      if (process.argv.includes('--trace') && name === 'movies-to-shows-cold') {
        traceComplete = new Promise(resolve => {
          const listener = (_event, method, params) => {
            if (method === 'Tracing.tracingComplete') { wc.debugger.removeListener('message',listener);resolve(params.stream); }
          };
          wc.debugger.on('message', listener);
        });
        await wc.debugger.sendCommand('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline,cc,gpu,blink.user_timing',transferMode:'ReturnAsStream'});
      }
      const before = await wc.debugger.sendCommand('Performance.getMetrics');
      await wc.debugger.sendCommand('Profiler.start');
      await run(`window.__rowPerf={frames:[],tasks:[],removed:0,added:0,scrolls:[]};window.__rowLast=0;
        window.__rowRaf=requestAnimationFrame(function frame(t){if(window.__rowLast)window.__rowPerf.frames.push(t-window.__rowLast);window.__rowLast=t;window.__rowPerf.scrolls.push(document.querySelector('#launcher-scroll-viewport').scrollTop);window.__rowRaf=requestAnimationFrame(frame)});
        window.__rowTasks=new PerformanceObserver(l=>window.__rowPerf.tasks.push(...l.getEntries().map(e=>e.duration)));window.__rowTasks.observe({type:'longtask'});
        window.__rowMut=new MutationObserver(records=>{for(const r of records){window.__rowPerf.removed+=[...r.removedNodes].filter(n=>n.nodeType===1&&n.className?.includes?.('focused-card-index-')).length;window.__rowPerf.added+=[...r.addedNodes].filter(n=>n.nodeType===1&&n.className?.includes?.('focused-card-index-')).length;}});window.__rowMut.observe(document.querySelector('.sali-home-rows-deck'),{subtree:true,childList:true});`);
      key(keyCode); await wait(650);
      const stats = await run(`cancelAnimationFrame(window.__rowRaf);window.__rowTasks.disconnect();window.__rowMut.disconnect();window.__rowPerf`);
      const snapshot = await run(snapshotCode);
      const after = await wc.debugger.sendCommand('Performance.getMetrics');
      const { profile } = await wc.debugger.sendCommand('Profiler.stop');
      if (traceComplete) {
        await wc.debugger.sendCommand('Tracing.end');const stream=await traceComplete;let trace='';
        while (true) { const chunk=await wc.debugger.sendCommand('IO.read',{handle:stream});trace+=chunk.base64Encoded?Buffer.from(chunk.data,'base64').toString():chunk.data;if(chunk.eof)break; }
        await wc.debugger.sendCommand('IO.close',{handle:stream});fs.writeFileSync(path.join(output,'cold-trace.json'),trace);
        const totals = new Map();
        for(const e of JSON.parse(trace).traceEvents)if(e.ph==='X'&&e.dur&&/Raster|Paint|Decode|Draw|Commit|Layout|Scroll|VSync|Image/.test(e.name)){const t=totals.get(e.name)||{name:e.name,count:0,totalMs:0,maxMs:0};t.count++;t.totalMs+=e.dur/1000;t.maxMs=Math.max(t.maxMs,e.dur/1000);totals.set(e.name,t);}
        report.trace=Array.from(totals.values()).sort((a,b)=>b.totalMs-a.totalMs).slice(0,25);
      }
      const counts = new Map(); for (const id of profile.samples || []) counts.set(id, (counts.get(id) || 0) + 1);
      const frames = stats.frames.slice().sort((a,b)=>a-b);
      const entry = { name, ...snapshot, added:stats.added,removed:stats.removed,p95:frames[Math.floor(frames.length*.95)],maxFrame:frames.at(-1),over34:frames.filter(f=>f>34).length,longTasks:stats.tasks,metrics:Object.fromEntries(after.metrics.filter(m=>/Duration$|Count$/.test(m.name)).map(m=>[m.name,m.value-(before.metrics.find(b=>b.name===m.name)?.value||0)])),top:profile.nodes.map(n=>({name:n.callFrame.functionName,url:n.callFrame.url.split('/').pop(),samples:counts.get(n.id)||0})).sort((a,b)=>b.samples-a.samples).slice(0,12) };
      report.scenarios.push(entry);
      if (screenshot) fs.writeFileSync(path.join(output, name+'.png'),(await wc.capturePage()).toPNG());
      if (verify && snapshot.row > 0) assert.ok(Math.abs(snapshot.rowTop-snapshot.inset)<2, `${name}: row alignment ${snapshot.rowTop}, expected ${snapshot.inset}`);
      return entry;
    }
    await transition('movies-to-shows-cold', 'Down', true);
    await transition('shows-to-movies', 'Up');
    await transition('movies-to-shows-warm', 'Down');
    await transition('shows-to-movies-repeat', 'Up');
    for (let i=0;i<14;i++) { key('Right'); await wait(65); }
    await wait(450);
    report.deepMovie = await run(snapshotCode);
    const deep = await transition('deep-movies-to-shows', 'Down');
    if (verify) { assert.equal(deep.removed,0,'leaving a deep shelf must retain its visible cards'); assert.equal(deep.added,0); }
    await transition('shows-to-series', 'Down', true);
    await transition('series-to-shows', 'Up');
    for(let i=0;i<6;i++) { key(i%2?'Down':'Up'); await wait(35); }
    await wait(650);
    report.rapid = await run(snapshotCode);
    if (verify) assert.ok(Math.abs(report.rapid.rowTop-report.rapid.inset)<2, 'rapid reversals settle at the current row');
    win.setSize(1300,850); await wait(650); // viewport <=900: original touch layout/scale 1
    await transition('mobile-width-to-movies', 'Up');
    await transition('mobile-width-to-shows', 'Down');
    if (prepareNative && verify) {
      const originalCapture=wc.capturePage.bind(wc);let failOnce=true;
      wc.capturePage=async()=>{if(failOnce){failOnce=false;throw Error('simulated capture failure');}return originalCapture();};
      await prepareNative(win);wc.capturePage=originalCapture;assert.equal((await run(snapshotCode)).scrollTop,0,'capture failure restores viewport');report.preparation.failureRestored=true;
    }
    report.ok = true;
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    win.destroy(); server?.close(); app.exit(0);
  } catch(error) { report.ok=false;report.error=String(error);report.stack=error.stack;fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));win?.destroy();server?.close();app.exit(1); }
});
