/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from "react";

interface StudioLogoProps {
  studioId: string;
  className?: string;
  size?: "sm" | "md" | "lg";
  logoUrl?: string;
  studioName?: string;
}

const studioIdCandidates: Record<string, string[]> = {
  new_line_cinema: [
    "new line cinema.png",
    "new line productions.png",
    "newlinecinema.png"
  ],
  lionsgate: [
    "lionsgate.png",
    "lionsgate productions.png",
    "lionsgate films.png"
  ],
  pixar: [
    "pixar.png",
    "pixar animation studios.png",
    "disney pixar.png"
  ],
  warner_bros: [
    "warner bros pictures.png",
    "warner bros. pictures.png",
    "warner bros.png",
    "warner bros. entertainment.png"
  ],
  marvel_studios: ["marvel studios.png", "marvel.png"],
  disney: [
    "walt disney pictures.png",
    "disney.png",
    "disney studios.png"
  ],
  universal: [
    "universal pictures.png",
    "universal.png",
    "universal studios.png"
  ],
  paramount: ["paramount pictures.png", "paramount.png"],
  sony: ["sony pictures.png", "sony.png", "sony pictures entertainment.png"],
  columbia: ["columbia pictures.png", "columbia.png"],
  dreamworks: ["dreamworks animation.png", "dreamworks.png"],
  a24: ["a24.png"],
  netflix: ["netflix.png"],
  hbo: ["hbo.png"],
  legendary: ["legendary pictures.png", "legendary entertainment.png", "legendary.png"],
  dc_studios: ["dc studios.png", "dc entertainment.png", "dc films.png"],
  amazon_mgm: [
    "amazon mgm studios.png",
    "mgm.png",
    "metro-goldwyn-mayer.png",
    "metro goldwyn mayer.png"
  ],
  twentieth_century: [
    "20th century studios.png",
    "20th century fox.png",
    "20th century.png"
  ],
  tea_shop_productions: [
    "tea shop productions.png",
    "tea shop.png"
  ],
  "20th_century": [
    "20th century studios.png",
    "20th century fox.png",
    "20th century.png"
  ]
};

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizeStudioName(value?: string) {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\s+/g, " ");
}

