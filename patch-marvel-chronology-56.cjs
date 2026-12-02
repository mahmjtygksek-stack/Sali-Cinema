const fs = require("fs");

const path = "scripts/build-marvel-preload.mjs";
let text = fs.readFileSync(path, "utf8");

// Thunderbolts* TMDb ID sabitle
text = text.replace(
  '{ title: "Thunderbolts*", mediaType: "movie" }',
  '{ title: "Thunderbolts*", mediaType: "movie", tmdbId: 986056 }'
);

// Loki 2. Sezon ayrı kronoloji kartı olarak eklensin
if (!text.includes('displayTitle: "Loki 2. Sezon"')) {
  text = text.replace(
    '{ title: "Loki", mediaType: "show", runtime: "Disney+" },',
    '{ title: "Loki", mediaType: "show", runtime: "Disney+" },\n  { title: "Loki", mediaType: "show", displayTitle: "Loki 2. Sezon", runtime: "Disney+" },'
  );
}

// Your Friendly Neighborhood Spider-Man kronolojiye eklensin
if (!text.includes('title: "Your Friendly Neighborhood Spider-Man"')) {
  text = text.replace(
    '{ title: "The Fantastic Four: First Steps", mediaType: "movie" }',
    '{ title: "Your Friendly Neighborhood Spider-Man", query: ["Spider-Man Freshman Year", "Your Friendly Neighborhood Spider-Man"], mediaType: "show", runtime: "Disney+" },\n  { title: "The Fantastic Four: First Steps", mediaType: "movie" }'
  );
}

// Marvel Zombies kronolojiye eklensin
if (!text.includes('title: "Marvel Zombies"')) {
  text = text.replace(
    '{ title: "Your Friendly Neighborhood Spider-Man", query: ["Spider-Man Freshman Year", "Your Friendly Neighborhood Spider-Man"], mediaType: "show", runtime: "Disney+" },',
    '{ title: "Your Friendly Neighborhood Spider-Man", query: ["Spider-Man Freshman Year", "Your Friendly Neighborhood Spider-Man"], mediaType: "show", runtime: "Disney+" },\n  { title: "Marvel Zombies", mediaType: "show", runtime: "Disney+" },'
  );
}

// Kronolojide aynı TMDb ID ama farklı displayTitle varsa duplicate sayılmasın.
// Bu Loki 1 / Loki 2. Sezon için gerekli.
text = text.replace(
  'const key = item.tmdbId ? `${item.type}-${item.tmdbId}` : `${item.type}-${normalize(item.originalTitle || item.title)}`;',
  'const key = sourceLabel === "chrono" && entry.displayTitle\n        ? `${item.type}-${item.tmdbId || normalize(item.originalTitle || item.title)}-${normalize(entry.displayTitle)}`\n        : item.tmdbId\n          ? `${item.type}-${item.tmdbId}`\n          : `${item.type}-${normalize(item.originalTitle || item.title)}`;'
);

fs.writeFileSync(path, text, "utf8");
console.log("Marvel kronoloji 56 hedef patch uygulandı.");
