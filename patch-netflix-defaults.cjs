const fs = require("fs");

const path = "scripts/build-netflix-preload.mjs";
let text = fs.readFileSync(path, "utf8");

text = text.replace(
  'const WATCH_REGION = process.env.NETFLIX_WATCH_REGION || "TR";',
  'const WATCH_REGION = process.env.NETFLIX_WATCH_REGION || "GB";'
);

text = text.replace(
  'const SERIES_LIMIT = Number(process.env.NETFLIX_SERIES_LIMIT || process.env.NETFLIX_LIMIT || 350);',
  'const SERIES_LIMIT = Number(process.env.NETFLIX_SERIES_LIMIT || process.env.NETFLIX_LIMIT || 2200);'
);

text = text.replace(
  'const MOVIES_LIMIT = Number(process.env.NETFLIX_MOVIES_LIMIT || process.env.NETFLIX_LIMIT || 350);',
  'const MOVIES_LIMIT = Number(process.env.NETFLIX_MOVIES_LIMIT || process.env.NETFLIX_LIMIT || 4200);'
);

fs.writeFileSync(path, text, "utf8");
console.log("Netflix default ayarları GB / 4200 film / 2200 dizi yapıldı.");
