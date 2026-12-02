// Read-only diagnostics for the installed Electron renderer. UI input stays manual.
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  let page;
  for(let attempt=0;attempt<40;attempt++){
    const pages=await(await fetch('http://127.0.0.1:9444/json/list')).json();
    page=pages.find(p=>p.type==='page'&&p.url.startsWith('http://127.0.0.1:3210/'));
    if(page)break;
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  if (!page) throw Error('Installed app renderer not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject) => { ws.onopen=resolve; ws.onerror=reject; });
  const pending=new Map();let sequence=0;
  ws.onmessage=event=>{const m=JSON.parse(event.data),p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>(await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result.value;
  await cdp('Performance.enable');
  const before=await cdp('Performance.getMetrics');
  console.log('Waiting for the first navigation key in the actual desktop window.');
  const result=await evaluate(`new Promise(resolve=>{
    const frames=[],tasks=[],keys=[];let last=0,raf,started=false,timer;
    const key=e=>{keys.push({key:e.key,at:performance.now()});if(!started){started=true;clearTimeout(timer);timer=setTimeout(finish,12000);raf=requestAnimationFrame(frame)}};
    addEventListener('keydown',key,true);
    const observer=new PerformanceObserver(list=>tasks.push(...list.getEntries().map(e=>({duration:e.duration,start:e.startTime}))));observer.observe({type:'longtask'});
    function frame(t){if(last)frames.push(t-last);last=t;raf=requestAnimationFrame(frame)}
    function finish(){cancelAnimationFrame(raf);observer.disconnect();removeEventListener('keydown',key,true);frames.sort((a,b)=>a-b);resolve({viewport:[innerWidth,innerHeight,devicePixelRatio],visibility:document.visibilityState,frames:frames.length,p95:frames[Math.floor(frames.length*.95)],over16:frames.filter(t=>t>16).length,over34:frames.filter(t=>t>34).length,maxFrame:frames.at(-1),tasks,keys:keys.map(k=>k.key),title:document.querySelector('#cinema-hero-section img')?.alt})}
    timer=setTimeout(finish,90000);
  })`);
  const after=await cdp('Performance.getMetrics');
  result.metrics=Object.fromEntries(after.metrics.filter(m=>/Duration$|Count$/.test(m.name)).map(m=>[m.name,m.value-(before.metrics.find(b=>b.name===m.name)?.value||0)]));
  const output=path.resolve(process.argv[2]||'release/diagnostics/desktop-live-before.json');fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));ws.close();
})().catch(e=>{console.error(e);process.exitCode=1;});
