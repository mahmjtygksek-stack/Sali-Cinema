const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

fs.copyFileSync(path, path + ".before-marvel-catalog-link.bak");

// 1) Import genişlet
text = text.replace(
  /import\s+\{[^}]*MARVEL_CHRONOLOGY_PRELOADED[^}]*\}\s+from\s+["']\.\/marvelChronologyPreloaded["'];/,
  'import { MARVEL_CHRONOLOGY_PRELOADED, MARVEL_MOVIES_PRELOADED, MARVEL_SERIES_PRELOADED } from "./marvelChronologyPreloaded";'
);

// 2) Marvel koleksiyonlarını genişlet
const collectionBlock = `const MARVEL_COLLECTION_CONFIGS = [
  {
    id: "marvel-avengers",
    title: "The Avengers Collection",
    searchTerms: ["The Avengers Collection", "Avengers Collection"],
    movieTitles: ["The Avengers", "Avengers: Age of Ultron", "Avengers: Infinity War", "Avengers: Endgame"]
  },
  {
    id: "marvel-iron-man",
    title: "Iron Man Collection",
    searchTerms: ["Iron Man Collection"],
    movieTitles: ["Iron Man", "Iron Man 2", "Iron Man 3"]
  },
  {
    id: "marvel-captain-america",
    title: "Captain America Collection",
    searchTerms: ["Captain America Collection"],
    movieTitles: ["Captain America: The First Avenger", "Captain America: The Winter Soldier", "Captain America: Civil War", "Captain America: Brave New World"]
  },
  {
    id: "marvel-thor",
    title: "Thor Collection",
    searchTerms: ["Thor Collection"],
    movieTitles: ["Thor", "Thor: The Dark World", "Thor: Ragnarok", "Thor: Love and Thunder"]
  },
  {
    id: "marvel-guardians",
    title: "Guardians of the Galaxy Collection",
    searchTerms: ["Guardians of the Galaxy Collection"],
    movieTitles: ["Guardians of the Galaxy", "Guardians of the Galaxy Vol. 2", "Guardians of the Galaxy Vol. 3", "The Guardians of the Galaxy Holiday Special"]
  },
  {
    id: "marvel-doctor-strange",
    title: "Doctor Strange Collection",
    searchTerms: ["Doctor Strange Collection"],
    movieTitles: ["Doctor Strange", "Doctor Strange in the Multiverse of Madness", "Dr. Strange (1978)"]
  },
  {
    id: "marvel-black-panther",
    title: "Black Panther Collection",
    searchTerms: ["Black Panther Collection"],
    movieTitles: ["Black Panther", "Black Panther: Wakanda Forever"]
  },
  {
    id: "marvel-ant-man",
    title: "Ant-Man Collection",
    searchTerms: ["Ant-Man Collection"],
    movieTitles: ["Ant-Man", "Ant-Man and the Wasp", "Ant-Man and the Wasp: Quantumania"]
  },
  {
    id: "marvel-captain-marvel",
    title: "Captain Marvel Collection",
    searchTerms: ["Captain Marvel Collection"],
    movieTitles: ["Captain Marvel", "The Marvels"]
  },
  {
    id: "marvel-spider-man-mcu",
    title: "Spider-Man MCU Collection",
    searchTerms: ["Spider-Man Homecoming", "Spider-Man Collection"],
    movieTitles: ["Spider-Man: Homecoming", "Spider-Man: Far From Home", "Spider-Man: No Way Home"]
  },
  {
    id: "marvel-x-men",
    title: "X-Men Collection",
    searchTerms: ["X-Men Collection"],
    movieTitles: ["X-Men", "X2", "X-Men: The Last Stand", "X-Men: First Class", "X-Men: Days of Future Past", "X-Men: Apocalypse", "Dark Phoenix", "The New Mutants"]
  },
  {
    id: "marvel-wolverine",
    title: "Wolverine Collection",
    searchTerms: ["Wolverine Collection"],
    movieTitles: ["X-Men Origins: Wolverine", "The Wolverine", "Logan", "Deadpool & Wolverine"]
  },
  {
    id: "marvel-deadpool",
    title: "Deadpool Collection",
    searchTerms: ["Deadpool Collection"],
    movieTitles: ["Deadpool", "Deadpool 2", "Deadpool & Wolverine"]
  },
  {
    id: "marvel-raimi-spider-man",
    title: "Raimi Spider-Man Collection",
    searchTerms: ["Spider-Man Collection", "Raimi Spider-Man"],
    movieTitles: ["Spider-Man", "Spider-Man 2", "Spider-Man 3"]
  },
  {
    id: "marvel-amazing-spider-man",
    title: "The Amazing Spider-Man Collection",
    searchTerms: ["The Amazing Spider-Man Collection"],
    movieTitles: ["The Amazing Spider-Man", "The Amazing Spider-Man 2"]
  },
  {
    id: "marvel-spider-verse",
    title: "Spider-Verse Collection",
    searchTerms: ["Spider-Verse Collection"],
    movieTitles: ["Spider-Man: Into the Spider-Verse", "Spider-Man: Across the Spider-Verse"]
  },
  {
    id: "marvel-venom",
    title: "Venom Collection",
    searchTerms: ["Venom Collection"],
    movieTitles: ["Venom", "Venom: Let There Be Carnage", "Venom: The Last Dance"]
  },
  {
    id: "marvel-fantastic-four",
    title: "Fantastic Four Collection",
    searchTerms: ["Fantastic Four Collection"],
    movieTitles: ["Fantastic Four", "Fantastic Four: Rise of the Silver Surfer", "Fantastic Four (2015)", "The Fantastic Four: First Steps"]
  },
  {
    id: "marvel-blade",
    title: "Blade Collection",
    searchTerms: ["Blade Collection"],
    movieTitles: ["Blade", "Blade II", "Blade: Trinity"]
  },
  {
    id: "marvel-punisher",
    title: "Punisher Collection",
    searchTerms: ["Punisher Collection"],
    movieTitles: ["The Punisher", "The Punisher (1989)", "Punisher: War Zone"]
  },
  {
    id: "marvel-ghost-rider",
    title: "Ghost Rider Collection",
    searchTerms: ["Ghost Rider Collection"],
    movieTitles: ["Ghost Rider", "Ghost Rider: Spirit of Vengeance"]
  },
  {
    id: "marvel-hulk",
    title: "Hulk Collection",
    searchTerms: ["Hulk Collection"],
    movieTitles: ["Hulk", "The Incredible Hulk", "The Trial of the Incredible Hulk", "The Return of the Incredible Hulk", "The Death of the Incredible Hulk", "Planet Hulk", "Hulk Vs."]
  },
  {
    id: "marvel-daredevil-elektra",
    title: "Daredevil / Elektra Collection",
    searchTerms: ["Daredevil Collection", "Elektra Collection"],
    movieTitles: ["Daredevil", "Elektra"]
  },
  {
    id: "marvel-animated",
    title: "Marvel Animated Features",
    searchTerms: ["Marvel Animated Collection"],
    movieTitles: ["Ultimate Avengers: The Movie", "Ultimate Avengers 2", "The Invincible Iron Man", "Doctor Strange: The Sorcerer Supreme", "Next Avengers: Heroes of Tomorrow", "Thor: Tales of Asgard", "Iron Man: Rise of Technovore", "Avengers Confidential: Black Widow & Punisher", "Hulk Vs.", "Planet Hulk"]
  }
]`;

