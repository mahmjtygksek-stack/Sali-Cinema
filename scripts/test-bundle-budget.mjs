import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distRoot = path.join(root, "dist");
const html = fs.readFileSync(path.join(distRoot, "index.html"), "utf8");
const entryMatch = html.match(/<script[^>]+src="([^"]+\.js)"/i);
assert.ok(entryMatch, "Üretim giriş JavaScript dosyası bulunamadı.");

const entryPath = path.join(distRoot, entryMatch[1].replace(/^\//, ""));
const entryBytes = fs.statSync(entryPath).size;
const jsFiles = fs.readdirSync(path.join(distRoot, "assets"))
  .filter((name) => name.endsWith(".js"))
  .map((name) => ({ name, bytes: fs.statSync(path.join(distRoot, "assets", name)).size }));
const largest = [...jsFiles].sort((left, right) => right.bytes - left.bytes)[0];

assert.ok(entryBytes <= 450 * 1024, `Ana arayüz paketi bütçeyi aştı: ${Math.round(entryBytes / 1024)} KB`);
assert.ok(largest.bytes <= 500 * 1024, `Tek JavaScript parçası bütçeyi aştı: ${largest.name} (${Math.round(largest.bytes / 1024)} KB)`);

console.log(JSON.stringify({
  ok: true,
  entryKb: Math.round(entryBytes / 1024),
  largestChunk: largest.name,
  largestChunkKb: Math.round(largest.bytes / 1024),
  chunks: jsFiles.length
}, null, 2));
