# Tea Shop Productions Studio Logo Fix

- Tea Shop Productions was falling back to a tiny plain text label because the Kodi coloured XBT pack does not include a matching Tea Shop logo file.
- Added a dedicated Tea Shop Productions SVG-like React fallback in `src/components/StudioLogo.tsx`.
- The fallback uses a clean white/silver icon + stacked text so it remains visible on the black Kodi/Fuse-style bottom furniture area.
- Other studio logos are unchanged: Kodi local logos are still preferred, then TMDb logo, then generic text fallback.

Changed file:
- `src/components/StudioLogo.tsx`
