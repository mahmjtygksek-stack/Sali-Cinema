# Kodi backdrop safe fit fix

Only `src/components/CinemaHero.tsx` was changed.

Changes:
- Removed the experimental `w-[116vw]` backdrop enlargement.
- Restored normal fullscreen viewport image sizing: `h-screen w-screen object-cover`.
- Set stable Kodi-like object position: `object-[60%_center]`.
- Softened left/top/right scrims so the fanart does not look like a zoomed black block.
- Kept a strong but smoother bottom fade for row readability.

Not touched:
- rows
- cards
- keyboard navigation
- command strip
- StudioLogo
- TMDb services
- Film Serileri
- Sinematik Evrenler
