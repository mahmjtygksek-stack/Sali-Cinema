const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

const importOld = 'import { DC_CHRONOLOGY_PRELOADED } from "./dcChronologyPreloaded";';
const importNew = 'import { DC_CHRONOLOGY_PRELOADED, DC_MOVIES_PRELOADED, DC_SERIES_PRELOADED } from "./dcChronologyPreloaded";';

if (text.includes(importOld) && !text.includes("DC_MOVIES_PRELOADED")) {
  text = text.replace(importOld, importNew);
}

const collectionBlock = `const DC_COLLECTION_CONFIGS = [
  {
    id: "dc-superman",
    title: "Superman Collection",
    searchTerms: ["Superman Collection", "Man of Steel"],
    movieTitles: ["Superman", "Superman II", "Superman III", "Superman IV: The Quest for Peace", "Superman Returns", "Man of Steel", "Batman v Superman: Dawn of Justice", "Superman"]
  },
  {
    id: "dc-batman",
    title: "Batman Collection",
    searchTerms: ["Batman Collection", "The Batman"],
    movieTitles: ["Batman", "Batman Returns", "Batman Forever", "Batman & Robin", "The Batman"]
  },
  {
    id: "dc-dark-knight",
    title: "The Dark Knight Collection",
    searchTerms: ["The Dark Knight Collection", "Dark Knight Collection"],
    movieTitles: ["Batman Begins", "The Dark Knight", "The Dark Knight Rises"]
  },
  {
    id: "dc-wonder-woman",
    title: "Wonder Woman Collection",
    searchTerms: ["Wonder Woman Collection"],
    movieTitles: ["Wonder Woman", "Wonder Woman 1984"]
  },
  {
    id: "dc-aquaman",
    title: "Aquaman Collection",
    searchTerms: ["Aquaman Collection"],
    movieTitles: ["Aquaman", "Aquaman and the Lost Kingdom"]
  },
  {
    id: "dc-shazam",
    title: "Shazam! Collection",
    searchTerms: ["Shazam! Collection", "Shazam Collection"],
    movieTitles: ["Shazam!", "Shazam! Fury of the Gods"]
  },
  {
    id: "dc-suicide-squad",
    title: "Suicide Squad Collection",
    searchTerms: ["Suicide Squad Collection"],
    movieTitles: ["Suicide Squad", "The Suicide Squad"]
  },
  {
    id: "dc-joker",
    title: "Joker Collection",
    searchTerms: ["Joker Collection"],
    movieTitles: ["Joker", "Joker: Folie a Deux"]
  },
  {
    id: "dc-justice-league",
    title: "Justice League Collection",
    searchTerms: ["Justice League Collection", "Zack Snyder's Justice League"],
    movieTitles: ["Justice League", "Zack Snyder's Justice League"]
  },
  {
    id: "dc-green-lantern",
    title: "Green Lantern Collection",
    searchTerms: ["Green Lantern Collection"],
    movieTitles: ["Green Lantern", "Green Lantern: First Flight", "Green Lantern: Emerald Knights", "Green Lantern: Beware My Power"]
  },
  {
    id: "dc-teen-titans",
    title: "Teen Titans Collection",
    searchTerms: ["Teen Titans Collection", "Teen Titans Go! Collection"],
    movieTitles: ["Teen Titans: Trouble in Tokyo", "Teen Titans Go! To the Movies", "Teen Titans Go! See Space Jam"]
  },
  {
    id: "dc-constantine",
    title: "Constantine Collection",
    searchTerms: ["Constantine Collection"],
    movieTitles: ["Constantine", "Constantine: City of Demons - The Movie", "Constantine: The House of Mystery"]
  },
  {
    id: "dc-watchmen",
    title: "Watchmen Collection",
    searchTerms: ["Watchmen Collection"],
    movieTitles: ["Watchmen", "Watchmen: Chapter I", "Watchmen: Chapter II"]
  },
  {
    id: "dc-long-halloween",
    title: "Batman: The Long Halloween Collection",
    searchTerms: ["Batman: The Long Halloween Collection"],
    movieTitles: ["Batman: The Long Halloween, Part One", "Batman: The Long Halloween, Part Two"]
  },
  {
    id: "dc-crisis-infinite-earths",
    title: "Justice League: Crisis on Infinite Earths Collection",
    searchTerms: ["Justice League: Crisis on Infinite Earths Collection"],
    movieTitles: ["Justice League: Crisis on Infinite Earths Part One", "Justice League: Crisis on Infinite Earths Part Two", "Justice League: Crisis on Infinite Earths Part Three"]
  },
  {
    id: "dc-batman-unlimited",
    title: "Batman Unlimited Collection",
    searchTerms: ["Batman Unlimited Collection"],
    movieTitles: ["Batman Unlimited: Animal Instincts", "Batman Unlimited: Monster Mayhem", "Batman Unlimited: Mechs vs. Mutants"]
  },
  {
    id: "dc-lego",
    title: "LEGO DC Collection",
    searchTerms: ["LEGO DC Comics Super Heroes", "The Lego Batman Movie"],
    movieTitles: ["The Lego Batman Movie", "LEGO Batman: The Movie - DC Super Heroes Unite", "LEGO DC Comics Super Heroes: Justice League vs. Bizarro League", "LEGO DC Comics Super Heroes: Justice League: Gotham City Breakout"]
  },
  {
    id: "dc-superman-batman",
    title: "Superman / Batman Collection",
    searchTerms: ["Superman/Batman Collection"],
    movieTitles: ["Superman/Batman: Public Enemies", "Superman/Batman: Apocalypse"]
  },
  {
    id: "dc-justice-league-dark",
    title: "Justice League Dark Collection",
    searchTerms: ["Justice League Dark Collection"],
    movieTitles: ["Justice League Dark", "Justice League Dark: Apokolips War"]
  }
]`;

