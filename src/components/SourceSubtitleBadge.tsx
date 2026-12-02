import React from "react";
import { Check, Captions, Loader2 } from "lucide-react";
import { getEmbeddedTurkishSubtitleInfo, type SourceSubtitleMetadata } from "../services/sourceProviders";

export const SourceSubtitleBadge = ({ source }: { source: SourceSubtitleMetadata }) => {
  const info = getEmbeddedTurkishSubtitleInfo(source);
  if (!info) {
    if (!source.subtitleCheckStatus) return null;
    const checking = source.subtitleCheckStatus === "checking";
    return <span className="inline-flex max-w-full items-center gap-1.5 text-[0.66rem] font-semibold leading-tight text-white/50" aria-live="polite">
      {checking && <Loader2 size={12} aria-hidden="true" className="shrink-0 animate-spin" />}
      <span>{checking ? "Altyazı kontrol ediliyor…" : "Altyazı doğrulanamadı"}</span>
    </span>;
  }
  const verified = info.status === "verified";
  const historical = info.evidence === "playback-history";
  const forcedOnly = info.forcedOnly === true;
  const label = `${forcedOnly ? "TR · ZORUNLU" : "TR ALTYAZI"}${verified ? "" : historical ? " · ÖNCE DOĞRULANDI" : " · BİLDİRİLDİ"}`;
  const title = `${forcedOnly ? "Yalnız zorunlu sahneler için gömülü Türkçe altyazı" : "Gömülü Türkçe altyazı"} · ${verified ? "Dosyanın oynatıcı/medya bilgisinde doğrulandı" : historical ? "Bu sağlayıcıda aynı film/bölüm, dosya adı ve boyuttaki kaynak daha önce medya analizinde doğrulandı; bu yeni bağlantı henüz doğrulanmadı" : "Sağlayıcı bildirimi; dosyada henüz doğrulanmadı"}`;
  const Icon = verified ? Check : Captions;
  return (
    <span
      aria-label={title}
      title={title}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-300/20 bg-emerald-300/[0.08] px-2 py-1 text-[0.66rem] font-bold leading-none tracking-[0.04em] text-emerald-200"
    >
      <Icon size={12} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 break-words leading-tight">{label}</span>
    </span>
  );
};
