# Studio Logo Resolver Fix

This patch replaces one-off studio logo fixes with a stronger Kodi-style resolver.

## Resolution order

1. Exact Kodi local logo candidates from `public/studios/kodi/`.
2. Alias candidates for common studio name differences.
3. Fuzzy lookup using `public/studios/kodi/manifest.json`.
4. TMDb `production_companies.logo_path` fallback.
5. Text fallback only if no local/TMDb image exists.

## Dark logo handling

Original logos are not redrawn or replaced with fake logos. If an image logo is detected as dark/black on a dark background, the original image is rendered with a white/silver visibility filter. Already readable colored logos keep their colors.

Changed files:

- `src/components/StudioLogo.tsx`
- `src/components/DetailView.tsx`
- `public/studios/kodi/manifest.json`
