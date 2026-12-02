# AI Subtitle Player Preflight

This is a read-only audit for a future AI subtitle player integration. No player behavior, backend endpoint, or source priority behavior was changed.

## 1. Current EmbyPlayer Subtitle Support

`src/components/EmbyPlayer.tsx` already has an internal subtitle system.

- It does not use native browser `<track>` elements.
- It does not use `video.textTracks`, `addTextTrack`, Video.js, hls.js, Shaka, or dash.js.
- It renders subtitles itself as an overlay above the player controls.
- It parses subtitle text with `parseSubtitleText`.
- The parser accepts both SRT-style timestamps and VTT-style timestamps.
- The upload input accepts `.srt`, `.vtt`, `.webvtt`, `text/vtt`, and `application/x-subrip`.
- Embedded subtitle streams are served from the backend as `.vtt`.
- Cached/manual/OpenSubtitles subtitle files can be `.srt` or `.vtt`.

Important detail: native browser `<track>` would require WebVTT, not SRT. This player currently bypasses native `<track>`, so SRT can work if it is fetched as text and passed through `parseSubtitleText`.

## 2. How Subtitle Data Reaches The Player

The player receives one `source: PlayerSource` prop from `DetailView`.

`PlayerSource` currently contains media playback fields such as:

- `src`
- `transcodeAudioSrc`
- `title`
- `mediaKey`
- `type`
- `tmdbId`
- `seasonNumber`
- `episodeNumber`
- `filename`
- `filesize`
- `runtimeSeconds`

It does not currently contain a subtitle array/list prop.

Subtitle candidates are loaded inside `EmbyPlayer` after the player opens:

- `subtitleCatalogMeta` is built from `PlayerSource`.
- `POST /api/subtitles/catalog` returns `cachedTracks`.
- Cached tracks have `{ id, label, language, source, url }`.
- `loadCachedSubtitleTrack(track)` fetches `track.url`, parses SRT/VTT text, then activates it.
- Embedded RD subtitle tracks come from `/api/real-debrid/subtitles/:sessionId`.
- A selected embedded subtitle is converted by backend to WebVTT via `/api/real-debrid/subtitles/:sessionId/:streamIndex.vtt`.

So the current player subtitle integration point is not `<track>`. It is a `CachedSubtitleTrackItem`-style object with a safe text URL.

## 3. Existing Official/Human Subtitle Flow

Found:

- `server.mjs` has OpenSubtitles support.
- `POST /api/subtitles/catalog` lists cached subtitles and may auto-download from OpenSubtitles when configured.
- `GET /api/subtitles/cache/:cacheKey/:fileName` serves cached `.srt` or `.vtt` files.
- `EmbyPlayer` shows these under "Otomatik / Kayitli".
- Turkish cached/OpenSubtitles tracks can auto-load.

Not found:

- No separate frontend official/human candidate helper was found.
- No native browser text track pipeline was found.
- No subtitle list is passed through `PlayerSource`.

Existing AI note:

- `EmbyPlayer` still contains the older `/api/subtitles/generate-turkish` flow. That flow is not the new local AI subtitle library. It is a separate legacy OpenAI/cache path and should not be mixed with the new AI library without a feature flag.

## 4. Safest Integration Options

### Option A: Use Backend SRT Directly

Use `/api/ai-subtitles/file?...` as a `CachedSubtitleTrackItem.url`.

Pros:

- Current custom parser can parse SRT.
- No browser `<track>` limitation.
- Smallest future player change.

Cons:

- It couples the new AI library directly to the current custom parser.
- If the player later switches to native `<track>`, SRT will not be enough.

### Option B: Add Backend SRT-to-VTT Endpoint

Add a read-only endpoint such as `/api/ai-subtitles/vtt?...` that converts ready AI SRT to WebVTT on the fly.

Pros:

- Browser-native safe.
- Also works with the current parser.
- Keeps future player options open.
- No player change required for Step 24.

Cons:

- One more backend endpoint.
- Needs strict structure/path safety like the existing SRT endpoint.

### Option C: Manual AI Subtitle Selection In Player

Only when the user opens the subtitle menu and chooses "AI Turkce Altyazi", add/load the AI track.

Pros:

- Does not override official/human subtitles.
- No auto-selection surprise.
- Easy to feature flag.

Cons:

- Requires touching `EmbyPlayer`.
- Should wait until after backend VTT/SRT serving is locked.

## 5. Risk Analysis

- Native browser `<track>` does not support SRT reliably; WebVTT is the safe native format.
- Current player does not use native `<track>`, so direct SRT text works through the custom parser.
- The main break risk is the existing auto-load logic in `EmbyPlayer`: Turkish cached tracks can auto-load, and the old AI generation path can run if configured.
- AI library integration must not be mixed into that auto-load path until a feature flag is added.
- Adding a read-only VTT endpoint does not affect autoplay or stream behavior.
- Adding AI directly to `cachedSubtitleTracks` can affect subtitle menu order and possibly auto-selection if it is treated as Turkish cache. That should be guarded carefully.

## 6. Recommended Step 24 Plan

Safest Step 24:

1. Keep `EmbyPlayer` untouched.
2. Add a backend-only read-only endpoint:
   - `GET /api/ai-subtitles/vtt?title=...&season=...&episode=...&language=tr`
3. The endpoint should:
   - Read the already-ready AI SRT from the library.
   - Convert SRT timestamps from `00:00:00,000` to WebVTT `00:00:00.000`.
   - Prefix `WEBVTT`.
   - Keep cue order and text unchanged.
   - Reuse the same quality gate as `/api/ai-subtitles/candidates`.
   - Never run the AI pipeline/cache/force.
4. Optionally extend AI candidate responses with `vtt_url`, while keeping `srt_url`.
5. Leave player integration for Step 25.

Recommended Step 25:

1. Add a feature flag such as `includeAiSubtitleLibrary`.
2. In `EmbyPlayer`, only add AI as a manual subtitle menu item.
3. Do not auto-select AI if official/human Turkish subtitles exist.
4. Keep AI candidate `source_priority: fallback`.

## 7. Safety Result

- `EmbyPlayer.tsx` was not changed in this audit.
- `server.mjs` was not changed in this audit.
- No AI pipeline was run.
- No cache generation was run.
- No subtitle was attached to the player.
- No automatic subtitle selection was added.
