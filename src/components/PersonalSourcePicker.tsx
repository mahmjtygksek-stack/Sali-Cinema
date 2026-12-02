import React, { useEffect, useRef, useState } from "react";
import { Film, FolderOpen, HardDrive, Loader2 } from "lucide-react";

type FilmFile = { id: string; title: string; filename: string; bytes: number };

type PersonalSourcePickerProps = {
  context: { mediaKey: string; tmdbId?: number; type?: string; seasonNumber?: number; episodeNumber?: number };
  onAdded: (source: { sourceLink: string; filename: string; savedSource: boolean; host: string; matchSource: string }) => void;
  onStart: () => void;
  disabled?: boolean;
  onBusyChange: (busy: boolean) => void;
  onSelectEpisode: (seasonNumber: number, episodeNumber: number) => void;
};

export const PersonalSourcePicker: React.FC<PersonalSourcePickerProps> = ({
  context, onAdded, onStart, disabled = false, onBusyChange, onSelectEpisode
}: PersonalSourcePickerProps) => {
  const [files, setFiles] = useState<FilmFile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [season, setSeason] = useState("");
  const [episode, setEpisode] = useState("");
  const canSelectEpisode = season.trim() !== '' && Number.isSafeInteger(Number(season)) && Number(season) >= 0
    && episode.trim() !== '' && Number.isSafeInteger(Number(episode)) && Number(episode) > 0;
  const pending = useRef<AbortController | null>(null);
  const needsEpisode = /^(show|tv)$/.test(context.type || '') && (
    context.seasonNumber == null || !Number.isSafeInteger(context.seasonNumber) || context.seasonNumber < 0
    || context.episodeNumber == null || !Number.isSafeInteger(context.episodeNumber) || context.episodeNumber <= 0
  );
  useEffect(() => () => {
    pending.current?.abort();
    onBusyChange(false);
  }, [onBusyChange]);
  const bind = async (id: string, signal: AbortSignal) => {
    const response = await fetch(`/api/personal-media/${id}/bind`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(context), signal
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.sourceLink?.startsWith("personal:")) throw new Error(result.error || "Dosya filme bağlanamadı. Tekrar dene.");
    if (signal.aborted) return;
    onAdded(result);
    setFiles(null);
    setNotice("Yerel dosya kaydedildi. Oynatmak için kaynak listesinden seç.");
  };
  const run = async (action: (signal: AbortSignal) => Promise<void>) => {
    if (pending.current || disabled || needsEpisode) return;
    const controller = new AbortController();
    pending.current = controller;
    onStart(); setBusy(true); onBusyChange(true); setError(""); setNotice("");
    try { await action(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : "Dosya eklenemedi.";
        setError(/fetch|network|timeout|JSON|Unexpected token/i.test(message)
          ? "Yerel dosya servisine ulaşılamadı. Bağlantıyı kontrol edip tekrar dene."
          : /ENOENT|EACCES|EPERM/i.test(message)
            ? "Dosyaya erişilemiyor. Dosyanın yerinde ve diskin bağlı olduğunu kontrol et."
            : message);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) { setBusy(false); onBusyChange(false); }
    }
  };
  const load = async (ids: string[], signal: AbortSignal) => {
    const response = await fetch("/api/personal-media", { signal });
    if (!response.ok) throw new Error("Dosya kütüphanesine erişilemedi.");
    const data = await response.json();
    if (signal.aborted) return;
    setQuery("");
    setFiles(data.items.filter((file: FilmFile) => ids.includes(file.id)));
  };
  const choose = (folder = false) => run(async (signal) => {
    const result = await window.saliDesktop?.choosePersonalMedia(folder);
    if (signal.aborted) return;
    if (result?.cancelled) { setNotice("Dosya seçimi iptal edildi. Kaynakların değişmedi."); return; }
    if (!result?.ids?.length) throw new Error(folder
      ? "Bu klasörde desteklenen video bulunamadı. BDMV veya video dosyalarının bulunduğu klasörü seç."
      : "Seçilen dosya kaydedilemedi. Desteklenen bir video dosyası seç.");
    if (result.ids.length === 1) await bind(result.ids[0], signal);
    else {
      await load(result.ids, signal);
      if (!signal.aborted) setNotice("Bu film veya bölüme bağlanacak dosyayı seç.");
    }
    if (result.truncated && !signal.aborted) setNotice("Klasörün bir bölümü tarandı. Aradığın video yoksa daha küçük bir klasör seç.");
  });
  if (!window.saliDesktop?.choosePersonalMedia) return null;
  return <section className="mt-5 rounded-2xl border border-emerald-200/15 bg-emerald-300/[0.045] p-4">
    <div className="flex items-center gap-2 text-sm font-bold text-emerald-100"><HardDrive size={16} /> Bilgisayarımdan ekle</div>
    <p className="mt-2 text-xs leading-relaxed text-white/45">İndirdiğin videoyu bu film veya bölüme bağla. Dosya bulunduğu yerde kalır.</p>
    {needsEpisode && <div className="mt-3 space-y-2">
      <p className="text-xs text-white/60">Dosyanın ait olduğu sezon ve bölümü seç.</p>
      <div className="flex gap-2">
        <input aria-label="Sezon numarası" type="number" min="0" step="1" value={season} onChange={e => setSeason(e.target.value)} placeholder="Sezon" className="min-w-0 w-1/2 rounded-lg bg-black/30 px-3 py-2 text-xs text-white" />
        <input aria-label="Bölüm numarası" type="number" min="1" step="1" value={episode} onChange={e => setEpisode(e.target.value)} placeholder="Bölüm" className="min-w-0 w-1/2 rounded-lg bg-black/30 px-3 py-2 text-xs text-white" />
      </div>
      <button type="button" disabled={disabled || !canSelectEpisode} onClick={() => onSelectEpisode(Number(season), Number(episode))} className="w-full rounded-xl bg-white/10 px-2 py-2 text-xs font-bold text-white hover:bg-white/20 disabled:opacity-40">Bölümü seç</button>
    </div>}
    <button type="button" disabled={busy || disabled || needsEpisode} onClick={() => void choose()} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 px-2 py-3 text-xs font-bold text-white hover:bg-white/20 focus-visible:outline focus-visible:outline-emerald-200 disabled:opacity-40"><Film size={14} /> PC'den dosya seç</button>
    <button type="button" disabled={busy || disabled || needsEpisode} onClick={() => void choose(true)} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-2 py-2.5 text-xs font-semibold text-white/70 hover:bg-white/10 focus-visible:outline focus-visible:outline-emerald-200 disabled:opacity-40"><FolderOpen size={14} /> Klasör / BDMV seç</button>
    {busy && <div role="status" className="mt-3 flex items-center gap-2 text-xs text-white/60"><Loader2 size={14} className="animate-spin" /> Dosya hazırlanıyor…</div>}
    {files && <div className="mt-3">
      <input aria-label="Yerel dosyalarda ara" value={query} onChange={e => setQuery(e.target.value)} placeholder="Dosya ara…" className="w-full rounded-lg bg-black/30 px-3 py-2 text-xs text-white outline-none focus:ring-1 focus:ring-emerald-200/40" />
      <div className="mt-2 max-h-44 space-y-1 overflow-y-auto">
        {files.length === 0 && <p className="py-2 text-xs text-white/45">Video bulunamadı. Bir film dosyası seç.</p>}
        {files.filter(file => `${file.title} ${file.filename}`.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr"))).map(file => <button type="button" key={file.id} disabled={busy || disabled} onClick={() => void run(signal => bind(file.id, signal))} className="block w-full rounded-lg bg-white/5 p-3 text-left hover:bg-white/10 disabled:opacity-40">
          <span className="block truncate text-xs font-semibold text-white">{file.title}</span>
          <span className="mt-1 block truncate text-[10px] text-white/45">{file.filename} · {(file.bytes / 1024 ** 3).toFixed(2)} GB</span>
        </button>)}
      </div>
    </div>}
    {notice && <p role="status" className="mt-3 text-xs text-emerald-100/75">{notice}</p>}
    {error && <p role="alert" className="mt-3 text-xs text-red-200">{error}</p>}
  </section>;
};
