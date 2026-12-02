import React, { useEffect, useState } from 'react';
import { Film, FolderPlus, Play, RefreshCw, FileVideo } from 'lucide-react';

type Entry = { id: string; title: string; filename: string; bytes: number; positionMs: number; durationMs: number };
async function request(url: string, body?: object) {
  const response = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'İşlem tamamlanamadı.');
  return data;
}
export function PersonalMediaScreen() {
  const [items, setItems] = useState<Entry[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [query, setQuery] = useState('');
  const load = async () => setItems((await request('/api/personal-media')).items);
  useEffect(() => { void load().catch(e => setMessage(e.message)); }, []);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setMessage('');
    try { await action(); await load(); } catch (e) { setMessage(e instanceof Error ? e.message : 'İşlem tamamlanamadı.'); }
    finally { setBusy(false); }
  };
  const choose = (folder: boolean) => run(async () => {
    const result = await window.saliDesktop?.choosePersonalMedia(folder);
    if (result?.openId) { const list = await request("/api/personal-media"); const entry = list.items.find((e: Entry) => e.id === result.openId); if (entry) await open(entry); }
    if (result && !result.cancelled) setMessage(`${result.added || 0} film eklendi.${result.truncated ? ' Büyük klasör için tarama sınırına ulaşıldı; alt klasörleri ayrı ekleyebilirsin.' : ''}`);
  });
  const open = async (entry: Entry) => {
    if (!window.saliDesktop) throw new Error('Bu dosyayı masaüstü uygulamasından veya eşleştirilmiş telefonundan aç.');
    const source = await request(`/api/personal-media/${entry.id}/play`, {});
    const result = await window.saliDesktop.playNative({ sessionId: source.nativeSessionId, title: entry.title, startSeconds: source.positionMs / 1000 });
    if (!result.ok) throw new Error('Film oynatılamadı. Dosyanın erişilebilir olduğunu kontrol et.');
  };
  const play = (entry: Entry) => run(() => open(entry));
  const button = 'flex items-center gap-2 rounded-lg px-5 py-3 font-semibold disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';
  return <section className="mx-auto max-w-7xl px-8 pt-10 pb-28 md:pl-36 md:pr-12" onKeyDown={e => e.stopPropagation()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const files = Array.from<File>(e.dataTransfer.files); void run(async () => { await window.saliDesktop?.dropPersonalMedia(files); }); }}>
    <p className="text-xs tracking-[.25em] text-white/45">SALI CINEMA · KİŞİSEL ARŞİV</p>
    <h1 className="mt-3 text-4xl font-bold tracking-tight">Cihazımdaki Filmler</h1>
    <p className="mt-3 max-w-2xl text-white/55">İndirdiğin filmler, kendi oynatıcında. Dosyaların bulunduğu yerde kalır. Eşleştirdiğin telefonda da aynı Wi-Fi üzerinden açabilirsin.</p>
    <div className="my-7 flex flex-wrap gap-3">
      <button className={`${button} bg-white text-black`} disabled={busy || !window.saliDesktop} onClick={() => void choose(false)}><FileVideo size={19}/>Dosya aç</button>
      <button className={`${button} bg-white/10`} disabled={busy || !window.saliDesktop} onClick={() => void choose(true)}><FolderPlus size={19}/>Klasör ekle</button>
      <button className={`${button} bg-white/5`} disabled={busy} onClick={() => void run(async () => { const result = await window.saliDesktop?.refreshPersonalMedia(); if (result?.errors.length) setMessage(result.errors.join(' ')); })}><RefreshCw size={17}/>Yenile</button>
    </div>
    {busy && <p role="status" className="mb-4 text-white/60">İşlem sürüyor…</p>}
    {message && <p role="status" className="mb-4 rounded-lg bg-white/10 p-4">{message}</p>}
    <input aria-label="Cihazımdaki filmlerde ara" className="mb-6 w-full max-w-lg rounded-lg border border-white/10 bg-white/5 px-4 py-3" placeholder="Dosya adına göre ara" value={query} onChange={e => setQuery(e.target.value)}/>
    {!items.length && <div className="rounded-xl border border-white/10 p-12 text-center"><Film className="mx-auto mb-4 text-white/40" size={42}/><h2 className="text-xl font-semibold">İlk filmini ekle</h2><p className="mt-2 text-white/50">Bir video dosyası seç veya film klasörünü ekle.</p></div>}
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      {items.filter(e => e.title.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr'))).map(entry => <button key={entry.id} disabled={busy} onClick={() => void play(entry)} className="group flex min-w-0 items-center gap-4 rounded-xl border border-white/10 bg-[#141414] p-5 text-left hover:bg-[#202020] focus-visible:outline focus-visible:outline-white disabled:opacity-50">
        <span className="flex h-20 w-14 shrink-0 items-center justify-center rounded bg-gradient-to-br from-zinc-700 to-zinc-900"><Play size={23}/></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-lg font-semibold">{entry.title}</span><span className="mt-1 block text-xs text-white/45">{entry.filename.split('.').pop()?.toUpperCase()} · {(entry.bytes / 1024 ** 3).toFixed(2)} GB</span>
        {entry.durationMs > 0 && <><span className="mt-3 block h-1 overflow-hidden rounded bg-white/10"><span className="block h-full bg-red-600" style={{ width: `${Math.min(100, entry.positionMs / entry.durationMs * 100)}%` }}/></span><span className="mt-2 block text-xs text-white/60">{entry.positionMs >= entry.durationMs * .95 ? 'İzlendi · Yeniden oynat' : `${Math.floor(entry.positionMs / 60000)}. dakikadan devam et`}</span></>}
        </span>
      </button>)}
    </div>
  </section>;
}