function withoutLegalSuffixes(value: string) {
  return value
    .replace(/\b(incorporated|inc|llc|ltd|limited|corp|corporation|company|co)\b\.?/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function withoutPunctuation(value: string) {
  return value
    .replace(/[.’'`]/g, "")
    .replace(/[.:,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildKodiCandidates(studioId: string, studioName?: string) {
  const idList = studioIdCandidates[studioId] ?? [];
  const clean = normalizeStudioName(studioName);
  const noPunctuation = withoutPunctuation(clean);
  const noSuffix = withoutLegalSuffixes(clean);
  const noSuffixNoPunctuation = withoutPunctuation(noSuffix);

  const nameList = [
    clean,
    noPunctuation,
    noSuffix,
    noSuffixNoPunctuation,
    clean.replace(/pictures$/, "pictures"),
    clean.replace(/films$/, "films"),
    clean.replace(/studios$/, "studios"),
    clean.replace(/productions$/, "productions")
  ]
    .filter(Boolean)
    .map(v => (v.endsWith(".png") ? v : `${v}.png`));

  return unique([...idList, ...nameList]);
}

function kodiAssetUrl(fileName: string) {
  // Vite serves public/ at site root. encodeURI keeps slashes but escapes spaces.
  return encodeURI(`/studios/kodi/${fileName}`);
}


// Pixel analysis is identical for every appearance of the same decoded asset.
// Bound the cache so browsing a large catalog cannot retain unbounded entries.
const logoLightnessCache = new Map<string, boolean>();
function shouldLightenStudioLogo(image: HTMLImageElement) {
  const source = image.currentSrc || image.src;
  if (logoLightnessCache.has(source)) return logoLightnessCache.get(source)!;
  try {
    const width = Math.max(1, Math.min(96, image.naturalWidth || image.width || 1));
    const height = Math.max(1, Math.round(width * ((image.naturalHeight || image.height || 1) / (image.naturalWidth || image.width || 1))));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;

    ctx.drawImage(image, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;

    let visible = 0;
    let dark = 0;
    let light = 0;
    let luminanceTotal = 0;

    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3];
      if (alpha < 32) continue;

      const red = data[i];
      const green = data[i + 1];
      const blue = data[i + 2];
      const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

      visible += 1;
      luminanceTotal += luminance;
      if (luminance < 72) dark += 1;
      if (luminance > 150) light += 1;
    }

    const averageLuminance = luminanceTotal / visible;
    const darkRatio = dark / visible;
    const lightRatio = light / visible;

    // Kodi coloured pack is mostly readable already, but some logos are black/dark ink.
    // Only those get a white/silver adaptive filter. Bright or already coloured logos stay unchanged.
    const result = visible >= 24 && averageLuminance < 88 && darkRatio > 0.58 && lightRatio < 0.16;
    if (source) {
      if (logoLightnessCache.size >= 128) logoLightnessCache.delete(logoLightnessCache.keys().next().value!);
      logoLightnessCache.set(source, result);
    }
    return result;
  } catch {
    // Cross-origin TMDb logos may not be readable by canvas. Keep them unchanged.
    return false;
  }
}

const StudioLogoComponent: React.FC<StudioLogoProps> = ({
  studioId,
  className = "",
  size = "md",
  logoUrl = "",
  studioName = ""
}) => {
  const sizeClasses = {
    sm: "h-7 md:h-8 text-xs",
    md: "h-10 md:h-12 text-sm",
    lg: "h-16 md:h-20 text-lg"
  };

  const localSources = useMemo(
    () => buildKodiCandidates(studioId, studioName).map(kodiAssetUrl),
    [studioId, studioName]
  );

  const sources = useMemo(
    () => unique([...localSources, logoUrl].filter(Boolean)),
    [localSources, logoUrl]
  );

  const [sourceIndex, setSourceIndex] = useState(0);
  const [needsLightFilter, setNeedsLightFilter] = useState(false);

  useEffect(() => {
    setSourceIndex(0);
    setNeedsLightFilter(false);
  }, [studioId, studioName, logoUrl]);

  const currentSource = sources[sourceIndex];

  useEffect(() => {
    setNeedsLightFilter(false);
  }, [currentSource]);

  if (!currentSource) {
    return (
      <div
        className={`select-none ${sizeClasses[size]} ${className} flex items-center justify-center`}
        title={studioName || studioId}
      >
        <span
          className="font-sans text-xs md:text-sm font-bold tracking-[0.34em] uppercase text-zinc-100/90"
          style={{ textShadow: "0 0 20px rgba(255,255,255,0.20), 0 10px 24px rgba(0,0,0,0.95)" }}
        >
          {(studioName || studioId || "STUDIO").replace(/_/g, " ")}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`select-none ${sizeClasses[size]} ${className} flex items-center justify-center`}
      title={studioName || studioId}
    >
      <img
        key={currentSource}
        src={currentSource}
        alt={studioName || studioId}
        crossOrigin={currentSource.startsWith("http") ? "anonymous" : undefined}
        referrerPolicy="no-referrer"
        className="h-full w-auto max-w-[15rem] object-contain opacity-95 transition-[filter,opacity] duration-300"
        onLoad={event => setNeedsLightFilter(shouldLightenStudioLogo(event.currentTarget))}
        onError={() => setSourceIndex(index => index + 1)}
        style={{
          // Kodi/Fuse mantığı: önce coloured logo kendi rengiyle gösterilir.
          // Ancak logo siyah/koyu mürekkep gibi gelirse otomatik beyaz/silver okunur moda alınır.
          filter: needsLightFilter
            ? "brightness(0) invert(1) contrast(1.16) drop-shadow(0 9px 22px rgba(0,0,0,0.95)) drop-shadow(0 0 18px rgba(255,255,255,0.22))"
            : "brightness(1.05) contrast(1.05) drop-shadow(0 9px 22px rgba(0,0,0,0.95)) drop-shadow(0 0 12px rgba(255,255,255,0.10))"
        }}
      />
    </div>
  );
};

export const StudioLogo = React.memo(StudioLogoComponent);
