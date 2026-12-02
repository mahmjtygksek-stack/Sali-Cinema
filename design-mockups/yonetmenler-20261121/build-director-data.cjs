// Yönetmenler taslakları için veri: uygulamanın kendi listesi (data.ts + directorsAllTime) ve hazır filmografiler.
// Kullanım: node build-director-data.cjs <repo/src> <outDir> [count]
const fs = require("node:fs");
const path = require("node:path");
const [src, out, countArg] = process.argv.slice(2);
const COUNT = Number(countArg || 60);
fs.mkdirSync(path.join(out, "img"), { recursive: true });

const parseDirectors = (text, marker) => {
  const start = text.indexOf(marker);
  const end = text.indexOf("\n];", start);
  const block = text.slice(start, end);
  const items = [];
  const re = /\{\s*id:\s*"([^"]+)",\s*tmdbId:\s*(\d+),\s*name:\s*"([^"]+)",\s*imageUrl:\s*"([^"]*)",\s*description:\s*"((?:[^"\\]|\\.)*)",\s*awards:\s*"([^"]*)",\s*masterpieces:\s*"([^"]*)"\s*\}/g;
  let m;
  while ((m = re.exec(block))) items.push({ id: m[1], tmdbId: +m[2], name: m[3], imageUrl: m[4], description: m[5].replace(/\\"/g, '"'), awards: m[6], masterpieces: m[7] });
  return items;
};
const data = fs.readFileSync(path.join(src, "data.ts"), "utf8");
const archive = fs.readFileSync(path.join(src, "directorsAllTime.generated.ts"), "utf8");
const curated = parseDirectors(data, "export const DIRECTORS");
const ranked = parseDirectors(archive, "export const RANKED_DIRECTOR_ARCHIVE");
const all = [...curated, ...ranked].slice(0, 300);
if (curated.length !== 20) throw new Error("curated " + curated.length);
const filmsText = fs.readFileSync(path.join(src, "directorFilmographies.preloaded.ts"), "utf8");
const films = JSON.parse(filmsText.slice(filmsText.indexOf("= {") + 2, filmsText.lastIndexOf("}") + 1));

const downloads = [];
const img = (url, size, name) => {
  if (!url) return "";
  const file = `img/${name}.jpg`;
  const sized = url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`);
  downloads.push({ url: sized, file: path.join(out, file) });
  return file;
};
const norm = (s) => String(s || "").toLocaleLowerCase("en").replace(/[^a-z0-9ğüşöçı]+/g, "");

const result = all.map((d, index) => {
  const list = (films[d.id] || []).filter((f) => f.year > 0);
  const withImages = index < COUNT;
  const wanted = d.masterpieces.split(",").map((s) => norm(s)).filter(Boolean);
  const keyIdx = [];
  wanted.forEach((w) => {
    const i = list.findIndex((f) => norm(f.originalTitle) === w || norm(f.title) === w);
    if (i >= 0 && !keyIdx.includes(i)) keyIdx.push(i);
  });
  const byRating = list.map((f, i) => [f.rating || 0, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  for (const i of byRating) { if (keyIdx.length >= 7) break; if (!keyIdx.includes(i)) keyIdx.push(i); }
  const hero = keyIdx[0] ?? -1;
  const rated = list.filter((f) => f.rating > 0);
  const genreCount = {};
  list.forEach((f) => (f.genres || []).slice(0, 2).forEach((g) => { genreCount[g] = (genreCount[g] || 0) + 1; }));
  return {
    id: d.id,
    rank: index + 1,
    name: d.name,
    awards: d.awards,
    desc: d.description,
    mp: d.masterpieces,
    img: withImages ? img(d.imageUrl, "w342", "p-" + d.id) : "",
    bd: withImages && hero >= 0 ? img(list[hero].heroBackdropUrl || list[hero].backdropUrl, "w1280", "b-" + list[hero].tmdbId) : "",
    hero,
    key: withImages ? keyIdx.slice(0, 7).sort((a, b) => a - b) : [],
    avg: rated.length ? +(rated.reduce((s, f) => s + f.rating, 0) / rated.length).toFixed(1) : 0,
    genres: Object.entries(genreCount).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([g]) => g),
    films: list.map((f, i) => ({
      t: f.title,
      o: f.originalTitle !== f.title ? f.originalTitle : "",
      y: f.year,
      r: f.rating || 0,
      p: withImages && keyIdx.includes(i) ? img(f.posterUrl, "w185", "f-" + f.tmdbId) : ""
    }))
  };
});

(async () => {
  const queue = downloads.filter((d, i, a) => a.findIndex((x) => x.file === d.file) === i && !fs.existsSync(d.file));
  let done = 0, failed = 0;
  const worker = async () => {
    while (queue.length) {
      const job = queue.shift();
      try {
        const res = await fetch(job.url);
        if (!res.ok) throw new Error(res.status);
        fs.writeFileSync(job.file, Buffer.from(await res.arrayBuffer()));
        done++;
      } catch { failed++; }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  // indirilemeyen görselleri boşalt
  result.forEach((d) => {
    if (d.img && !fs.existsSync(path.join(out, d.img))) d.img = "";
    if (d.bd && !fs.existsSync(path.join(out, d.bd))) d.bd = "";
    d.films.forEach((f) => { if (f.p && !fs.existsSync(path.join(out, f.p))) f.p = ""; });
  });
  fs.writeFileSync(path.join(out, "data.js"), "window.YON = " + JSON.stringify(result) + ";\n");
  const bytes = fs.readdirSync(path.join(out, "img")).reduce((s, f) => s + fs.statSync(path.join(out, "img", f)).size, 0);
  console.log(JSON.stringify({ directors: result.length, withImages: COUNT, downloaded: done, failed, imgMB: +(bytes / 1048576).toFixed(1), dataKB: Math.round(fs.statSync(path.join(out, "data.js")).size / 1024) }));
})();
