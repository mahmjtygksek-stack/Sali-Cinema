import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const git = spawnSync("git", ["ls-files", "-z"], {
  cwd: projectRoot,
  encoding: "utf8",
  windowsHide: true,
  shell: false
});
if (git.error || git.status !== 0) throw git.error || new Error("Git kaynak listesi okunamadı.");

const tracked = new Set(String(git.stdout || "").split("\0").filter(Boolean).map((entry) => entry.replace(/\\/g, "/")));
const required = [
  "server.mjs",
  "desktop/main.cjs",
  "desktop/media-bridge.cjs",
  "desktop/preload.cjs",
  "desktop/player-overlay-preload.cjs",
  "scripts/build-android-release.mjs",
  "scripts/build-desktop-release.mjs",
  "scripts/sign-windows-artifacts.mjs",
  "src/services/catalogStore.ts",
  "src/services/syncStore.ts",
  "android-app/app/src/main/java/com/salicinema/app/data/BackendStore.kt",
  "android-app/app/src/main/java/com/salicinema/app/data/SaliRepository.kt",
  "android-app/app/src/main/java/com/salicinema/app/ui/AndroidUpdateInstaller.kt"
];
const missing = required.filter((entry) => !tracked.has(entry));
if (missing.length) throw new Error(`Kritik kaynaklar Git dışında: ${missing.join(", ")}`);

const forbidden = [...tracked].filter((entry) => (
  (path.posix.basename(entry).startsWith(".env") && path.posix.basename(entry) !== ".env.example")
  || entry.startsWith("release/")
  || entry.includes("/build/")
  || entry.startsWith("data/")
));
if (forbidden.length) throw new Error(`Üretilmiş veya hassas dosyalar Git'e eklenmiş: ${forbidden.slice(0, 12).join(", ")}`);

for (const entry of required) {
  if (!fs.existsSync(path.join(projectRoot, entry))) throw new Error(`Kritik kaynak diskte yok: ${entry}`);
}

console.log(`Kaynak güvenliği doğrulandı: ${tracked.size} izlenen dosya, ${required.length} kritik kaynak korumada.`);
