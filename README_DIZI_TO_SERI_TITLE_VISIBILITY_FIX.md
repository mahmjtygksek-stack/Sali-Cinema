# Güncel Diziler -> Film Serileri title visibility fix

Only src/App.tsx changed.

Change:
- Home deck translateY for focusedRowIndex === 1 changed from -26vh to -34vh.

Purpose:
- When Güncel Popüler Dizi row is active, the Film Serileri heading should be readable at the bottom of the first viewport.

Not touched:
- Sinematik Evrenler visual design
- BrandHubs
- CinemaHero
- MediaCard
- Command strip
- Keyboard navigation logic
- Row order
- Card sizes
