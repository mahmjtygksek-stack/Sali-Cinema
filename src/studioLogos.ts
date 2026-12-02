/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Local Kodi studio logos (extracted from resource.images.studios.coloured).
 *
 * Keyed by the studio slug used in data.ts (Media.studio). The value is a path
 * to a local asset. Place the PNGs under: public/studios/coloured/<slug>.png
 *
 * IMPORTANT: This is a static dictionary — NO filesystem scanning, NO fuzzy
 * resolver. Lookups are O(1) and the result is cached. If a local file is
 * missing at runtime, <StudioLogo> automatically falls back to the TMDb logo,
 * then to a plain text label. We never draw fake/invented logos.
 */

const LOGO_DIR = "/studios/coloured";

// Known local logos (slugs come from data.ts STUDIOS / Media.studio)
export const STUDIO_LOGO_PATHS: Record<string, string> = {
  a24: `${LOGO_DIR}/a24.png`,
  amazon_mgm: `${LOGO_DIR}/amazon_mgm.png`,
  disney: `${LOGO_DIR}/disney.png`,
  dreamworks: `${LOGO_DIR}/dreamworks.png`,
  hbo: `${LOGO_DIR}/hbo.png`,
  legendary: `${LOGO_DIR}/legendary.png`,
  lionsgate: `${LOGO_DIR}/lionsgate.png`,
  marvel_studios: `${LOGO_DIR}/marvel_studios.png`,
  netflix: `${LOGO_DIR}/netflix.png`,
  paramount: `${LOGO_DIR}/paramount.png`,
  pixar: `${LOGO_DIR}/pixar.png`,
  sony: `${LOGO_DIR}/sony.png`,
  universal: `${LOGO_DIR}/universal.png`,
  warner_bros: `${LOGO_DIR}/warner_bros.png`,
  // Add more as you extract them, e.g.:
  // columbia: `${LOGO_DIR}/columbia.png`,
  // dc_studios: `${LOGO_DIR}/dc_studios.png`,
};

/** Normalize a studio name into a slug-ish key for alias matching. */
const normalize = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[.,'"]/g, "")
    .replace(/&/g, "and")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .trim();

/**
 * Optional aliases: map a normalized studio NAME (from TMDb) to a known slug.
 * Only add entries you actually have a local logo for. Anything not here simply
 * falls through to the TMDb logo.
 */
const NAME_ALIASES: Record<string, string> = {
  warner_bros_pictures: "warner_bros",
  warner_bros: "warner_bros",
  universal_pictures: "universal",
  paramount_pictures: "paramount",
  walt_disney_pictures: "disney",
  sony_pictures: "sony",
  lionsgate_films: "lionsgate",
  dreamworks_animation: "dreamworks",
  pixar_animation_studios: "pixar",
  amazon_mgm_studios: "amazon_mgm",
  legendary_entertainment: "legendary",
  marvel_studios: "marvel_studios",
};

// Resolution cache: key -> resolved local path or null (so we never recompute)
const cache = new Map<string, string | null>();

/**
 * Return a LOCAL studio logo path if we have one, else null.
 * Tries: slug (studioId) -> normalized-name alias. O(1), cached.
 */
export function resolveLocalStudioLogo(
  studioId?: string,
  studioName?: string,
): string | null {
  const key = `${studioId ?? ""}|${studioName ?? ""}`;
  if (cache.has(key)) return cache.get(key)!;

  let path: string | null = null;
  if (studioId && STUDIO_LOGO_PATHS[studioId]) {
    path = STUDIO_LOGO_PATHS[studioId];
  } else if (studioName) {
    const slug = NAME_ALIASES[normalize(studioName)];
    if (slug && STUDIO_LOGO_PATHS[slug]) path = STUDIO_LOGO_PATHS[slug];
  }

  cache.set(key, path);
  return path;
}
