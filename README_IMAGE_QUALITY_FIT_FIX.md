# Image quality / fit fix

This patch improves real TMDb image rendering without touching navigation, rows, Sinematik Evrenler, Film Serileri logic, command strip, or studio-logo logic.

## Changes

- Hero uses `heroBackdropUrl` with TMDb `original` size.
- Cards keep stable `w1280` landscape images, with `srcSet` so the browser can pick better TMDb sizes on high DPI displays.
- Posters now use `w780` instead of lower quality `w500`.
- Collection backdrop images use `w1280`.
- Removed the tiny hero zoom crop so the backdrop sits cleaner and sharper.
- Added `decoding=async`, `fetchPriority` for focused images, and TMDb preconnect.
- Images remain `object-cover object-center` so cards fill cleanly without stretching or black bars.

## Not changed

- Row order
- Keyboard navigation
- Command strip
- Sinematik Evrenler design
- Film Serileri behavior
- Studio logo system
