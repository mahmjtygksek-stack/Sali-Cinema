import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const sourceRoot = path.join(root, "release", "desktop");
const destinationRoot = path.resolve(
  process.env.SALI_DESKTOP_UPDATE_ROOT
  || packageJson.saliCinema?.desktopUpdateRoot
  || path.join(root, "release", "desktop-feed")
);
const setupName = `Sali-Cinema-Setup-${packageJson.version}-x64.exe`;
const required = ["latest.yml", setupName, `${setupName}.blockmap`];

for (const name of required) {
  const source = path.join(sourceRoot, name);
  if (!fs.existsSync(source)) throw new Error(`Güncelleme çıktısı eksik: ${name}`);
}

fs.mkdirSync(destinationRoot, { recursive: true });
for (const name of required) {
  const source = path.join(sourceRoot, name);
  const destination = path.join(destinationRoot, name);
  const temporary = `${destination}.tmp`;
  fs.copyFileSync(source, temporary);
  fs.rmSync(destination, { force: true });
  fs.renameSync(temporary, destination);
}

console.log(`Yerel otomatik güncelleme deposu hazır: ${destinationRoot}`);
