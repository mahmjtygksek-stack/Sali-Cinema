import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectApk, inspectWindowsBinary, normalizeDigest } from "./release-inspection.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const androidRoot = path.join(projectRoot, "android-app");
const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
const lockJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package-lock.json"), "utf8"));
const releaseConfig = packageJson.saliCinema || {};
const artifactName = String(releaseConfig.androidArtifact || "");
const artifactPath = path.join(projectRoot, "release", "android", "current", artifactName);
const manifestPath = path.join(projectRoot, "release", "android", "current", "manifest.json");
const desktopRoot = path.join(projectRoot, "release", "desktop");
const desktopUpdateUrl = String(process.env.SALI_DESKTOP_UPDATE_URL || releaseConfig.desktopUpdateUrl || "").trim();
const desktopUpdateRoot = path.resolve(
  process.env.SALI_DESKTOP_UPDATE_ROOT
  || releaseConfig.desktopUpdateRoot
  || path.join(projectRoot, "release", "desktop-feed")
);
const localOverride = process.env.SALI_ALLOW_UNTRUSTED_LOCAL_RELEASE === "1";
const failures = [];
const warnings = [];

if (lockJson.version !== packageJson.version || lockJson.packages?.[""]?.version !== packageJson.version) {
  failures.push("package-lock sürümü masaüstü sürümüyle eşleşmiyor");
}
if (!/^\d+\.\d+\.\d+$/.test(String(releaseConfig.androidVersion || ""))) failures.push("Android sürümü geçersiz");
if (!desktopUpdateUrl || !(/^https:\/\//i.test(desktopUpdateUrl) || /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(desktopUpdateUrl))) {
  failures.push("masaüstü güncelleme adresi HTTPS veya güvenli loopback adresi değil");
}
if (!fs.existsSync(artifactPath)) failures.push("güncel Android APK bulunamadı");
if (!fs.existsSync(manifestPath)) failures.push("Android release manifesti bulunamadı");

if (fs.existsSync(artifactPath) && fs.existsSync(manifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const sha256 = createHash("sha256").update(fs.readFileSync(artifactPath)).digest("hex");
  const apk = inspectApk({ androidRoot, apkPath: artifactPath });
  if (manifest.sha256 !== sha256) failures.push("APK checksum doğrulaması başarısız");
  if (apk.packageName !== releaseConfig.androidPackage) failures.push(`APK paket adı hatalı: ${apk.packageName}`);
  if (apk.versionName !== releaseConfig.androidVersion || apk.versionCode !== releaseConfig.androidVersionCode) {
    failures.push(`APK sürümü hatalı: ${apk.versionName} (${apk.versionCode})`);
  }
  if (manifest.androidPackage && manifest.androidPackage !== apk.packageName) failures.push("APK manifest paket adı gerçek APK ile uyuşmuyor");
  if (manifest.androidVersion !== apk.versionName || manifest.androidVersionCode !== apk.versionCode) failures.push("APK manifest sürümü gerçek APK ile uyuşmuyor");
  if (manifest.signerSha256 && normalizeDigest(manifest.signerSha256) !== apk.signerSha256) failures.push("APK manifest imzası gerçek APK ile uyuşmuyor");
  if (!apk.verifiedV2) failures.push("APK v2 imza doğrulamasından geçmedi");
  const expectedAndroidSigner = normalizeDigest(
    process.env.SALI_ANDROID_SIGNING_SHA256 || releaseConfig.androidSigningCertificateSha256
  );
  if (!expectedAndroidSigner) failures.push("package.json içinde üretim Android sertifika parmak izi tanımlı değil");
  else if (expectedAndroidSigner !== apk.signerSha256) failures.push("APK beklenen üretim sertifikasıyla imzalanmamış");
  if (apk.debugSigned) failures.push("APK Android Debug sertifikasıyla imzalanmış");
}

if (process.platform === "win32") {
  const expectedWindowsSigner = normalizeDigest(
    process.env.SALI_WINDOWS_SIGNING_THUMBPRINT || releaseConfig.windowsSigningCertificateThumbprint
  );
  if (!expectedWindowsSigner) failures.push("package.json içinde Windows imza sertifikası parmak izi tanımlı değil");
  const desktopArtifacts = [
    path.join(desktopRoot, `Sali-Cinema-Setup-${packageJson.version}-x64.exe`),
    path.join(desktopRoot, `Sali-Cinema-Portable-${packageJson.version}-x64.exe`),
    path.join(projectRoot, "desktop", "native-video-host", "SaliVideoHost.exe")
  ];
  for (const desktopArtifact of desktopArtifacts) {
    if (!fs.existsSync(desktopArtifact)) {
      failures.push(`Windows çıktısı bulunamadı: ${path.basename(desktopArtifact)}`);
      continue;
    }
    const binary = inspectWindowsBinary(desktopArtifact);
    if (binary.signatureStatus !== "Valid") failures.push(`${path.basename(desktopArtifact)} geçerli Authenticode imzasına sahip değil`);
    if (expectedWindowsSigner && normalizeDigest(binary.signerThumbprint) !== expectedWindowsSigner) {
      failures.push(`${path.basename(desktopArtifact)} beklenen Windows sertifikasıyla imzalanmamış`);
    }
    if (path.basename(desktopArtifact).startsWith("Sali-Cinema-") && !String(binary.productVersion || binary.fileVersion || "").startsWith(packageJson.version)) {
      failures.push(`${path.basename(desktopArtifact)} sürüm metadata'sı ${packageJson.version} değil`);
    }
  }

  const setupName = `Sali-Cinema-Setup-${packageJson.version}-x64.exe`;
  for (const updateName of ["latest.yml", setupName, `${setupName}.blockmap`]) {
    const publishedPath = path.join(desktopUpdateRoot, updateName);
    if (!fs.existsSync(publishedPath)) failures.push(`yayınlanmış güncelleme dosyası bulunamadı: ${updateName}`);
  }
}

if (localOverride && failures.length) {
  warnings.push(...failures.splice(0).map((failure) => `YALNIZ YEREL TEST İSTİSNASI: ${failure}`));
}
for (const warning of warnings) console.warn(warning);
if (failures.length) throw new Error(`Release doğrulaması başarısız: ${failures.join("; ")}`);
console.log(`Release doğrulandı: PC ${packageJson.version}, Android ${releaseConfig.androidVersion}`);
