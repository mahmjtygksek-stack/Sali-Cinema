import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targets = [
  path.join(projectRoot, "dist"),
  path.join(projectRoot, "server.js")
];

for (const target of targets) {
  const relative = path.relative(projectRoot, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Güvensiz temizleme hedefi reddedildi: ${target}`);
  }
  fs.rmSync(target, { recursive: true, force: true });
}

console.log("Derleme çıktıları temizlendi.");