text = text.replace(
  /const MARVEL_COLLECTION_CONFIGS = \[[\s\S]*?\r?\n\];\r?\n\r?\ninterface MarvelChronologyEntry/,
  collectionBlock + "\n\ninterface MarvelChronologyEntry"
);

// 3) Kronoloji direkt preloaded 56’dan gelsin
text = text.replace(
  /const createMarvelChronologyPreloadedList = \(\) =>[\s\S]*?\r?\n\s*\);\r?\n\r?\nconst readMarvelChronologyCache/,
  'const createMarvelChronologyPreloadedList = () =>\n  MARVEL_CHRONOLOGY_PRELOADED.filter((media) => Boolean(media.posterUrl || media.backdropUrl));\n\nconst readMarvelChronologyCache'
);

text = text.replace(
  /const readMarvelChronologyCache = \(\): Media\[\] \| null => \{[\s\S]*?\r?\n\};\r?\n\r?\nconst writeMarvelChronologyCache/,
  'const readMarvelChronologyCache = (): Media[] | null => {\n  const preloaded = createMarvelChronologyPreloadedList();\n  return preloaded.length > 0 ? preloaded : null;\n};\n\nconst writeMarvelChronologyCache'
);

text = text.replace(
  /async function resolveMarvelChronologyEntries\(entries: MarvelChronologyEntry\[\]\): Promise<Media\[\]> \{[\s\S]*?\r?\n\}\r?\n\r?\nasync function resolveMarvelMovieTitles/,
  'async function resolveMarvelChronologyEntries(entries: MarvelChronologyEntry[]): Promise<Media[]> {\n  const preloaded = createMarvelChronologyPreloadedList();\n  if (preloaded.length > 0) return preloaded;\n  return entries.map((entry, index) => createMarvelChronologyFallbackMedia(entry, index));\n}\n\nasync function resolveMarvelMovieTitles'
);

