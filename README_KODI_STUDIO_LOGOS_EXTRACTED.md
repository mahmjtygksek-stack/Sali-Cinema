# Kodi Studio Logo System

This build includes extracted studio logos from Kodi's `resource.images.studios.coloured/resources/Textures.xbt`.

The app now uses Kodi-style local coloured studio logos first:

1. `public/studios/kodi/<studio name>.png`
2. TMDb `production_companies.logo_path` fallback
3. Text fallback

This avoids dark TMDb logos disappearing on black backgrounds while keeping the correct coloured/studio identity, instead of forcing every logo to white.
