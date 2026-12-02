// Run with Electron. Tests the production overlay + preload in isolated windows.
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');
const { MediaBridgeController } = require('../desktop/media-bridge.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release/diagnostics/ice-glass');
fs.mkdirSync(output, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-ice-glass-')));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let win, bridge, child;
const commands = [], errors = [], checks = [];
let real = false, failNext = false, importCancelled = true, cachedPreview = false;
const previewPixels = Buffer.from(Array.from({length:8},(_,i)=>[40+i*18,80+i*12,130+i*8,255]).flat());
const previewData = nativeImage.createFromBitmap(previewPixels,{width:4,height:2}).toDataURL();
const fixture = {
  active: true, paused: false, position: 843, duration: 1368, speed: 1,
  audioId: 1, subtitleId: 1, subtitleVisible: true, videoWidth: 3840, videoHeight: 2160, videoFormat: 'hevc',
  tracks: ['audio', 'sub'].flatMap(type => Array.from({ length: 40 }, (_, i) => ({
    id: i + 1, type, lang: i === 0 ? 'eng' : 'tur',
    title: `${i === 0 ? 'English' : 'Türkçe'} — ${i + 1} / Uzun parça adı Dolby Atmos 7.1 işitme engelliler için açıklama`, codec: type === 'audio' ? 'truehd' : 'srt'
  })))
};
const snapshot = async () => real ? bridge.getNativePlayerSnapshot() : structuredClone(fixture);
ipcMain.handle('native-player-overlay:get-status', snapshot);
ipcMain.handle('native-player-overlay:get-storyboard', () => cachedPreview ? {ok:true,ready:true,manifest:{ready:true,columns:4,rows:2,framesPerSheet:8,frameCount:8,interval:180,sheets:[{url:previewData}]}} : null);
ipcMain.handle('native-player-overlay:report-progress', () => true);
ipcMain.handle('native-player-overlay:prepare-storyboard', () => { throw new Error('Must not build storyboard during playback'); });
ipcMain.handle('native-player-overlay:import-subtitle', async () => {
  if (importCancelled) return { cancelled: true };
  if (real) {
    const result = await bridge.addNativeSubtitle(path.join(output, 'external.srt'));
    return { ok: true, fileName: 'external.srt', snapshot: result };
  }
  return { ok: false, error: 'Test import failure' };
});
ipcMain.handle('native-player-overlay:command', async (_event, action, value) => {
  commands.push({ action, value });
  if (failNext && action === 'set-audio') { failNext = false; throw new Error('Intentional test failure'); }
  if (real) return bridge.controlNativePlayer(action, value);
  if (action === 'set-audio') fixture.audioId = value;
  if (action === 'set-subtitle') { fixture.subtitleId = value; fixture.subtitleVisible = value !== 'no'; }
  if (action === 'seek-absolute') fixture.position = value;
  if (action === 'toggle-pause') fixture.paused = !fixture.paused;
  return true;
});
const evaluate = source => win.webContents.executeJavaScript(source, true);
const click = async selector => {
  const point = await evaluate(`(() => { const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}; })()`);
  win.webContents.sendInputEvent({ type: 'mouseMove', ...point });
  win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
  win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
  await wait(180);
};
const key = async code => {
  win.webContents.focus();
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code });
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code });
  await wait(140);
};
const visible = selector => evaluate(`!document.querySelector(${JSON.stringify(selector)}).hidden`);
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };
const load = async (width, height) => {
  if (win) win.destroy();
  win = new BrowserWindow({ width, height, useContentSize: true, show: false, frame: false,
    webPreferences: { preload: path.join(root, 'desktop/player-overlay-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, offscreen: true }
  });
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 3 && !message.includes('Intentional test failure')) errors.push(message); });
  await win.loadFile(path.join(root, 'desktop/player-overlay.html'), { query: { title: 'Sessiz Kıyı — Buz Cam kontrol testi' } });
  await win.webContents.insertCSS('body { background: radial-gradient(ellipse at 65% 30%, #24415b, #080f18 70%); }');
  await wait(300);
};
const verifyBounds = async selector => {
  const bounds = await evaluate(`(() => { const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(); return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight,scroll:e.querySelector('.track-menu-options')?.scrollHeight,client:e.querySelector('.track-menu-options')?.clientHeight}; })()`);
  check(`${selector} inside ${bounds.w}x${bounds.h}`, bounds.x >= 15 && bounds.y >= 12 && bounds.right <= bounds.w - 15 && bounds.bottom <= bounds.h);
  return bounds;
};
app.whenReady().then(async () => {
  try {
    for (const [w,h] of [[1920,1080],[1366,768],[1024,576],[800,600],[640,480]]) {
      await load(w,h);
      const layout = await evaluate(`(() => { const names=['.controls-console-center','.controls-primary','.controls-utilities']; return names.map(s=>{ const r=document.querySelector(s).getBoundingClientRect(); return {x:r.x,y:r.y,right:r.right,bottom:r.bottom}; }); })()`);
      check(`controls fit ${w}x${h}`, layout.every(r=>r.x>=0 && r.right<=w && r.bottom<=h));
      check(`controls don't overlap ${w}x${h}`, layout.every((a,i)=>layout.every((b,j)=>i===j || a.right<=b.x || b.right<=a.x || a.bottom<=b.y || b.bottom<=a.y)));
      await click('#audio-button');
      check('audio menu opens with mouse', await visible('#audio-menu'));
      let bounds = await verifyBounds('#audio-menu');
      check('long audio list scrolls', bounds.scroll > bounds.client);
      const before = commands.length;
      await key('End');
      check('End focuses final audio track', await evaluate("document.activeElement.dataset.trackId==='40'"));
      await key('Up');
      check('menu arrows never seek', !commands.slice(before).some(c=>c.action.startsWith('seek')));
      await key('Enter');
      check('audio keyboard selection committed', fixture.audioId===39);
      check('audio menu closes after selection', !(await visible('#audio-menu')));
      await click('#subtitle-button');
      bounds = await verifyBounds('#subtitle-menu');
      check('long subtitle list scrolls', bounds.scroll > bounds.client);
      await click('#subtitle-menu .track-menu-header');
      check('menu header click retains visible controls', await evaluate("document.getElementById('player-shell').classList.contains('controls-visible')"));
      await evaluate("document.querySelector('#subtitle-options .track-option').focus()");
      await key('Enter');
      check('subtitle off committed', fixture.subtitleId==='no');
      await click('#subtitle-button');
      await click('#subtitle-import-button');
      check('cancel import retains menu', await visible('#subtitle-menu'));
      await key('Escape');
      check('Escape closes menu without quitting', !(await visible('#subtitle-menu')) && !commands.some(c=>c.action==='quit'));
      if (w===1366) {
        await click('#subtitle-button');
        fs.writeFileSync(path.join(output,'subtitle-menu-1366.png'), (await win.webContents.capturePage()).toPNG());
        await key('Escape');
        await evaluate("document.activeElement.blur(); document.getElementById('player-shell').dispatchEvent(new MouseEvent('mousemove',{bubbles:true}))");
        fs.writeFileSync(path.join(output,'player-1366.png'), (await win.webContents.capturePage()).toPNG());
      }
    }
    await load(1366,768);
    await click('#audio-button');
    await wait(3900);
    check('menu prevents auto-hide', await evaluate("document.getElementById('player-shell').classList.contains('controls-visible')"));
    failNext = true;
    await key('Enter');
    check('failed selection keeps menu open', await visible('#audio-menu'));
    check('failed selection can be retried', await evaluate("!document.querySelector('#audio-options .track-option').disabled"));
    await key('Escape');
    await evaluate("document.getElementById('timeline').dispatchEvent(new PointerEvent('pointerdown')); window.dispatchEvent(new PointerEvent('pointercancel')); document.activeElement.blur();");
    fixture.position=500;
    await wait(650);
    check('cancelled drag resumes status updates', await evaluate("Number(document.getElementById('timeline').value)===500"));
    await evaluate("document.getElementById('timeline').focus()");
    await key('Right');
    check('focused rail seeks ten seconds', commands.some(c=>c.action==='seek-absolute' && c.value===510));
    await evaluate("document.activeElement.blur(); document.getElementById('player-shell').dispatchEvent(new MouseEvent('mousemove',{bubbles:true}))");
    await wait(3900);
    check('idle controls auto-hide', await evaluate("!document.getElementById('player-shell').classList.contains('controls-visible')"));

    cachedPreview=true;
    await load(1366,768);
    await wait(400);
    for (const ratio of [0, .69, 1]) {
      await evaluate(`(() => {const t=document.getElementById('timeline'),r=t.getBoundingClientRect();t.dispatchEvent(new PointerEvent('pointerenter',{clientX:r.left+r.width*${ratio}}));})()`);
      await wait(400);
      const preview=await evaluate(`(() => {const r=document.getElementById('timeline-hover').getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,debug:window.__saliPreviewDebug()};})()`);
      check(`preview clamped at ${ratio}`, preview.x>=0 && preview.right<=1366 && preview.y>=0);
      check('cached preview active without hover requests', preview.debug.ready && preview.debug.hoverNetworkRequests===0);
      if(ratio===.69)fs.writeFileSync(path.join(output,'preview-1366.png'),(await win.webContents.capturePage()).toPNG());
    }
    await click('#audio-button');
    check('menu suppresses hover preview', await evaluate("!document.getElementById('timeline-hover').classList.contains('is-visible')"));
    await key('Escape');

    // Real MPV verifies the same preload -> IPC -> bridge commands, without touching user playback.
    const srt = path.join(output,'external.srt'), media=path.join(output,'tracks.mkv');
    fs.writeFileSync(srt,'1\n00:00:00,000 --> 00:01:00,000\nBuz Cam gerçek altyazı testi\n');
    const ffmpeg = require('ffmpeg-static');
    const generated=spawnSync(ffmpeg,['-y','-v','error','-f','lavfi','-i','color=c=black:s=320x180:r=10','-f','lavfi','-i','sine=frequency=440','-f','lavfi','-i','sine=frequency=880','-i',srt,'-map','0:v','-map','1:a','-map','2:a','-map','3:s','-t','45','-c:v','libx264','-preset','ultrafast','-g','10','-c:a','aac','-c:s','srt','-metadata:s:a:0','language=eng','-metadata:s:a:1','language=tur','-metadata:s:s:0','language=tur',media],{windowsHide:true,timeout:60000,encoding:'utf8'});
    assert.equal(generated.status,0,generated.stderr);
    const mpv=['C:/Program Files/MPV Player/mpv.com','C:/Program Files/mpv/mpv.com'].find(fs.existsSync);
    assert.ok(mpv,'MPV installed');
    bridge=new MediaBridgeController({runtimeRoot:output});
    bridge.mpvIpcPath=`\\\\.\\pipe\\sali-ice-test-${process.pid}`;
    child=spawn(mpv,['--no-config','--vo=null','--ao=null','--pause=yes','--idle=yes',`--input-ipc-server=${bridge.mpvIpcPath}`,media],{windowsHide:true,stdio:'ignore'});
    bridge.mpvProcess=child;
    bridge.updateState({nativePlayerActive:true});
    for(let i=0;i<40;i++){ try { if((await bridge.getNativePlayerSnapshot()).duration>0)break; }catch{} await wait(100); }
    real=true;
    await load(1366,768);
    await click('#audio-button');
    await click('#audio-options [data-track-id="2"]');
    check('real MPV audio switches to Turkish', String((await snapshot()).audioId)==='2');
    await click('#subtitle-button');
    await click('#subtitle-options [data-track-id="no"]');
    check('real MPV subtitles disable', [false,'no',null].includes((await snapshot()).subtitleId));
    await click('#subtitle-button');
    await click('#subtitle-options [data-track-id="1"]');
    check('real MPV subtitles re-enable', String((await snapshot()).subtitleId)==='1' && (await snapshot()).subtitleVisible);
    await click('#subtitle-button');
    importCancelled=false;
    await click('#subtitle-import-button');
    await wait(400);
    check('real MPV external subtitle imports and selects', (await snapshot()).tracks.some(t=>t.type==='sub' && t.external && t.selected));
    await key('Escape');
    await evaluate("document.getElementById('timeline').focus()");
    await key('Right');
    await wait(500);
    check('real MPV seek works through rail', (await snapshot()).position>=9);
    await click('#timeline');
    await wait(400);
    const middleSnapshot=await snapshot();
    check('real mouse seek reaches middle', Math.abs(middleSnapshot.position-middleSnapshot.duration/2)<=2);
    await click('#play-button');
    check('real MPV play works', !(await snapshot()).paused);
    await click('#play-button');
    check('real MPV pause works', (await snapshot()).paused);
    check('no renderer errors', errors.length===0);
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({ok:true,checks,commands:commands.filter(c=>c.action!=='set-subtitle-lifted'),errors},null,2));
    console.log(JSON.stringify({ok:true,checks:checks.length,report:path.join(output,'report.json')}));
  } catch(error) { process.exitCode=1; console.error(error); const focused = win && !win.isDestroyed() ? await evaluate("({active:document.activeElement?.outerHTML, menu:document.getElementById('audio-menu')?.hidden})").catch(()=>null) : null; console.log(focused); fs.writeFileSync(path.join(output,'failure.json'),JSON.stringify({error:String(error),checks,errors,focused},null,2)); }
  finally { if(win&&!win.isDestroyed())win.destroy(); if(child)child.kill(); app.exit(process.exitCode||0); }
});
