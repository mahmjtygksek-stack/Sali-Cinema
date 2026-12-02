# Sali AI Subtitle Library

This library is a clean export area for finished AI subtitles. It stays inside the local subtitle lab and does not touch the main React/Vite app, `server.mjs`, `DetailView`, or the player.

## Folder Shape

```text
library/subtitles/
  index.json
  the_wire/
    season_05/
      episode_01/
        tr.ai.srt
        metadata.json
        quality.json
```

The exported SRT is ready for a future app/player integration, but no integration is done here.

## Export Clean Final

```powershell
cd C:\Users\PC\Desktop\sali_cinema_keyboard_fixed_clean\services\ai-subtitle-local

.\.venv\Scripts\python.exe subtitle_library.py export `
  --input output/the_wire_s05e01.full.v2.clean3.ai-tr.srt `
  --title the_wire `
  --season 5 `
  --episode 1 `
  --language tr `
  --source ai-local `
  --profile crime_slang `
  --cache-key a3912b68e900d404378e67f77c42f743 `
  --benchmark output/the_wire_s05e01.full.cache-test.benchmark.json
```

Export checks before copying:

- input SRT exists
- cue count is readable
- structure is sane
- mojibake scan is clean
- reasoning/thinking leak scan is clean

If a blocking issue is found, export is stopped.

## List

```powershell
.\.venv\Scripts\python.exe subtitle_library.py list
```

## Info

```powershell
.\.venv\Scripts\python.exe subtitle_library.py info `
  --title the_wire `
  --season 5 `
  --episode 1 `
  --language tr
```

## Validate

```powershell
.\.venv\Scripts\python.exe subtitle_library.py validate `
  --title the_wire `
  --season 5 `
  --episode 1 `
  --language tr
```

Validation refreshes `quality.json` and reports:

- cue count
- structure errors
- mojibake warnings
- reasoning leaks

## Metadata

`metadata.json` stores:

- title
- season
- episode
- language
- source
- profile
- cache key
- input file
- exported file
- created at
- cue count
- subtitle type
- status

## Quality

`quality.json` stores:

- structure errors
- mojibake warnings
- reasoning leaks
- cue count
- benchmark summary if provided

## Index

`library/subtitles/index.json` is updated after every export and lists all exported subtitles.
