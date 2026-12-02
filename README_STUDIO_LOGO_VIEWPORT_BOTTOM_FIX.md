# Studio logo viewport bottom-right fix

Only `src/components/CinemaHero.tsx` was changed.

The studio logo was positioned as `absolute` inside the hero section, so it appeared around the lower-right area of the hero instead of the lower-right of the full screen.

It is now positioned with `fixed bottom-[3.8vh] right-[4.8vw] z-[45]`, so it behaves like Kodi/Fuse screen furniture at the real viewport bottom-right.

No changes were made to:
- hero text layout
- rows
- cards
- BrandHubs / Sinematik Evrenler
- Film Serileri alignment
- command strip
- keyboard navigation
