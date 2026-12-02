# Kodi backdrop object-position fix

Only `src/components/CinemaHero.tsx` was changed.

What changed:
- Hero backdrop is kept as fullscreen background furniture.
- Backdrop width is widened to `116vw` so wide-screen crops behave closer to Kodi/Fuse and subject sits more naturally toward the right.
- Object position changed from `68% center` to `center 22%` to avoid cutting/over-darkening the subject vertically.
- Scrim overlays were reduced so the image keeps more detail while left text remains readable.
- Bottom fade was shortened from `64vh` to `52vh` to avoid a dead-black middle zone.
- Top vignette was reduced from `22vh` to `10vh`.

Untouched:
- rows
- cards
- navigation
- command strip
- studio logo system
- TMDb fetching/filtering
- Film Serileri / Sinematik Evrenler
