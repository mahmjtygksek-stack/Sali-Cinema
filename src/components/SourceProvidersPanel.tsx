import React, { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, BadgeCheck, Layers, Loader2, Plus, Trash2, X } from "lucide-react";
import {
  addSourceAddon, checkRealDebridAccount, createSourceProviderRequestScope, getRealDebridAccountMessage,
  handleSourceProvidersKeyDown, isAddonManifestAddress, loadSourceAddons, removeSourceAddon, updateSourceAddon,
  type RealDebridAccountStatus, type SourceAddon
} from "../services/sourceProviders";

export const SourceProvidersPanel: React.FC<{ token: string; onClose: (changed: boolean) => void }> = ({ token, onClose }) => {
  const [addons, setAddons] = useState<SourceAddon[]>([]);
  const [manifestUrl, setManifestUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [account, setAccount] = useState<RealDebridAccountStatus | null>(null);
  const [accountError, setAccountError] = useState("");
  const [checkingAccount, setCheckingAccount] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const requestScopeRef = useRef<ReturnType<typeof createSourceProviderRequestScope> | null>(null);
  const changedRef = useRef(false);
  const closingRef = useRef(false);
  const mutationPendingRef = useRef(false);
  const accountRequestRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const closePanel = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    requestScopeRef.current?.close();
    // An aborted HTTP response can follow a committed server mutation. Refresh
    // once on close in that case too, so the source list reflects server state.
    onCloseRef.current(changedRef.current || mutationPendingRef.current);
  };

  useEffect(() => {
    const scope = createSourceProviderRequestScope();
    requestScopeRef.current = scope;
    const origin = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (panelRef.current) handleSourceProvidersKeyDown(event, panelRef.current, closePanel);
    };
    window.addEventListener("keydown", onKeyDown, true);
    void scope.run(loadSourceAddons).then((result) => {
      if (result === undefined) return;
      setAddons(result);
      setLoading(false);
    }).catch(() => {
      setError("Sağlayıcı listesi alınamadı. Paneli kapatıp tekrar açabilirsin.");
      setLoading(false);
    });
    return () => {
      scope.close();
      window.removeEventListener("keydown", onKeyDown, true);
      if (origin?.isConnected) origin.focus();
    };
  }, []);

  useEffect(() => {
    accountRequestRef.current += 1;
    setAccount(null);
    setAccountError("");
    setCheckingAccount(false);
  }, [token]);

  const changeAddon = async (operation: string, request: (signal: AbortSignal) => Promise<SourceAddon[]>) => {
    if (mutationPendingRef.current || loading || closingRef.current) return;
    mutationPendingRef.current = true;
    setPending(operation);
    setError("");
    setNotice("");
    try {
      const result = await requestScopeRef.current?.run(request);
      if (result === undefined) return;
      setAddons(result);
      changedRef.current = true;
      setNotice("Sağlayıcılar güncellendi. Paneli kapattığında kaynak listesi yenilenecek.");
      if (operation === "add") setManifestUrl("");
      mutationPendingRef.current = false;
      setPending("");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Sağlayıcı işlemi tamamlanamadı.");
      mutationPendingRef.current = false;
      setPending("");
    }
  };

  const checkAccount = async () => {
    if (checkingAccount || closingRef.current) return;
    const requestId = ++accountRequestRef.current;
    setCheckingAccount(true);
    setAccountError("");
    try {
      const result = await requestScopeRef.current?.run((signal) => checkRealDebridAccount(token, signal));
      if (result === undefined || requestId !== accountRequestRef.current) return;
      setAccount(result);
      setCheckingAccount(false);
    } catch (requestError) {
      if (requestId !== accountRequestRef.current) return;
      setAccountError(requestError instanceof Error ? requestError.message : "Hesap kontrol edilemedi.");
      setCheckingAccount(false);
    }
  };

  return (
    <motion.div
      data-sali-source-providers="true"
      className="fixed inset-0 z-[1800] flex items-center justify-center bg-black/82 p-6 backdrop-blur-2xl"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) closePanel(); }}
    >
      <motion.section
        ref={panelRef}
        role="dialog" aria-modal="true" aria-labelledby="sali-source-providers-title" tabIndex={-1}
        className="relative max-h-[86vh] w-full max-w-2xl overflow-y-auto rounded-[2rem] border border-emerald-300/18 bg-[#080d0c]/96 p-7 shadow-[0_35px_120px_rgba(0,0,0,0.82),0_0_70px_rgba(52,211,153,0.08)] outline-none"
        initial={{ y: 24, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 18, scale: 0.98, opacity: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_0%,rgba(52,211,153,0.12),transparent_38%)]" />
        <button type="button" onClick={closePanel} aria-label="Kaynak sağlayıcılarını kapat" className="absolute right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/65 transition hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200">
          <X size={19} />
        </button>
        <div className="relative">
          <div className="flex items-center gap-3 text-emerald-300"><Layers size={22} /><span className="text-[11px] font-black uppercase tracking-[0.28em]">Sali Source Center</span></div>
          <h2 id="sali-source-providers-title" className="mt-4 pr-8 text-3xl font-black tracking-tight text-white">Kaynak sağlayıcıları</h2>
          <p className="mt-2 text-sm font-semibold leading-6 text-white/48">Kurulu addonlar bu film veya bölüm için kaynak arar. Kişisel dosyaların ve kayıtlı RD kaynakların korunur.</p>

          <form className="mt-6" onSubmit={(event) => {
            event.preventDefault();
            if (!isAddonManifestAddress(manifestUrl)) { setError("HTTPS veya stremio:// manifest adresi gir."); return; }
            void changeAddon("add", (signal) => addSourceAddon(manifestUrl, signal));
          }}>
            <label htmlFor="sali-addon-manifest" className="mb-2 block text-[10px] font-black uppercase tracking-[0.2em] text-white/45">Addon manifest adresi</label>
            <div className="flex gap-2">
              <input id="sali-addon-manifest" type="text" value={manifestUrl} onChange={(event) => setManifestUrl(event.target.value)} disabled={Boolean(pending)} autoComplete="off" spellCheck={false} placeholder="https://…/manifest.json veya stremio://…" className="h-12 min-w-0 flex-1 rounded-2xl border border-white/10 bg-black/38 px-4 text-sm font-semibold text-white outline-none transition-colors placeholder:text-white/22 focus:border-emerald-300/45" />
              <button type="submit" disabled={loading || Boolean(pending) || !manifestUrl.trim()} className="flex h-12 shrink-0 items-center gap-2 rounded-2xl border border-emerald-300/18 bg-emerald-300/10 px-4 text-[11px] font-black uppercase tracking-[0.15em] text-emerald-100 transition hover:bg-emerald-300/15 disabled:opacity-40">
                {pending === "add" ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />} Ekle
              </button>
            </div>
          </form>

          {error && <div role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-400/25 bg-rose-400/10 px-4 py-3 text-sm font-bold text-rose-100"><AlertCircle size={17} className="mt-0.5 shrink-0" />{error}</div>}
          {notice && <p role="status" className="mt-3 text-xs font-semibold leading-5 text-emerald-200/75">{notice}</p>}

          <div className="mt-6 flex items-center justify-between"><span className="text-sm font-black text-white/82">Kurulu addonlar</span><span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black text-white/45">{addons.length} SAĞLAYICI</span></div>
          <div className="mt-3 grid gap-2">
            {loading ? <div role="status" className="flex items-center justify-center gap-2 py-5 text-sm font-semibold text-white/45"><Loader2 size={16} className="animate-spin" />Sağlayıcılar yükleniyor</div> : addons.length ? addons.map((addon) => (
              <div key={addon.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.035] px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-black text-white/86">{addon.name}</div>
                  <div className="mt-1 truncate text-[10px] font-semibold text-white/38">{addon.host}{addon.version ? ` · v${addon.version}` : ""} · {addon.types.map((type) => type === "movie" ? "Film" : type === "series" ? "Dizi" : type).join(" / ")}</div>
                </div>
                <button type="button" role="switch" aria-checked={addon.enabled} aria-label={`${addon.name} ${addon.enabled ? "devre dışı bırak" : "etkinleştir"}`} disabled={Boolean(pending)} onClick={() => void changeAddon(addon.id, (signal) => updateSourceAddon(addon.id, !addon.enabled, signal))} className={`rounded-xl border px-3 py-2 text-[10px] font-black uppercase tracking-[0.12em] transition disabled:opacity-40 ${addon.enabled ? "border-emerald-300/18 bg-emerald-300/10 text-emerald-200" : "border-white/10 bg-white/5 text-white/45"}`}>{addon.enabled ? "Etkin" : "Kapalı"}</button>
                <button type="button" disabled={Boolean(pending)} onClick={() => void changeAddon(addon.id, (signal) => removeSourceAddon(addon.id, signal))} aria-label={`${addon.name} sağlayıcısını kaldır`} className="flex h-9 w-9 items-center justify-center rounded-xl text-white/30 transition hover:bg-rose-400/10 hover:text-rose-200 disabled:opacity-40"><Trash2 size={16} /></button>
              </div>
            )) : <div className="rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center text-sm font-semibold leading-6 text-white/40">Henüz addon kurulu değil. Kaynak aramak için üstteki alana sağlayıcının manifest adresini ekle.</div>}
          </div>
          <p className="mt-3 text-xs font-semibold leading-5 text-white/34">Kaldırdığın sağlayıcıyı adresiyle tekrar ekleyebilirsin. Kayıtlı medya kaynakların silinmez.</p>

          <div className="mt-6 rounded-3xl border border-emerald-300/16 bg-emerald-300/[0.055] px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-black text-white/82"><BadgeCheck size={18} className="text-emerald-300" />Real-Debrid hesabı</div>
              <button type="button" onClick={() => void checkAccount()} disabled={checkingAccount} className="flex h-10 items-center gap-2 rounded-xl border border-white/12 bg-white/[0.07] px-3 text-[10px] font-black uppercase tracking-[0.12em] text-white/74 transition hover:bg-white/12 disabled:opacity-40">{checkingAccount && <Loader2 size={14} className="animate-spin" />}Hesabı kontrol et</button>
            </div>
            <p role="status" className="mt-3 text-sm font-semibold leading-6 text-white/52">{account ? getRealDebridAccountMessage(account) : "Kaynak Merkezi’ndeki RD Token kullanılır; alan boşsa kayıtlı hesap kontrol edilir."}</p>
            {accountError && <p role="alert" className="mt-2 text-sm font-semibold text-rose-200">{accountError}</p>}
          </div>
        </div>
      </motion.section>
    </motion.div>
  );
};
