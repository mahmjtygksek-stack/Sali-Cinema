# Sali Cinema — Large Cinematic Layout Correction

This patch only adjusts the home layout scale.

Changed:
- Hero is enlarged again to feel cinematic.
- Full Güncel Filmler row should remain visible on the first screen.
- Güncel Diziler should only be partially visible on the first screen.
- Film Serileri should start below the first viewport.
- Landscape/poster card sizes are slightly increased.
- Row vertical spacing is increased from the over-compact version.

Not changed:
- Detached command strip design
- Keyboard navigation logic
- Browser scroll prevention
- Row order
- Card overlap safety
- Film Serileri poster-style structure

Run:
```bash
npm install --no-audit --no-fund
npm run dev
```
