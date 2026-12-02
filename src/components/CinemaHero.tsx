/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Media } from "../types";
import { Play, Plus, Star, Info } from "lucide-react";
import { StudioLogo } from "./StudioLogo";

interface CinemaHeroProps {
  media: Media;
  isWatchlisted: boolean;
  onToggleWatchlist: () => void;
  onOpenDetails: () => void;
  onPlayDemo: () => void;
  isCollapsed?: boolean;
  showStudioLogo?: boolean;
  studioLogoMode?: "hero" | "shelf";
}

const formatRuntime = (media: Media) => {
  if (media.runtime) return media.runtime;
  return "";
};

const clampOverview = (overview: string) => {
  const normalized = overview.replace(/\s+/g, " ").trim();
  if (normalized.length <= 178) return normalized;

  const sentenceBreak = normalized.lastIndexOf(".", 174);
  const cutAt = sentenceBreak > 110 ? sentenceBreak + 1 : normalized.lastIndexOf(" ", 174);
  return `${normalized.slice(0, Math.max(cutAt, 130)).trimEnd()}...`;
};

const getSizedTmdbImageUrl = (url: string, size: "w780" | "w1280" = "w1280") => (
  url.replace(/^(https:\/\/image\.tmdb\.org\/t\/p)\/(?:w300|w500|w780|w1280|original)(\/.+)$/i, `$1/${size}$2`)
);

