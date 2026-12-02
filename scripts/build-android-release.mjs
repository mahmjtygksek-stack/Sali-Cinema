import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectApk, normalizeDigest } from "./release-inspection.mjs";

const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptRoot, "..");
const androidRoot = path.join(projectRoot, "android-app");
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
const artifactName = String(packageJson.saliCinema?.androidArtifact || "Sali-Cinema-Android-arm64.apk");
const gradleExecutable = path.join(androidRoot, process.platform === "win32" ? "gradlew.bat" : "gradlew");
const buildCommand = process.platform === "win32"
  ? {
      executable: process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe",
      args: ["/d", "/s", "/c", "gradlew.bat :app:assembleRelease"]
    }
  : { executable: gradleExecutable, args: [":app:assembleRelease"] };

const build = spawnSync(buildCommand.executable, buildCommand.args, {
  cwd: androidRoot,
  stdio: "inherit",
  shell: false
});
if (build.status !== 0 || build.error) {
  throw build.error || new Error(`Android release derlemesi başarısız (${build.status}).`);
}

const outputRoot = path.join(androidRoot, "app", "build", "outputs", "apk", "release");
const apkPath = fs.readdirSync(outputRoot)
  .filter((name) => name.endsWith(".apk"))
  .map((name) => path.join(outputRoot, name))
  .find((candidate) => /arm64/i.test(path.basename(candidate)))
  || fs.readdirSync(outputRoot)
    .filter((name) => name.endsWith(".apk"))
    .map((name) => path.join(outputRoot, name))[0];
if (!apkPath || !fs.existsSync(apkPath)) throw new Error("Android release APK bulunamadı.");

const destinationRoot = path.join(projectRoot, "release", "android", "current");
fs.mkdirSync(destinationRoot, { recursive: true });
const destinationPath = path.join(destinationRoot, artifactName);
fs.copyFileSync(apkPath, destinationPath);
const bytes = fs.statSync(destinationPath).size;
if (bytes < 5 * 1024 * 1024) throw new Error("Android APK beklenmedik ölçüde küçük.");

const sha256 = createHash("sha256").update(fs.readFileSync(destinationPath)).digest("hex");
const apk = inspectApk({ androidRoot, apkPath: destinationPath });
const expectedSigner = normalizeDigest(
  process.env.SALI_ANDROID_SIGNING_SHA256
  || packageJson.saliCinema.androidSigningCertificateSha256
);
if (!expectedSigner) throw new Error("SALI_ANDROID_SIGNING_SHA256 üretim sertifika parmak izi tanımlı değil.");
if (apk.debugSigned) throw new Error("Üretim APK'sı Android Debug sertifikasıyla imzalanmış.");
if (apk.signerSha256 !== expectedSigner) throw new Error("Android APK yanlış üretim sertifikasıyla imzalanmış.");
if (apk.packageName !== packageJson.saliCinema.androidPackage) {
  throw new Error(`Android paket adı uyuşmuyor: ${apk.packageName}`);
}
if (apk.versionName !== packageJson.saliCinema.androidVersion || apk.versionCode !== packageJson.saliCinema.androidVersionCode) {
  throw new Error(`Android APK metadata uyuşmuyor: ${apk.versionName} (${apk.versionCode})`);
}
fs.writeFileSync(path.join(destinationRoot, "manifest.json"), `${JSON.stringify({
  androidPackage: apk.packageName,
  androidVersion: apk.versionName,
  androidVersionCode: apk.versionCode,
  minSdk: apk.minSdk,
  targetSdk: apk.targetSdk,
  signerDn: apk.signerDn,
  signerSha256: apk.signerSha256,
  debugSigned: apk.debugSigned,
  artifact: artifactName,
  bytes,
  sha256,
  builtAt: new Date().toISOString()
}, null, 2)}\n`, "utf8");

console.log(`Android release hazır: ${destinationPath}`);
