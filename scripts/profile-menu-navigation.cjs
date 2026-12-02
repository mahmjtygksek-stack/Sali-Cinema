// Isolated Electron renderer: exercises the served frontend, never starts playback.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const output = path.resolve(process.env.SALI_PERF_REPORT || 'release/diagnostics/menu-before.json');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'sali-menu-profile-')));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1706, height: 960, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (_event, level, message) => { if (level === 3) errors.push(message); });
  const run = code => wc.executeJavaScript(code);
  const key = async keyCode => {
    wc.sendInputEvent({ type: 'keyDown', keyCode });
    wc.sendInputEvent({ type: 'keyUp', keyCode });
    await wait(90);
  };
  try {
    await win.loadURL(process.env.SALI_PERF_URL || 'http://127.0.0.1:3210/');
    for (let i = 0; i < 100; i++) {
      if (await run(`!!document.querySelector('#home-row-0 img')`)) break;
      await wait(200);
    }
    await wait(3500);
    wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Performance.enable');
    await wc.debugger.sendCommand('Profiler.enable');
    await wc.debugger.sendCommand('Profiler.start');
    const before = await wc.debugger.sendCommand('Performance.getMetrics');
    await run(`window.__perf = {frames:[], tasks:[]}; window.__prev=0; window.__raf=requestAnimationFrame(function frame(t){if(window.__prev)window.__perf.frames.push(t-window.__prev);window.__prev=t;window.__raf=requestAnimationFrame(frame)});window.__observer=new PerformanceObserver(list=>window.__perf.tasks.push(...list.getEntries().map(e=>e.duration)));window.__observer.observe({type:'longtask'});`);
    const initial = await run(`({title:document.querySelector('#cinema-hero-section img')?.alt, nodes:document.querySelectorAll('*').length, text:document.body.innerText.slice(0,300)})`);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 18; i++) await key('Right');
      for (let i = 0; i < 18; i++) await key('Left');
      await key('Down');
    }
    await wait(800);
    const after = await wc.debugger.sendCommand('Performance.getMetrics');
    const { profile } = await wc.debugger.sendCommand('Profiler.stop');
    const frames = await run(`cancelAnimationFrame(window.__raf);window.__observer.disconnect();window.__perf`);
    const delta = Object.fromEntries(after.metrics.map(m => [m.name, m.value - (before.metrics.find(b => b.name === m.name)?.value || 0)]));
    const counts = new Map();
    for (const id of profile.samples || []) counts.set(id, (counts.get(id) || 0) + 1);
    const top = profile.nodes.map(n => ({ name:n.callFrame.functionName, url:n.callFrame.url.split('/').pop(), line:n.callFrame.lineNumber, samples:counts.get(n.id)||0 })).sort((a,b)=>b.samples-a.samples).slice(0,25);
    const sorted = frames.frames.slice().sort((a,b)=>a-b);
    const report = { initial, final:await run(`({title:document.querySelector('#cinema-hero-section img')?.alt, nodes:document.querySelectorAll('*').length})`), metrics:delta, frameP95:sorted[Math.floor(sorted.length*.95)], framesOver34:sorted.filter(x=>x>34).length, longTasks:frames.tasks, top, errors };
    fs.mkdirSync(path.dirname(output), {recursive:true});
    fs.writeFileSync(output, JSON.stringify(report,null,2));
    win.destroy(); app.exit(0);
  } catch (error) {
    fs.mkdirSync(path.dirname(output), {recursive:true});
    fs.writeFileSync(output, JSON.stringify({error:String(error),stack:error.stack}));
    win.destroy(); app.exit(1);
  }
});
