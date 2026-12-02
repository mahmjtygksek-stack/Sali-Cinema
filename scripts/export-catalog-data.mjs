import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.join(root, "public", "catalogs");

const catalogDefinitions = [
  {
    output: "film-series.json",
    source: "../src/filmSeriesPreloaded.ts",
    select: (module) => ({ version: 1, collections: module.FILM_SERIES_PRELOADED })
  },
  {
    output: "hbo.json",
    source: "../src/hboPreloaded.ts",
    select: (module) => ({
      version: 1,
      series: module.HBO_SERIES_PRELOADED,
      filmsAndDocs: module.HBO_FILMS_DOCS_PRELOADED
    })
  },
  {
    output: "a24.json",
    source: "../src/a24Preloaded.ts",
    select: (module) => ({
      version: 1,
      films: module.A24_FILMS_PRELOADED,
      series: module.A24_SERIES_PRELOADED
    })
  },
  {
    output: "disney.json",
    source: "../src/disneyPreloaded.ts",
    select: (module) => ({
      version: 1,
      films: module.DISNEY_FILMS_PRELOADED,
      series: module.DISNEY_SERIES_PRELOADED
    })
  },
  {
    output: "netflix.json",
    source: "../src/netflixPreloaded.ts",
    select: (module) => ({
      version: 1,
      films: module.NETFLIX_MOVIES_PRELOADED,
      series: module.NETFLIX_SERIES_PRELOADED
    })
  },
  {
    output: "director-filmographies.json",
    source: "../src/directorFilmographies.preloaded.ts",
    select: (module) => ({ version: 1, filmographies: module.DIRECTOR_FILMOGRAPHIES_PRELOADED })
  }
];

fs.mkdirSync(outputRoot, { recursive: true });

for (const definition of catalogDefinitions) {
  const module = await import(`${definition.source}?catalog-export=${Date.now()}`);
  const payload = definition.select(module);
  const destination = path.join(outputRoot, definition.output);
  fs.writeFileSync(destination, `${JSON.stringify(payload)}\n`, "utf8");
  console.log(`${definition.output}: ${Math.round(fs.statSync(destination).size / 1024)} KB`);
}
