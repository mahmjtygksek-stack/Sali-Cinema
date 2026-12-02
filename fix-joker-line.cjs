const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

const lines = text.split(/\r?\n/);

const fixed = lines.map((line) => {
  if (line.includes('movieTitles: ["Joker"') && line.includes("Folie")) {
    return '    movieTitles: ["Joker", "Joker: Folie \\u00e0 Deux"]';
  }

  return line;
});

fs.writeFileSync(path, fixed.join("\n"), "utf8");
console.log("Joker Folie à Deux satırı düzeltildi.");
