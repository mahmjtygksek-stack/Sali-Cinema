# Cihazımdaki Filmler

Desktop 1.0.88 and Android 0.23.0 (50) add personal files alongside the existing streaming catalog.

## Desktop

Open **Cihazımdaki Filmler** from the sidebar. **Dosya aç** registers and opens a single video; multi-selection, drag/drop and **Klasör ekle** add videos to the library. **Yenile** scans previously selected folders again. Movies are read from their original location, not copied. Missing or moved files produce an actionable error.

Supported file filters: MKV, MP4, M4V, MOV, AVI, WebM, TS and M2TS. Container recognition does not guarantee every codec or damaged file can be played. Blu-ray STREAM files can be indexed; this does not implement disc menus or seamless multi-clip playlist playback.

Desktop playback uses the existing embedded MPV player, audio/subtitle menus and external subtitle picker. Resume positions are stored separately from catalog progress in `data/personal-media.json` under the desktop user-data directory.

## Android

Open **Listem → Cihazımdaki Filmler · Dosya aç**. Pick a file or folder with Android's document picker. The app retains only the granted read access. **Eklenen klasörleri yenile** scans selected folders again. Local video data is opened through Media3's `DefaultDataSource`, including `content://` providers; it is not uploaded to the PC. Cloud document providers may still require a connection.

Local resume positions and imported external subtitles remain on the phone. The existing SRT/VTT/ASS importer is used, with text subtitles normalized to VTT. Android codec support depends on the device. PC playback may convert incompatible audio through the existing backend; direct phone files require device-supported codecs.

**Bilgisayarımdaki filmleri getir** lists the desktop library through the paired connection. The PC must be on and reachable over the local network. Its existing media endpoints, byte-range streaming and segmented playback remain protected by device authentication. PC-file progress is saved in the desktop registry, allowing continuation on either device. An arbitrary HTTP request cannot register or resolve a filesystem path.

## Verification

- `node scripts/test-personal-media.mjs`: import/deduplication, restart/reindex resume preservation, unavailable-file handling, opaque IDs, actual HTTP byte ranges, invalid ranges, native source resolution, and no HTTP path registration.
- `scripts/test-personal-media-desktop.cjs` (Electron): real sidebar navigation and file-picker IPC import, native playback of the user's Cars M2TS, seeking to 600 seconds, audio/subtitle track discovery and resume persistence, isolated test profile.
- Android `PlayerDeviceQualityTest.localContentUriPlaysSeeksAndLoadsSubtitlesWithoutNetwork`: content URI playback, resume, seek and file subtitle selection, with zero HTTP requests.

The user's supplied Cars folder was registered in the installed desktop library. The deployed Android APK uses the production certificate already migrated onto the user's A55; no further signing migration is needed.
