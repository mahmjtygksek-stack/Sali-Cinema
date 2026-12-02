const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('src/services/imageWarmup.ts', 'utf8');
const moduleContext = { exports: {} };
vm.createContext(moduleContext);
vm.runInContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, moduleContext);
const { createImageWarmupQueue } = moduleContext.exports;
const shelfContext = { exports: {}, require: name => name === './MediaCard' ? {} : require(name) };
vm.createContext(shelfContext);
vm.runInContext(ts.transpileModule(fs.readFileSync('src/components/VirtualShelf.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React }
}).outputText, shelfContext);
const flush = async () => { for (let i=0;i<6;i++) await Promise.resolve(); };
function testHomeDestinations() {
  const app = fs.readFileSync('src/App.tsx', 'utf8');
  const start = app.indexOf('    const resolveHeroMedia = (item:');
  const end = app.indexOf('  }, [', start);
  assert.ok(start > 0 && end > start);
  const media = (row,index) => ({ type:row?'show':'movie', heroBackdropUrl:`https://image.tmdb.org/t/p/original/hero-${row}-${index}.jpg`, backdropUrl:`https://image.tmdb.org/t/p/original/card-${row}-${index}.jpg`, posterUrl:`https://image.tmdb.org/t/p/w500/poster-${row}-${index}.jpg`, clearLogoUrl:`logo-${row}-${index}` });
  const rows = [Array.from({length:30},(_,i)=>media(0,i)),Array.from({length:30},(_,i)=>media(1,i)),[]];
  let urls;
  const context = { getExpandingShelfGeometry:shelfContext.exports.getExpandingShelfGeometry,focusedRowIndex:0,focusedColIndex:0,collectionMovieCache:{},MOVIES_AND_SHOWS:[],createCollectionHeroMedia(){throw Error('unexpected collection');},getRowItems:row=>rows[row],getSizedTmdbBackdropUrl:url=>url.replace('/original/','/w1280/'),heroWarmupRef:{current:{setSources:sources=>urls=sources}},window:{innerWidth:1067,devicePixelRatio:1.5},document:{querySelectorAll:()=>[{querySelector:()=>null},{querySelector:()=>null}, {querySelectorAll:()=>[]}]} };
  vm.createContext(context);
  const snippet = ts.transpileModule(app.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
  const run = () => vm.runInContext(`(()=>{${snippet}})()`,context);
  run();assert.equal(urls[0],'https://image.tmdb.org/t/p/w1280/hero-1-0.jpg','Down destination at column zero has priority');
  assert.ok(urls.includes('https://image.tmdb.org/t/p/w500/poster-1-0.jpg'));assert.ok(urls.includes('https://image.tmdb.org/t/p/w1280/hero-0-1.jpg'),'horizontal warmup remains');
  context.focusedRowIndex=1;context.focusedColIndex=14;run();
  assert.equal(urls[0],'https://image.tmdb.org/t/p/w1280/hero-0-0.jpg','Up destination ignores current column');
  assert.ok(urls.includes('https://image.tmdb.org/t/p/w1280/card-0-0.jpg'),'parked shelf prepares incoming expanded first card at actual DPR');
  assert.ok(urls.includes('https://image.tmdb.org/t/p/w500/poster-0-1.jpg'),'next popular-film candidate stays portrait');
  assert.ok(!urls.includes('https://image.tmdb.org/t/p/w1280/card-0-1.jpg'),'next collapsed card does not warm an unused backdrop');
  assert.ok(urls.length<=16);assert.equal(new Set(urls).size,urls.length);
  context.window.innerWidth=901;context.window.devicePixelRatio=1.5;
  context.document.querySelectorAll=()=>[{querySelector:selector=>selector==='.sali-expanding-shelf'?{dataset:{shelfViewport:'507'}}:null},{querySelector:()=>null},{querySelectorAll:()=>[]}];
  run();assert.ok(urls.includes('https://image.tmdb.org/t/p/w780/card-0-0.jpg'),'measured CSS shelf viewport wins over scaled physical viewport');
  context.focusedRowIndex=0;context.window.devicePixelRatio=3;run();assert.ok(urls.includes('https://image.tmdb.org/t/p/w780/poster-1-0.jpg'),'high DPI keeps higher-resolution poster');
  context.document.querySelectorAll=()=>[{querySelector:()=>null},{querySelector:()=>({currentSrc:'responsive-choice'}),},{querySelectorAll:()=>[]}];run();assert.ok(urls.includes('responsive-choice'),'actual browser responsive choice takes precedence');
}
function fixture(options = {}) {
  const images = [], starts = [];
  const queue = createImageWarmupQueue({ ...options, createImage: () => {
    const image = { decoding: '', fetchPriority: '', referrerPolicy: '', onload: null, onerror: null, decode: () => new Promise((resolve,reject)=>{image.resolve=resolve;image.reject=reject;}) };
    let src='';Object.defineProperty(image,'src',{get:()=>src,set:value=>{src=value;if(value)starts.push(value);}});
    images.push(image);return image;
  }});
  const load = url => { const image=images.findLast(i=>i.src===url&&i.onload); assert.ok(image,url); image.onload();return image; };
  const complete = async url => { const image=load(url);image.resolve();await flush(); };
  return {queue,images,starts,load,complete};
}
(async()=>{
  testHomeDestinations();
  const fast = fixture();fast.queue.setSources(['A','B','C']);
  assert.deepEqual(fast.starts,['A','B'],'no delayed timer can starve warmup');
  assert.ok(fast.images.every(i=>i.fetchPriority==='low'&&i.decoding==='async'));
  for(let i=0;i<20;i++)fast.queue.setSources(['B','D','E','D']);
  const first=fast.load('A');await flush();assert.equal(fast.starts.length,2,'decode holds concurrency slot');
  first.resolve();await flush();assert.deepEqual(fast.starts,['A','B','D'],'obsolete pending C is dropped');
  await fast.complete('B');assert.deepEqual(fast.starts,['A','B','D','E']);
  await fast.complete('D');await fast.complete('E');fast.queue.setSources(['D','E']);assert.equal(fast.starts.length,4,'decoded cache is reused');

  const pause=fixture();pause.queue.setActive(false);pause.queue.setSources(['A','B','C']);assert.equal(pause.starts.length,0);
  pause.queue.setActive(true);assert.equal(pause.starts.length,2);pause.queue.setActive(false);await pause.complete('A');assert.equal(pause.starts.length,2);
  pause.queue.setActive(true);assert.equal(pause.starts.at(-1),'C');pause.queue.dispose();assert.ok(pause.images.every(i=>!i.onload&&!i.onerror));assert.equal(pause.images.find(i=>i===pause.images[1]).src,'');

  const errors=fixture({concurrency:1});errors.queue.setSources(['fail','good']);errors.images[0].onerror();assert.equal(errors.starts.at(-1),'good');await errors.complete('good');
  errors.queue.setSources(['fail']);assert.equal(errors.starts.filter(x=>x==='fail').length,2,'failure remains retryable');const retry=errors.load('fail');retry.reject(Error('decode failure'));await flush();errors.queue.setSources(['fail']);assert.equal(errors.starts.length,3,'loaded resource remains warm when decode rejects');

  const bounded=fixture({concurrency:1,maxEntries:2});bounded.queue.setSources(['A','B','C']);for(const url of ['A','B','C'])await bounded.complete(url);
  bounded.queue.setSources(['B','C']);assert.equal(bounded.starts.length,3);bounded.queue.setSources(['A']);assert.equal(bounded.starts.length,4,'oldest decoded entry is evicted');bounded.queue.dispose();
  const late=fixture();late.queue.setSources(['A','B','C']);const decoding=late.load('A');late.queue.dispose();decoding.resolve();await flush();assert.equal(late.starts.length,2,'disposed queue cannot resume from late decode');

  // Verify the real scene scheduler's pause/resume gates, not a parallel implementation.
  const scene=fs.readFileSync('src/components/LivingInfoView.tsx','utf8');
  const start=scene.indexOf('const syncSceneFrame = () =>');const end=scene.indexOf('syncSceneFrameRef.current = syncSceneFrame',start);
  assert.ok(start>0&&end>start);
  const context={reduce:false,disposed:false,rafId:0,document:{hidden:false},pausedRef:{current:false},loop(){},requests:0,cancels:0};
  context.window={requestAnimationFrame(){context.requests++;return context.requests;},cancelAnimationFrame(){context.cancels++;}};
  vm.createContext(context);vm.runInContext(ts.transpileModule(scene.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+'globalThis.sync=syncSceneFrame;',context);
  context.sync();context.sync();assert.equal(context.requests,1,'only one frame loop');
  context.pausedRef.current=true;context.sync();assert.equal(context.rafId,0);assert.equal(context.cancels,1);
  context.document.hidden=true;context.pausedRef.current=false;context.sync();assert.equal(context.requests,1);
  context.document.hidden=false;context.sync();assert.equal(context.requests,2,'visible scene resumes');
  context.reduce=true;context.sync();assert.equal(context.rafId,0);context.reduce=false;context.disposed=true;context.sync();assert.equal(context.requests,2);
  console.log('Warmup PASS: rapid focus, duplicate/stale work, decode concurrency, pause/resume, retries, bounded memory, dispose. Scene RAF pause/resume PASS.');
})().catch(error=>{console.error(error);process.exitCode=1;});
