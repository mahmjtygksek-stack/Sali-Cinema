// Yönetmen içi taslakları: seçili yönetmenlerin tüm filmleri (uygulamanın hazır filmografilerinden).
// Kullanım: node build-filmography-data.cjs <repo/src> <outDir> id1,id2,...
const fs = require("node:fs");
const path = require("node:path");
const [src, out, idsArg] = process.argv.slice(2);
const ids = idsArg.split(",");
fs.mkdirSync(path.join(out, "img"), { recursive: true });

const data = fs.readFileSync(path.join(src, "data.ts"), "utf8");
const block = data.slice(data.indexOf("export const DIRECTORS"), data.indexOf("\n];", data.indexOf("export const DIRECTORS")));
const re = /\{\s*id:\s*"([^"]+)",\s*tmdbId:\s*(\d+),\s*name:\s*"([^"]+)",\s*imageUrl:\s*"([^"]*)",\s*description:\s*"((?:[^"\\]|\\.)*)",\s*awards:\s*"([^"]*)",\s*masterpieces:\s*"([^"]*)"\s*\}/g;
const directors = {};
let m;
let rank = 0;
while ((m = re.exec(block))) directors[m[1]] = { rank: ++rank, name: m[3], imageUrl: m[4], desc: m[5], awards: m[6], mp: m[7] };
const filmsText = fs.readFileSync(path.join(src, "directorFilmographies.preloaded.ts"), "utf8");
const films = JSON.parse(filmsText.slice(filmsText.indexOf("= {") + 2, filmsText.lastIndexOf("}") + 1));

const downloads = [];
const img = (url, size, name) => {
  if (!url) return "";
  const file = `img/${name}.jpg`;
  downloads.push({ url: url.replace(/\/t\/p\/[^/]+\//, `/t/p/${size}/`), file: path.join(out, file) });
  return file;
};
const minutes = (runtime) => {
  const h = /(\d+)\s*s/.exec(runtime || "");
  const mm = /(\d+)\s*dk/.exec(runtime || "");
  return (h ? +h[1] * 60 : 0) + (mm ? +mm[1] : 0);
};

const result = ids.map((id) => {
  const d = directors[id];
  if (!d) throw new Error("yok: " + id);
  const list = (films[id] || []).filter((f) => f.year > 0);
  return {
    id,
    rank: d.rank,
    name: d.name,
    awards: d.awards,
    desc: d.desc,
    mp: d.mp,
    img: img(d.imageUrl, "w342", "p-" + id),
    films: list.map((f) => ({
      t: f.title,
      o: f.originalTitle && f.originalTitle !== f.title ? f.originalTitle : "",
      y: f.year,
      d: f.releaseDate || "",
      r: f.rating || 0,
      rt: minutes(f.runtime),
      g: (f.genres || []).slice(0, 3),
      c: f.certification || "",
      ov: f.overview || "",
      p: img(f.posterUrl, "w342", "f-" + f.tmdbId),
      b: img(f.heroBackdropUrl || f.backdropUrl, "w780", "b-" + f.tmdbId)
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
  result.forEach((d) => {
    if (d.img && !fs.existsSync(path.join(out, d.img))) d.img = "";
    d.films.forEach((f) => {
      if (f.p && !fs.existsSync(path.join(out, f.p))) f.p = "";
      if (f.b && !fs.existsSync(path.join(out, f.b))) f.b = "";
    });
  });
  fs.writeFileSync(path.join(out, "data.js"), "window.FILMO = " + JSON.stringify(result) + ";\n");
  const files = fs.readdirSync(path.join(out, "img"));
  const bytes = files.reduce((s, f) => s + fs.statSync(path.join(out, "img", f)).size, 0);
  console.log(JSON.stringify({ directors: result.map((d) => `${d.name}:${d.films.length}`), downloaded: done, failed, files: files.length, imgMB: +(bytes / 1048576).toFixed(1), noRuntime: result.flatMap((d) => d.films.filter((f) => !f.rt).map((f) => f.t)).length, noBackdrop: result.flatMap((d) => d.films.filter((f) => !f.b).map((f) => f.t)) }));
})();
