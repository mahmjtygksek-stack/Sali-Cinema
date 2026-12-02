# Studio Logo Performance Fix

This patch keeps the Kodi local studio logo system, but removes the heavy runtime behavior that caused UI lag.

## What changed

- Studio manifest is now fetched once globally instead of once per StudioLogo component.
- Studio logo resolution is cached per studio name/id.
- Logo dark/light canvas analysis is cached per image source.
- Candidate URLs are filtered through the manifest before use, so the app no longer fires many 404 image requests.
- Fuzzy lookup now runs only as a last fallback, with a stricter threshold and cached precomputed entries.
- Fuzzy lookup is disabled for weak/short names that caused unnecessary scans.
- Brand/card visuals, hero, row layout, keyboard navigation, command strip, and TMDb filters were not changed.

## Main goal

Fix heavy stutter/lag caused by the 7k+ Kodi logo resolver while preserving the Kodi-style logo behavior.
