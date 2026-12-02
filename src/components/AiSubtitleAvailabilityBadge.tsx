import React, { useEffect, useState } from "react";
import {
  type AiSubtitleAvailability,
  getAiSubtitleAvailability
} from "../services/aiSubtitles";

type AiSubtitleAvailabilityBadgeProps = {
  title?: string;
  season?: number;
  episode?: number;
  language?: string;
  className?: string;
};

export const AiSubtitleAvailabilityBadge: React.FC<AiSubtitleAvailabilityBadgeProps> = ({
  title,
  season,
  episode,
  language = "tr",
  className = ""
}) => {
  const [availability, setAvailability] = useState<AiSubtitleAvailability | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    async function loadAvailability() {
      const result = await getAiSubtitleAvailability({
        title,
        season,
        episode,
        language,
        signal: controller.signal
      });

      if (!controller.signal.aborted) {
        setAvailability(result);
      }
    }

    void loadAvailability();

    return () => {
      controller.abort();
    };
  }, [episode, language, season, title]);

  const quality = availability?.quality;
  if (!availability?.available || !quality) return null;

  const srtUrl = availability.srt_url || "";

  return (
    <div className={`${className} inline-flex max-w-full items-center gap-3 rounded-2xl border border-emerald-300/18 bg-emerald-300/[0.075] px-3.5 py-2 shadow-[0_16px_46px_rgba(0,0,0,0.30)] backdrop-blur-xl`}>
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300/45" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-300 shadow-[0_0_16px_rgba(110,231,183,0.55)]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[0.74rem] font-black leading-none text-white/88">
          {availability.label || "AI T\u00fcrk\u00e7e Altyaz\u0131 haz\u0131r"}
        </span>
        <span className="mt-1 block truncate text-[0.62rem] font-bold uppercase tracking-[0.16em] text-white/38">
          Fallback {"\u2022"} {quality.cue_count} cue {"\u2022"} kalite temiz
        </span>
      </span>
      {srtUrl && (
        <a
          href={srtUrl}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="ml-1 shrink-0 rounded-full border border-white/10 bg-white/[0.075] px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-[0.14em] text-white/64 transition-colors hover:border-emerald-200/30 hover:bg-emerald-200/12 hover:text-white"
        >
          SRT test
        </a>
      )}
    </div>
  );
};
