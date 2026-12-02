# Kodi/Fuse-style hero info layout patch

This patch only updates `src/components/CinemaHero.tsx`.

Changed:
- Hero top info was reorganized closer to the Kodi/Fuse reference.
- Title/clearlogo fallback slot added using the current text title.
- Metadata line simplified into one Kodi-style row: WEB · year · certification · runtime.
- Rating row separated visually: local rating, TMDb-style rating, critic-style rating, star.
- Row context title added inside hero: Güncel Popüler Film / Güncel Popüler Dizi.
- Studio logo/furniture added near the bottom using existing `StudioLogo` component.
- Hero action buttons are kept available but visually lower priority.

Not changed:
- Home row order
- Sinematik Evrenler / BrandHubs visual design
- Film Serileri positioning logic
- Keyboard navigation logic
- Command strip/sidebar
- MediaCard focus/overlap system
- Card sizes

Validation:
- `npm run lint` passed.
- `npm run build` passed.
