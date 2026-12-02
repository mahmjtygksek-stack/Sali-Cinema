const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

const lines = text.split(/\r?\n/);

const fixed = lines.map((line) => {
  // Bozuk normalize regex satırları
  if (line.includes(".replace(/[^a-z0-9") && line.includes(']+/gi, " ")')) {
    return '    .replace(/[^a-z0-9\\u011f\\u00fc\\u015f\\u0131\\u00f6\\u00e7]+/gi, " ")';
  }

  // Marvel fallback overview satırı
  if (line.includes("overview: sourceMedia?.overview") && line.includes("Marvel Sinematik Evreni")) {
    return '    overview: sourceMedia?.overview || `${displayTitle}, Marvel Sinematik Evreni kronolojik izleme s\\u0131ras\\u0131ndaki ${index + 1}. i\\u00e7eriktir.`,';
  }

  // DC fallback overview satırı
  if (line.includes("overview: sourceMedia?.overview") && line.includes("DC evreni")) {
    return '    overview: sourceMedia?.overview || `${displayTitle}, DC evreni izleme s\\u0131ras\\u0131ndaki ${index + 1}. i\\u00e7eriktir.`,';
  }

  // Marvel kronoloji row title
  if (line.includes('id: "marvel-chronology-row"')) {
    return '        { id: "marvel-chronology-row", title: "MCU Kronolojik S\\u0131ra", type: "brand_row" as const, layout: "poster" as const, items: mcuChronologyMovies }';
  }

  // DC kronoloji row title
  if (line.includes('id: "dc-chronology-row"')) {
    return '        { id: "dc-chronology-row", title: "DC Kronolojik S\\u0131ra", type: "brand_row" as const, layout: "poster" as const, items: dcChronologyMovies }';
  }

  // Genel marka satırı başlığı
  if (line.includes('id: "brand-row"') && line.includes("Eserler")) {
    return '        { id: "brand-row", title: "\\u00d6ne \\u00c7\\u0131kan Eserler", type: "brand_row" as const, layout: "poster" as const, items: selectedBrandMediaItems }';
  }

  return line;
});

fs.writeFileSync(path, fixed.join("\n"), "utf8");
console.log("App.tsx güvenli Türkçe metin/regex düzeltmesi uygulandı.");