const start = text.indexOf("const DC_COLLECTION_CONFIGS = [");
const marker = "\n\ninterface DCChronologyEntry";
const end = start >= 0 ? text.indexOf(marker, start) : -1;

if (start >= 0 && end > start) {
  text = text.slice(0, start) + collectionBlock + text.slice(end);
}

const anchor = "  const dcCollectionCards = useMemo<Collection[]>(() => {";

if (!text.includes("const dcCatalogMovies = useMemo<Media[]>")) {
  const catalogBlock = [
    "  const dcCatalogMovies = useMemo<Media[]>(() => {",
    "    const seen = new Set<string>();",
    "",
    "    return [...DC_MOVIES_PRELOADED, ...dcChronologyMovies.filter((media) => media.type === \"movie\")]",
    "      .filter((media) => {",
    "        const uniqueKey = media.tmdbId",
    "          ? \"tmdb-\" + media.tmdbId",
    "          : normalizeDCLookup(media.originalTitle || media.title || media.id);",
    "",
    "        if (seen.has(uniqueKey)) return false;",
    "        seen.add(uniqueKey);",
    "",
    "        return Boolean(media.posterUrl || media.backdropUrl);",
    "      });",
    "  }, [dcChronologyMovies]);",
    "",
    "  const dcCatalogShows = useMemo<Media[]>(() => {",
    "    const seen = new Set<string>();",
    "",
    "    return [...DC_SERIES_PRELOADED, ...dcChronologyMovies.filter((media) => media.type === \"show\")]",
    "      .filter((media) => {",
    "        const uniqueKey = media.tmdbId",
    "          ? \"tmdb-\" + media.tmdbId",
    "          : normalizeDCLookup(media.originalTitle || media.title || media.id);",
    "",
    "        if (seen.has(uniqueKey)) return false;",
    "        seen.add(uniqueKey);",
    "",
    "        return Boolean(media.posterUrl || media.backdropUrl);",
    "      });",
    "  }, [dcChronologyMovies]);",
    "",
    ""
  ].join("\n");

  text = text.replace(anchor, catalogBlock + anchor);
}

text = text.replace(/return dcChronologyMovies\.find\(\(movie\) =>/g, "return dcCatalogMovies.find((movie) =>");
text = text.replace(/return dcChronologyMovies\.find\(\(media\) =>/g, "return dcCatalogMovies.find((media) =>");

text = text.replace(
  /return dcChronologyMovies\.filter\(\(media\) => \{\r?\n      if \(media\.type !== "movie"\) return false;/,
  "return dcCatalogMovies.filter((media) => {\n      if (media.type !== \"movie\") return false;"
);

text = text.replace(
  /return dcChronologyMovies\.filter\(\(media\) => \{\r?\n      if \(media\.type !== "show"\) return false;/,
  "return dcCatalogShows.filter((media) => {\n      if (media.type !== \"show\") return false;"
);

text = text.replace(
  /  \}, \[dcChronologyMovies\]\);\r?\n  const dcShows = useMemo<Media\[\]>\(\(\) => \{/,
  "  }, [dcCatalogMovies]);\n  const dcShows = useMemo<Media[]>(() => {"
);

text = text.replace(
  /  \}, \[dcChronologyMovies\]\);\r?\n  const dcFilmShelfItems/,
  "  }, [dcCatalogShows]);\n  const dcFilmShelfItems"
);

text = text.replace(
  /  \}, \[rowCollections, dcChronologyMovies\]\);/,
  "  }, [rowCollections, dcCatalogMovies]);"
);

text = text.replace(
  /  \}, \[selectedDCCollectionId, dcCollectionMovieCache, dcChronologyMovies\]\);/,
  "  }, [selectedDCCollectionId, dcCollectionMovieCache, dcCatalogMovies]);"
);

text = text.replace(
  'const chronologyPool = dcChronologyMovies.length > 0 ? dcChronologyMovies : rowMovies.filter((media) => media.studio === "dc_studios");',
  'const chronologyPool = dcCatalogMovies.length > 0 ? dcCatalogMovies : (dcChronologyMovies.length > 0 ? dcChronologyMovies : rowMovies.filter((media) => media.studio === "dc_studios"));'
);

text = text.replace(
  /  \}, \[selectedDCCollectionId, selectedDCCollectionMovies, dcChronologyMovies, rowMovies\]\);/,
  "  }, [selectedDCCollectionId, selectedDCCollectionMovies, dcCatalogMovies, dcChronologyMovies, rowMovies]);"
);

text = text.replace(
  '{ id: "dc-series-row", title: "DC Film Serileri", type: "brand_row" as const, layout: "mixed" as const, items: dcFilmShelfItems }',
  '{ id: "dc-series-row", title: "DC Filmleri", type: "brand_row" as const, layout: "mixed" as const, items: dcFilmShelfItems }'
);

fs.writeFileSync(path, text, "utf8");
console.log("DC catalog App.tsx link restored safely.");