export const CinemaHero: React.FC<CinemaHeroProps> = ({
  media,
  isWatchlisted,
  onToggleWatchlist,
  onOpenDetails,
  onPlayDemo,
  isCollapsed = false,
  showStudioLogo = true,
  studioLogoMode = "hero"
}) => {
  const displayMedia = media;
  const heroImageUrl = getSizedTmdbImageUrl(displayMedia.heroBackdropUrl || displayMedia.backdropUrl, "w1280");

  const runtime = formatRuntime(displayMedia);
  const tmdbRating = (displayMedia.tmdbRating ?? displayMedia.rating).toFixed(1);
  const overview = React.useMemo(() => clampOverview(displayMedia.overview), [displayMedia.overview]);

  return (
    <section
      id="cinema-hero-section"
      className={`sali-cinema-hero relative z-20 w-full overflow-hidden select-none transition-opacity duration-[180ms] ease-out ${
        isCollapsed ? "h-[7vh] opacity-40" : "h-[56vh]"
      }`}
    >
        <div
          className={`absolute inset-0 transition-opacity duration-[180ms] ease-out ${
            isCollapsed ? "opacity-35" : "opacity-100"
          }`}
        >
          <img
            src={heroImageUrl}
            alt={displayMedia.title}
            referrerPolicy="no-referrer"
            decoding="async"
            fetchPriority="high"
            className="sali-hero-art pointer-events-none absolute inset-0 z-0 h-full w-full object-cover object-[68%_center] [image-rendering:auto] md:fixed md:left-auto md:right-0 md:top-0 md:h-[66.67vh] md:w-[66.67vw] md:object-center"
          />

          {/* Kodi/Fuse-style fullscreen fanart treatment.
              Kodi uses the spotlight fanart as a screen-wide background layer, not as a cropped hero-box image.
              These fixed overlays keep the subject on the right while making the left text stack readable. */}
          <div
          className="sali-hero-shade pointer-events-none absolute inset-0 z-[1] h-full w-full md:fixed md:left-auto md:right-0 md:top-0 md:h-[66.67vh] md:w-[66.67vw]"
          style={{
            background: `
              linear-gradient(to right, #050505 0%, rgba(5,5,5,0.6) 16%, rgba(5,5,5,0) 42%),
              linear-gradient(to top, #050505 0%, rgba(5,5,5,0.6) 16%, rgba(5,5,5,0) 42%)
            `,
          }}
        />

          <div
            aria-hidden={isCollapsed}
            className={`sali-hero-content relative z-10 flex h-full flex-col justify-between px-[5.2vw] pt-[7.2vh] pb-[3.4vh] transition-[opacity,transform] duration-[180ms] ease-out ${
              isCollapsed
                ? "invisible pointer-events-none translate-y-2.5 opacity-0"
                : "visible translate-y-0 opacity-100"
            }`}
          >
            <div className="max-w-[90vw] md:max-w-[52vw]">
              {/* Clearlogo slot: TMDb logo first, then text title fallback. */}
              <div className="max-w-[90vw] md:max-w-[min(52vw,56rem)]">
                {displayMedia.clearLogoUrl ? (
                  <img
                    src={displayMedia.clearLogoUrl}
                    alt={displayMedia.title}
                    referrerPolicy="no-referrer"
                    className="max-h-[5.4rem] max-w-[72vw] object-contain object-left drop-shadow-[0_10px_34px_rgba(0,0,0,0.92)] md:max-h-[clamp(4.6rem,8.2vw,9.4rem)] md:max-w-[min(38vw,42rem)]"
                  />
                ) : (
                  <h1 className="text-white font-sans text-[clamp(2.25rem,12vw,3.4rem)] font-black leading-[0.92] tracking-[-0.035em] drop-shadow-[0_8px_34px_rgba(0,0,0,0.90)] md:text-[clamp(3.15rem,4.65vw,6.15rem)] md:leading-[0.88] md:tracking-[-0.045em]">
                    {displayMedia.title}
                  </h1>
                )}
                {displayMedia.originalTitle && displayMedia.originalTitle !== displayMedia.title && !displayMedia.clearLogoUrl && (
                  <div className="mt-4 text-[clamp(0.72rem,0.78vw,1rem)] font-black uppercase tracking-[0.34em] text-white/42">
                    {displayMedia.originalTitle}
                  </div>
                )}
              </div>

              {/* Catalog metadata only. Actual codec/HDR/source badges belong to
                  the selected playback source and are shown inside the player. */}
              <div className="mt-5 flex flex-wrap items-center gap-3 text-[clamp(1rem,1.28vw,1.68rem)] font-medium text-white/70">
                <span className="rounded bg-white/88 px-2.5 py-0.5 text-[0.78em] font-black leading-none text-black shadow-[0_0_18px_rgba(255,255,255,0.16)]">
                  {displayMedia.type === "show" ? "DİZİ" : "FİLM"}
                </span>
                <span className="text-white/35">•</span>
                <span>{displayMedia.year}</span>
                {runtime && (
                  <>
                    <span className="text-white/35">•</span>
                    <span>{runtime}</span>
                  </>
                )}
              </div>

              <p className="sali-hero-overview mt-4 min-h-[2.65em] max-h-[2.65em] max-w-[86vw] overflow-hidden text-[clamp(0.9rem,4vw,1rem)] font-medium leading-[1.48] text-white/68 drop-shadow-[0_4px_20px_rgba(0,0,0,0.82)] md:max-w-[50vw] md:text-[clamp(0.95rem,1.08vw,1.28rem)]">
                {overview}
              </p>

              <div className="sali-hero-ratings mt-8 flex items-center gap-2.5 text-[clamp(1rem,1.25vw,1.56rem)] text-white/76">
                <Star size={21} fill="currentColor" className="text-emerald-300" />
                <span className="text-[0.62em] font-black uppercase tracking-[0.18em] text-white/48">TMDB</span>
                <span>{tmdbRating}</span>
              </div>
            </div>

            {showStudioLogo && !isCollapsed && (
              <div
                className={`pointer-events-none fixed right-[5.6vw] bottom-[7.2vh] z-[4] drop-shadow-[0_10px_28px_rgba(0,0,0,0.98)] ${
                  studioLogoMode === "shelf" ? "scale-[0.9] opacity-80" : "opacity-90"
                }`}
              >
                <StudioLogo
                  studioId={displayMedia.studio}
                  studioName={displayMedia.studioName}
                  logoUrl={displayMedia.studioLogoUrl}
                  size="lg"
                />
              </div>
            )}

            {/* Keep existing controls available, but visually subordinate to the Kodi-style info stack. */}
            <div className="sali-hero-actions absolute bottom-[3.2vh] left-[5.2vw] flex items-center gap-3">
              <button
                type="button"
                onClick={onPlayDemo}
                className="flex h-10 items-center gap-2 rounded-lg bg-white px-3 text-xs font-black text-black shadow-[0_0_28px_rgba(255,255,255,0.20)] transition-opacity hover:opacity-90 md:h-11 md:gap-3 md:px-5 md:text-sm"
              >
                <Play size={16} fill="currentColor" />
                Oynat
              </button>
              <button
                type="button"
                onClick={onToggleWatchlist}
                className="flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.055] px-3 text-xs font-black text-white/88 transition-colors hover:bg-white/[0.10] md:h-11 md:gap-3 md:px-5 md:text-sm"
              >
                <Plus size={16} />
                {isWatchlisted ? "Listede" : "Listeye Ekle"}
              </button>
              <button
                type="button"
                onClick={onOpenDetails}
                className="flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/[0.055] px-3 text-xs font-black text-white/88 transition-colors hover:bg-white/[0.10] md:h-11 md:gap-3 md:px-5 md:text-sm"
              >
                <Info size={16} />
                Detaylar
              </button>
            </div>
          </div>
        </div>
    </section>
  );
};
