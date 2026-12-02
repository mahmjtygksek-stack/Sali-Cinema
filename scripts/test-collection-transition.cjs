// Targeted, isolated Electron renderer: real App route, focus and scroll code.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');
const output = path.resolve(process.env.SALI_COLLECTION_REPORT || 'release/diagnostics/collection-transition');
const baseline = process.argv.includes('--baseline');
const motion = process.argv.includes('--motion');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-collection-test-')));
app.on('window-all-closed', () => {});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function serveBuild() {
  const roots = [process.env.SALI_COLLECTION_BUILD || 'dist', 'public'].map(p => path.resolve(p));
  const movies = require('../public/catalogs/film-series.json').collections.flatMap(c => c.mediaItems || []).slice(0, 25);
  const shows = require('../public/catalogs/hbo.json').series.slice(0, 25);
  assert.ok(movies.length >= 8 && shows.length >= 8);
  const seed = Object.entries({ sali_tmdb_home_movies_v2: movies, sali_tmdb_home_shows_v2: shows })
    .map(([key, items]) => `localStorage.setItem(${JSON.stringify(key)},${JSON.stringify(JSON.stringify({createdAt:Date.now(),items})).replace(/</g,'\\u003c')});`).join('');
  let blocked = true;
  const pending = [];
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      // Read-only proxy: test profiles must never write to the installed app.
      if (req.method !== 'GET') { res.writeHead(405); res.end('{}'); return; }
      const upstream = http.get(`http://127.0.0.1:3210${req.url}`, response => {
        res.writeHead(response.statusCode, response.headers); response.pipe(res);
      });
      upstream.on('error', () => { res.writeHead(502); res.end('{}'); }); return;
    }
    const relative = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
    const file = roots.map(root => path.resolve(root, relative)).find(p => roots.some(root => p.startsWith(root + path.sep)) && fs.existsSync(p) && fs.statSync(p).isFile());
    if (!file) { res.writeHead(404); res.end(); return; }
    const respond = () => {
      if (res.destroyed) return;
      const type = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream';
      res.setHeader('Content-Type', type);
      if (relative === 'index.html') res.end(fs.readFileSync(file,'utf8').replace('<head>', `<head><script>${seed}</script>`));
      else fs.createReadStream(file).pipe(res);
    };
    if (blocked && /FilmSeriesAtlas-.*\.js$/.test(file)) pending.push(respond);
    else respond();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/`, release() { blocked = false; pending.splice(0).forEach(fn => fn()); }, held: () => pending.length };
}

app.whenReady().then(async () => {
  const report = { cases: [], errors: [] };
  let win, served;
  try {
    fs.mkdirSync(output, { recursive: true });
    for (const origin of ['home', 'archive']) {
      served = await serveBuild();
      win = new BrowserWindow({ width: 1600, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
      const wc = win.webContents;
      const run = code => wc.executeJavaScript(code);
      const key = keyCode => { wc.sendInputEvent({ type: 'keyDown', keyCode }); wc.sendInputEvent({ type: 'keyUp', keyCode }); };
      wc.on('console-message', (_event, level, message) => { if (level === 3 && !/405|Failed to load resource/.test(message)) report.errors.push(message); });
      const until = async (code, label) => {
        for (let i = 0; i < 100; i++) { if (await run(code)) return; await wait(100); }
        throw Error(`Timed out: ${label}`);
      };
      const snapshot = () => run(`(() => {
        const v=document.querySelector('#launcher-scroll-viewport'),a=document.querySelector('[data-film-series-interior]'),g=document.querySelector('[data-film-series-gallery]');
        return {scrollTop:v?.scrollTop,atlas:a?.dataset.filmSeriesInterior||null,home:!!document.querySelector('.sali-home-view'),gallery:!!g,selected:g?.querySelector('[data-film-series-selected]')?.getAttribute('data-film-series-card'),hero:document.querySelector('.sali-home-view h1')?.textContent,focused:document.querySelector('#is-focused-card img')?.alt||null,startupOverlay:Array.from(document.querySelector('.sali-app-shell')?.children||[]).some(e=>e.classList.contains('z-[999]'))};
      })()`);
      await win.loadURL(served.url); wc.setZoomFactor(1.5);
      await until(`document.querySelectorAll('.sali-home-row').length===5 && document.querySelector('[data-film-series-card="1"]')`, 'home data');
      await run(`document.fonts.ready.then(()=>true)`);
      key('Down'); await wait(500); key('Down'); await wait(650); key('Right'); await wait(200);
      if (origin === 'archive') {
        await run(`document.querySelector('.fso-all').click()`);
        await until(`!!document.querySelector('[data-sali-responsive-grid="collections"]')`, 'archive');
        key('Down'); await wait(400); key('Down'); await wait(650);
      }
      const before = await snapshot();
      assert.equal(before.startupOverlay, false, 'visible UI has finished startup');
      assert.ok(before.scrollTop > 100, `${origin}: begin in the scrolled collection shelf`);
      assert.ok(served.held() > 0, 'cold Atlas import is blocked');
      await run(`window.__collectionFrames=[];window.__collectionRaf=requestAnimationFrame(function frame(){const v=document.querySelector('#launcher-scroll-viewport'),a=document.querySelector('[data-film-series-interior]');window.__collectionFrames.push({top:v?.scrollTop,atlas:!!a,home:!!document.querySelector('.sali-home-view')});window.__collectionRaf=requestAnimationFrame(frame)});`);
      key('Return'); await wait(400);
      const pending = await snapshot();
      assert.equal(pending.startupOverlay, false, 'startup overlay cannot conceal the transition');
      const stayed = pending.atlas === null && Math.abs(pending.scrollTop - before.scrollTop) < 2 && pending.hero === before.hero && pending.selected === before.selected;
      fs.writeFileSync(path.join(output, `${origin}-pending.png`), (await wc.capturePage()).toPNG());
      served.release();
      await until(`!!document.querySelector('[data-film-series-interior]')`, 'Atlas commit');
      if (motion) {
        const entry = await run(`(() => {
          const root=document.querySelector('.fsa');
          window.__entryAnimations=root.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('fsa-enter'));
          const fade=window.__entryAnimations.find(a=>a.effect.target===root);
          if(!fade)throw Error('Atlas entry fade missing');
          window.__entryAnimations.forEach(a=>{a.pause();a.currentTime=0;});
          return {duration:fade.effect.getTiming().duration,opacity:Number(getComputedStyle(root).opacity),height:root.getBoundingClientRect().height,mapTransform:getComputedStyle(root.querySelector('.fsa-map')).transform};
        })()`);
        assert.ok(entry.duration>=300 && entry.duration<=600,'entry stays short'); assert.equal(entry.opacity,0);
        const middle = await run(`window.__entryAnimations.forEach(a=>a.currentTime=${entry.duration/2});({opacity:Number(getComputedStyle(document.querySelector('.fsa')).opacity),height:document.querySelector('.fsa').getBoundingClientRect().height,mapTransform:getComputedStyle(document.querySelector('.fsa-map')).transform})`);
        assert.ok(middle.opacity>0 && middle.opacity<1,'fade has an intermediate visible state'); assert.equal(middle.height,entry.height,'motion cannot resize the scene');
        await run(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`);
        fs.writeFileSync(path.join(output,`${origin}-entry-middle.png`),(await wc.capturePage()).toPNG());
        key('Right'); await wait(100);
        assert.equal(await run(`document.querySelector('[data-atlas-chapter="1"]').getAttribute('aria-current')`),'step','input remains enabled during entry');
        assert.equal(await run(`document.querySelector('.fsa').getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('fsa-enter')).every(a=>window.__entryAnimations.includes(a))`),true,'focus preserves current entry animation');
        key('Left'); await wait(100);
        const final = await run(`window.__entryAnimations.forEach(a=>a.finish());({opacity:Number(getComputedStyle(document.querySelector('.fsa')).opacity),height:document.querySelector('.fsa').getBoundingClientRect().height,mapTransform:getComputedStyle(document.querySelector('.fsa-map')).transform})`);
        assert.equal(final.opacity,1); assert.equal(final.mapTransform,'none'); assert.equal(final.height,entry.height);
        key('Right'); await wait(100);
        assert.equal(await run(`document.querySelector('[data-atlas-chapter="1"]').getAttribute('aria-current')`),'step','input remains enabled');
        assert.equal(await run(`document.querySelector('.fsa').getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('fsa-enter')).length`),0,'focus updates cannot restart entry');
        key('Left'); await wait(100);
        report.cases.push({name:`${origin}-entry-motion`,entry,middle,final,input:true,noReplay:true});
      }
      await wait(150);
      const after = await snapshot();
      const frames = await run(`cancelAnimationFrame(window.__collectionRaf);window.__collectionFrames`);
      const wrongFrames = frames.filter(f => !f.atlas && Math.abs(f.top - before.scrollTop) > 2).length;
      report.cases.push({name: `${origin}-cold`, before, pending, after, stayed, wrongFrames, frameCount: frames.length});
      assert.equal(after.scrollTop, 0, 'committed Atlas starts at the top');
      assert.equal(after.home, false, 'Home is absent in the committed route');
      if (!baseline) { assert.ok(stayed, `${origin}: pending route must preserve its original screen and scroll`); assert.equal(wrongFrames, 0, 'no unrelated screen between routes'); }
      fs.writeFileSync(path.join(output, `${origin}-atlas.png`), (await wc.capturePage()).toPNG());
      await run(`document.querySelector('.fsa-back').click()`); await wait(650);
      const returned = await snapshot();
      report.cases.at(-1).returned = returned;
      if (origin === 'home') {
        assert.equal(returned.selected, before.selected, 'Back restores the selected collection');
        assert.ok(Math.abs(returned.scrollTop - before.scrollTop) <= 3, 'Back restores the collection shelf (native scroll/DPR rounding)');
        // All eight orbit slots use the same route handler, including other series.
        const cards = await run(`Array.from(document.querySelectorAll('[data-film-series-card]'),b=>({index:b.dataset.filmSeriesCard,label:b.getAttribute('aria-label')}))`);
        const ids = new Set();
        for (const card of cards) {
          await run(`document.querySelector('[data-film-series-card="${card.index}"]').click()`);
          await until(`!!document.querySelector('[data-film-series-interior]')`, card.label);
          const state = await snapshot();
          assert.equal(state.scrollTop, 0); assert.equal(state.home, false); ids.add(state.atlas);
          report.cases.push({name:'home-warm',label:card.label,atlas:state.atlas});
          await run(`document.querySelector('.fsa-back').click()`); await wait(500);
          assert.equal((await snapshot()).selected, card.index);
        }
        assert.equal(ids.size, cards.length, 'each series opens its own route');
        // Open while the native Home glide is still running.
        key('Up'); await wait(650); key('Down'); await wait(25); key('Return');
        await until(`!!document.querySelector('[data-film-series-interior]')`, 'during glide'); await wait(650);
        assert.equal((await snapshot()).scrollTop, 0, 'old native glide cannot move the committed Atlas');
        report.cases.push({name:'in-flight-home-scroll',ok:true});
        if (motion) {
          wc.debugger.attach('1.3');
          await wc.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
          assert.equal(await run(`getComputedStyle(document.querySelector('.fsa')).animationName`),'none','reduced motion also disables root fade');
          await run(`document.querySelector('.fsa-back').click()`); await wait(650);
          await run(`document.querySelector('[data-film-series-card]').click()`);
          await until(`!!document.querySelector('.fsa')`, 'reduced motion entry');
          const reduced=await run(`({opacity:getComputedStyle(document.querySelector('.fsa')).opacity,animations:document.querySelector('.fsa').getAnimations({subtree:true}).length})`);
          assert.equal(reduced.opacity,'1'); assert.equal(reduced.animations,0);
          report.cases.push({name:'reduced-motion-entry',...reduced}); wc.debugger.detach();
        }
      } else assert.equal(returned.home, false, 'Back from archive stays in archive');
      win.destroy(); served.server.close(); win = null; served = null;
    }
    assert.equal(report.errors.length, 0, 'no renderer exceptions');
    report.ok = true; report.baseline = baseline;
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    app.exit(0);
  } catch(error) {
    report.ok=false;report.error=String(error);report.stack=error.stack;
    fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));
    served?.release(); win?.destroy(); served?.server.close(); app.exit(1);
  }
});
