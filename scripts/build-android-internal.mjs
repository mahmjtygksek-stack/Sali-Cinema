import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectApk } from "./release-inspection.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const androidRoot = path.join(projectRoot, "android-app");
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
const command = process.platform === "win32"
  ? {
      executable: process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe",
      args: ["/d", "/s", "/c", "gradlew.bat :app:assembleDebug"]
    }
  : { executable: path.join(androidRoot, "gradlew"), args: [":app:assembleDebug"] };

const build = spawnSync(command.executable, command.args, {
  cwd: androidRoot,
  stdio: "inherit",
  shell: false
});
if (build.status !== 0 || build.error) {
  throw build.error || new Error(`Android internal derlemesi başarısız (${build.status}).`);
}

const sourcePath = path.join(
  androidRoot,
  "app",
  "build",
  "outputs",
  "apk",
  "debug",
  "app-arm64-v8a-debug.apk"
);
if (!fs.existsSync(sourcePath)) throw new Error("Android internal APK bulunamadı.");

const destinationRoot = path.join(projectRoot, "release", "android", "current");
const artifactName = String(packageJson.saliCinema.androidArtifact);
const destinationPath = path.join(destinationRoot, artifactName);
fs.mkdirSync(destinationRoot, { recursive: true });
fs.copyFileSync(sourcePath, destinationPath);

const apk = inspectApk({ androidRoot, apkPath: destinationPath });
if (
  apk.packageName !== packageJson.saliCinema.androidPackage
  || apk.versionName !== packageJson.saliCinema.androidVersion
  || apk.versionCode !== packageJson.saliCinema.androidVersionCode
) {
  throw new Error(`Internal APK metadata uyuşmuyor: ${apk.versionName} (${apk.versionCode}).`);
}
if (!apk.verifiedV2 || !apk.debugSigned) {
  throw new Error("Internal APK beklenen Android test imzasına sahip değil.");
}

const bytes = fs.statSync(destinationPath).size;
const sha256 = createHash("sha256").update(fs.readFileSync(destinationPath)).digest("hex");
fs.writeFileSync(path.join(destinationRoot, "manifest.json"), `${JSON.stringify({
  channel: "internal-test",
  androidPackage: apk.packageName,
  androidVersion: apk.versionName,
  androidVersionCode: apk.versionCode,
  signerDn: apk.signerDn,
  signerSha256: apk.signerSha256,
  debugSigned: apk.debugSigned,
  artifact: artifactName,
  bytes,
  sha256,
  builtAt: new Date().toISOString()
}, null, 2)}\n`, "utf8");

console.log(`Android internal test paketi hazır: ${destinationPath}`);