// 4) Marvel geniş katalog havuzlarını component içine ekle
const anchor = "  const marvelCollectionCards = useMemo<Collection[]>(() => {";

if (!text.includes("const marvelCatalogMovies = useMemo<Media[]>")) {
  const catalogBlock = [
    "  const marvelCatalogMovies = useMemo<Media[]>(() => {",
    "    const seen = new Set<string>();",
    "",
    "    return [...MARVEL_MOVIES_PRELOADED, ...mcuChronologyMovies.filter((media) => media.type === \"movie\")]",
    "      .filter((media) => {",
    "        const uniqueKey = media.tmdbId",
    "          ? \"tmdb-\" + media.tmdbId",
    "          : normalizeMarvelLookup(media.originalTitle || media.title || media.id);",
    "",
    "        if (seen.has(uniqueKey)) return false;",
    "        seen.add(uniqueKey);",
    "",
    "        return Boolean(media.posterUrl || media.backdropUrl);",
    "      });",
    "  }, [mcuChronologyMovies]);",
    "",
    "  const marvelCatalogShows = useMemo<Media[]>(() => {",
    "    const seen = new Set<string>();",
    "",
    "    return [...MARVEL_SERIES_PRELOADED, ...mcuChronologyMovies.filter((media) => media.type === \"show\")]",
    "      .filter((media) => {",
    "        const uniqueKey = media.tmdbId",
    "          ? \"tmdb-\" + media.tmdbId",
    "          : normalizeMarvelLookup(media.originalTitle || media.title || media.id);",
    "",
    "        if (seen.has(uniqueKey)) return false;",
    "        seen.add(uniqueKey);",
    "",
    "        return Boolean(media.posterUrl || media.backdropUrl);",
    "      });",
    "  }, [mcuChronologyMovies]);",
    "",
    ""
  ].join("\n");

  text = text.replace(anchor, catalogBlock + anchor);
}

// 5) Eski mcuChronologyMovies kaynaklarını geniş katalogla değiştir
text = text.replace(
  "return mcuChronologyMovies.find((movie) =>",
  "return marvelCatalogMovies.find((movie) =>"
);

text = text.replace(
  "  }, [rowCollections, mcuChronologyMovies]);",
  "  }, [rowCollections, marvelCatalogMovies]);"
);

text = text.replace(
  /return mcuChronologyMovies\.filter\(\(media\) => \{\r?\n      if \(media\.type !== "movie"\) return false;/,
  'return marvelCatalogMovies.filter((media) => {\n      if (media.type !== "movie") return false;'
);

text = text.replace(
  /return mcuChronologyMovies\.filter\(\(media\) => \{\r?\n      if \(media\.type !== "show"\) return false;/,
  'return marvelCatalogShows.filter((media) => {\n      if (media.type !== "show") return false;'
);

text = text.replace(
  /  \}, \[mcuChronologyMovies\]\);\r?\n  const marvelShows/,
  "  }, [marvelCatalogMovies]);\n  const marvelShows"
);

text = text.replace(
  /  \}, \[mcuChronologyMovies\]\);\r?\n  const marvelFilmShelfItems/,
  "  }, [marvelCatalogShows]);\n  const marvelFilmShelfItems"
);

text = text.replace(
  'const chronologyPool = mcuChronologyMovies.length > 0 ? mcuChronologyMovies : rowMovies.filter((media) => media.studio === "marvel_studios");',
  'const chronologyPool = marvelCatalogMovies.length > 0 ? marvelCatalogMovies : (mcuChronologyMovies.length > 0 ? mcuChronologyMovies : rowMovies.filter((media) => media.studio === "marvel_studios"));'
);

text = text.replace(
  /  \}, \[selectedMarvelCollectionId, selectedMarvelCollectionMovies, mcuChronologyMovies, rowMovies\]\);/,
  "  }, [selectedMarvelCollectionId, selectedMarvelCollectionMovies, marvelCatalogMovies, mcuChronologyMovies, rowMovies]);"
);

// 6) MCU sıra sayısı eski sabit liste değil, gerçek preloaded/state sayısı görünsün
text = text.replace(
  "{MCU_CHRONOLOGICAL_ENTRIES.length} İçerik",
  "{mcuChronologyMovies.length} İçerik"
);

fs.writeFileSync(path, text, "utf8");

console.log("Marvel App bağlantısı tamamlandı.");
console.log("Kontrol için: MARVEL_MOVIES_PRELOADED / MARVEL_SERIES_PRELOADED / marvelCatalogMovies App.tsx içine bağlandı.");
