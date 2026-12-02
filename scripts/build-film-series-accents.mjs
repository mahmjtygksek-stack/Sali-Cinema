// Salon Planı vurgu renkleri: her serinin yerel TMDB afişinden tek bir canlı renk çıkarır.
// Kullanım: node scripts/build-film-series-accents.mjs
// Girdi: public/catalogs/film-series.json + public/film-series/posters/*
// Çıktı: src/filmSeriesAccents.ts (koleksiyon tmdbId -> "rrggbb")
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const catalog = JSON.parse(fs.readFileSync(path.join(root, "public/catalogs/film-series.json"), "utf8"));

const toHsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
};
const hslHex = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("");
};

const accents = {};
let missing = 0;
for (const collection of catalog.collections || []) {
  const id = Number(collection.tmdbId);
  const file = collection.posterUrl ? path.join(root, "public", collection.posterUrl) : "";
  if (!id || !file || !fs.existsSync(file)) { missing += 1; continue; }
  const px = await sharp(file).resize(10, 15, { fit: "fill" }).removeAlpha().raw().toBuffer();
  let best = [201, 211, 220], score = -1;
  for (let i = 0; i < px.length; i += 3) {
    const mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]);
    // Doygun ve parlak pikseli seç; koyu afişlerde ortalama renk siyaha düşer.
    const value = (mx - mn) * (0.4 + mx / 255);
    if (value > score) { score = value; best = [px[i], px[i + 1], px[i + 2]]; }
  }
  const [h, s, l] = toHsl(...best);
  // Koyu salonda okunur kalsın: doygunluk ≥ .55, açıklık .58–.72; renksiz afiş gümüş alır.
  accents[id] = s < 0.12 ? "c9d3dc" : hslHex(h, Math.min(1, Math.max(0.55, s)), Math.min(0.72, Math.max(0.58, l)));
}

const body = Object.entries(accents).map(([id, hex]) => `  ${id}: "${hex}",`).join("\n");
fs.writeFileSync(path.join(root, "src/filmSeriesAccents.ts"),
  "// Otomatik üretildi: node scripts/build-film-series-accents.mjs\n" +
  "// Kaynak: public/catalogs/film-series.json koleksiyon afişleri (TMDB). Elle düzenleme.\n" +
  "export const FILM_SERIES_ACCENTS: Readonly<Record<number, string>> = {\n" + body + "\n};\n");
console.log("accents", Object.keys(accents).length, "missing", missing);
