const fs = require("fs");

const path = "src/App.tsx";
let text = fs.readFileSync(path, "utf8");

const lines = text.split(/\r?\n/);

const fixed = lines.map((line) => {
  if (line.includes("setTmdbLoadError(") && line.includes("TMDb film")) {
    return '        setTmdbLoadError("TMDb film bağlantısı kurulamadı; yerel demo film görselleri kullanılıyor.");';
  }

  return line;
});

fs.writeFileSync(path, fixed.join("\n"), "utf8");
console.log("TMDb hata mesajı düzeltildi.");
