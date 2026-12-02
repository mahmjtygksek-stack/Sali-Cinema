/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Media } from "../types";
import { Star, Award, Tv } from "lucide-react";

const getTmdbPath = (url: string) => {
  const match = url.match(/^(https:\/\/image\.tmdb\.org\/t\/p)\/(w300|w500|w780|w1280|original)(\/.+)$/);
  return match ? { base: match[1], path: match[3] } : null;
};

const buildTmdbSrcSet = (url: string, layout: "poster" | "landscape") => {
  const parsed = getTmdbPath(url);
  if (!parsed) return undefined;

  if (layout === "poster") {
    return `${parsed.base}/w500${parsed.path} 500w, ${parsed.base}/w780${parsed.path} 780w`;
  }

  return `${parsed.base}/w780${parsed.path} 780w, ${parsed.base}/w1280${parsed.path} 1280w`;
};

interface MediaCardProps {
  media: Media;
  isFocused: boolean;
  onClick: () => void;
  id?: string;
  layout?: "poster" | "landscape";
  expandOnFocus?: boolean;
  isExpanded?: boolean;
  expandedWidth?: number;
}

const MediaCardComponent: React.FC<MediaCardProps> = ({
  media,
  isFocused,
  onClick,
  id,
  layout = "poster",
  expandOnFocus = false,
  isExpanded = false,
  expandedWidth = 310 * 16 / 9
}) => {
  const isLandscape = layout === "landscape";
  const [requestedBackdrop, setRequestedBackdrop] = useState("");
  const [loadedBackdrop, setLoadedBackdrop] = useState("");

  if (expandOnFocus) {
    const poster = media.posterUrl || media.cardBackdropUrl || media.backdropUrl;
    const backdrop = media.cardBackdropUrl || media.backdropUrl || media.posterUrl;
    // Request the alternate image only for a card that has actually opened.
    // Retaining it while this card is mounted permits the reverse crossfade.
    const backdropRequested = isExpanded || requestedBackdrop === backdrop;
    const showBackdrop = isExpanded && loadedBackdrop === backdrop;

    return (
      <div id={id} onClick={onClick} className="sali-expanding-card relative w-full cursor-pointer select-none group" data-expanded={isExpanded}>
        <div className="relative h-[310px] rounded-[22px] p-[5px] bg-transparent opacity-100">
          <div
            aria-hidden="true"
            className={`sali-expanding-card-frame pointer-events-none absolute inset-0 rounded-[inherit] bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.95),0_0_22px_rgba(255,255,255,0.42),0_14px_34px_rgba(0,0,0,0.72)] ${isExpanded ? "opacity-100" : "opacity-0"}`}
          />
          <div className="relative h-full w-full overflow-hidden rounded-[16px] bg-black">
            <img
              data-card-image="poster"
              src={poster || undefined}
              srcSet={poster ? buildTmdbSrcSet(poster, "poster") : undefined}
              sizes="217px"
              alt={media.title}
              referrerPolicy="no-referrer"
              loading={isFocused || isExpanded ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={isFocused || isExpanded ? "high" : "auto"}
              className={`sali-expanding-card-image absolute inset-0 h-full w-full object-cover object-center [image-rendering:auto] ${showBackdrop ? "opacity-0" : "opacity-100"} ${isExpanded ? "brightness-100 saturate-100" : "brightness-[0.58] saturate-[0.88] group-hover:brightness-[0.72]"}`}
            />
            <img
              data-card-image="backdrop"
              src={backdropRequested && backdrop ? backdrop : undefined}
              srcSet={backdropRequested && backdrop ? buildTmdbSrcSet(backdrop, "landscape") : undefined}
              sizes={`${expandedWidth}px`}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              loading={isExpanded ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={isExpanded ? "high" : "auto"}
              onLoad={() => {
                setRequestedBackdrop(backdrop);
                setLoadedBackdrop(backdrop);
              }}
              className={`sali-expanding-card-image absolute inset-0 h-full w-full object-cover object-center [image-rendering:auto] ${showBackdrop ? "opacity-100" : "opacity-0"}`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/18 to-transparent" />
          </div>
        </div>
        <h3 className={`sali-expanding-card-title mt-5 truncate font-sans text-[1.28rem] font-medium tracking-normal ${isExpanded ? "text-white" : "text-white/58"}`}>
          {media.title}
        </h3>
      </div>
    );
  }

  if (isLandscape) {
    return (
      <div
        id={id}
        onClick={onClick}
        className="relative flex-shrink-0 w-[410px] max-w-[calc(100vw-7rem)] cursor-pointer select-none group"
      >
        <div
          className="relative aspect-[16/9] rounded-[22px] p-[5px] bg-transparent opacity-100"
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-[inherit] bg-white shadow-[0_0_0_1px_rgba(255,255,255,0.95),0_0_22px_rgba(255,255,255,0.42),0_14px_34px_rgba(0,0,0,0.72)] transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isFocused ? "opacity-100" : "opacity-0"}`}
          />
          <div className="relative h-full w-full overflow-hidden rounded-[16px] bg-black">
            <img
              src={media.cardBackdropUrl || media.backdropUrl}
              srcSet={buildTmdbSrcSet(media.cardBackdropUrl || media.backdropUrl, "landscape")}
              sizes="(min-width: 522px) 410px, calc(100vw - 7rem)"
              alt={media.title}
              referrerPolicy="no-referrer"
              loading={isFocused ? "eager" : "lazy"}
              decoding="async"
              fetchPriority={isFocused ? "high" : "auto"}
              className={`h-full w-full object-cover object-center transition-[filter] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] [image-rendering:auto] ${
                isFocused
                  ? "brightness-100 saturate-100"
                  : "brightness-[0.58] saturate-[0.88] group-hover:brightness-[0.72]"
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/18 to-transparent" />
          </div>
        </div>

        <h3
          className={`mt-5 truncate font-sans text-[1.28rem] font-medium tracking-normal transition-colors duration-200 ${
            isFocused ? "text-white" : "text-white/58"
          }`}
        >
          {media.title}
        </h3>
      </div>
    );
  }

  return (
    <div
      id={id}
      onClick={onClick}
      className={`relative flex-shrink-0 rounded-xl cursor-pointer transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] group select-none ${
        isLandscape
          ? "w-[36rem] md:w-[40rem] aspect-[16/9]"
          : "h-[310px] w-[217px]"
      } ${
        isFocused
          ? "z-10 opacity-100"
          : "scale-100 opacity-85 hover:opacity-100"
      }`}
    >
      {/* Rasterize the existing glow at a fixed radius; animate only opacity.
          Interpolating box-shadow rebuilt its blurred pixels on every frame. */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[inherit] shadow-[0_0_0_1px_rgba(255,255,255,0.85),0_0_22px_rgba(255,255,255,0.34),0_14px_34px_rgba(0,0,0,0.72)] transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${isFocused ? "opacity-100" : "opacity-0"}`}
      />
      {/* Skip offscreen content, while the outer glow can still fade beyond the border. */}
      <div style={{ contentVisibility: isFocused ? "visible" : "auto" }} className={`relative h-full w-full overflow-hidden rounded-[inherit] border-4 ${isFocused ? "border-white" : "border-transparent"}`}>
      <img
        src={isLandscape ? (media.cardBackdropUrl || media.backdropUrl) : media.posterUrl}
        srcSet={buildTmdbSrcSet(isLandscape ? (media.cardBackdropUrl || media.backdropUrl) : media.posterUrl, isLandscape ? "landscape" : "poster")}
        sizes={isLandscape ? "(min-width: 522px) 410px, calc(100vw - 7rem)" : "217px"}
        alt={media.title}
        referrerPolicy="no-referrer"
        loading={isFocused ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={isFocused ? "high" : "auto"}
        className="w-full h-full object-cover object-center [image-rendering:auto]"
      />

      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent opacity-90 transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-95" />

      <div className="absolute top-4 left-4 flex flex-col gap-1.5 z-10 pointer-events-none">
        {media.isSaliExclusive && (
          <span className="bg-white text-black font-sans font-black tracking-widest text-[10px] md:text-[11px] px-3 py-1 rounded uppercase shadow-lg shadow-white/5">
            SALI ÖZEL
          </span>
        )}
        {media.type === "show" && (
          <span className="bg-black/80 text-white border border-white/10 font-sans font-medium tracking-wide text-[10px] md:text-[11px] px-2 py-1 rounded uppercase flex items-center gap-1 shadow-md">
            <Tv size={8} /> DİZİ
          </span>
        )}
      </div>

      {media.awards && (
        <div className="absolute top-4 right-4 z-10 bg-black/80 p-1.5 rounded-full border border-white/15 shadow-md">
          <Award size={11} className="text-white/75" />
        </div>
      )}

      <div className="absolute bottom-0 left-0 right-0 p-5 flex flex-col gap-1 z-10">
        <div className="flex items-center justify-between text-xs md:text-sm font-mono font-bold">
          <div className="flex items-center gap-1 text-emerald-400 font-black">
            <Star size={14} fill="currentColor" className="text-emerald-400" />
            <span>{media.rating.toFixed(1)}</span>
          </div>
          <span className="text-zinc-400">{media.year}</span>
        </div>

        <h3 className="text-zinc-100 font-sans text-sm md:text-base font-semibold tracking-tight leading-snug line-clamp-2 group-hover:text-white transition-colors">
          {media.title}
        </h3>

        <span className="text-[10px] md:text-xs font-sans font-light text-zinc-500 tracking-wide uppercase">
          {media.runtime}
        </span>
      </div>

      <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/5 to-white/15 pointer-events-none" />

      {isFocused && (
        <div className="absolute inset-0 rounded-[inherit] ring-1 ring-white/70 pointer-events-none" />
      )}
      </div>
    </div>
  );
};

export const MediaCard = React.memo(MediaCardComponent, (prev, next) => (
  prev.media === next.media &&
  prev.isFocused === next.isFocused &&
  prev.id === next.id &&
  prev.layout === next.layout &&
  prev.expandOnFocus === next.expandOnFocus &&
  prev.isExpanded === next.isExpanded &&
  prev.expandedWidth === next.expandedWidth
));
