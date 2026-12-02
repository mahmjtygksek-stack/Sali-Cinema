# Mobile design concepts

Two interactive design-only concepts for Sali Cinema Android:

- Nocturne: deep navy, ice-blue accent, cinematic artwork, soft corners.
- Frame: warm ivory browsing, purple accent, editorial headlines, sharper artwork framing; dark playback surface.

Both demonstrate home, detail, saved content, search, profile preferences, playback controls and audio/subtitle selection. These are presentation prototypes, not video players or Android changes. Their artwork is embedded from existing local project assets. Imagegen was attempted but unavailable due to quota; no generated imagery or alternate image API was used.

Performance-oriented direction: opaque surfaces, no live blur, no continuous animations or autoplaying artwork. Real Android responsiveness, memory usage, decoded frames and network buffering remain to be measured during implementation; mockups do not establish zero freezing.

Source: concept-template.html. Build: node design-mockups/mobile-20260924/build.mjs. Output: thread-owned visualization directory, mobile-nocturne.html and mobile-frame.html. Both stay below 1 MiB and require no network calls.

Checks: real Electron rendering at 736, 390 and 320 CSS pixels; artwork loading, no horizontal overflow, detail navigation, bookmark, audio/subtitle selection, speed selection, play/pause state and seek. checks.json contains results. Screenshots accompany this source for review.
