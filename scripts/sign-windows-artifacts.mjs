import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { inspectWindowsBinary, normalizeDigest } from "./release-inspection.mjs";

if (process.platform !== "win32") throw new Error("Windows imzalama yalnızca Windows üzerinde çalışır.");

const certificatePath = path.resolve(String(process.env.SALI_WINDOWS_CERT_PATH || ""));
const certificatePassword = String(process.env.SALI_WINDOWS_CERT_PASSWORD || process.env.CSC_KEY_PASSWORD || "");
const expectedThumbprint = normalizeDigest(process.env.SALI_WINDOWS_SIGNING_THUMBPRINT);
const timestampUrl = String(process.env.SALI_WINDOWS_TIMESTAMP_URL || "http://timestamp.digicert.com");
const artifacts = process.argv.slice(2).map((entry) => path.resolve(entry));

if (!fs.existsSync(certificatePath)) throw new Error("SALI_WINDOWS_CERT_PATH geçerli bir PFX dosyasını göstermiyor.");
if (!certificatePassword) throw new Error("SALI_WINDOWS_CERT_PASSWORD tanımlı değil.");
if (!expectedThumbprint) throw new Error("SALI_WINDOWS_SIGNING_THUMBPRINT tanımlı değil.");
if (!artifacts.length || artifacts.some((entry) => !fs.existsSync(entry))) {
  throw new Error("İmzalanacak Windows çıktısı bulunamadı.");
}

const findSignTool = () => {
  const explicit = String(process.env.SALI_SIGNTOOL_PATH || "").trim();
  if (explicit && fs.existsSync(explicit)) return explicit;
  const bundledCandidates = [
    path.join(process.cwd(), "node_modules", "@electron", "windows-sign", "vendor", "signtool.exe"),
    path.join(process.cwd(), "node_modules", "electron-winstaller", "vendor", "signtool.exe")
  ];
  const bundled = bundledCandidates.find((candidate) => fs.existsSync(candidate));
  if (bundled) return bundled;
  const roots = [
    process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Windows Kits", "10", "bin"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Windows Kits", "10", "bin")
  ].filter(Boolean);
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const versions = fs.readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
    for (const version of versions) {
      const candidate = path.join(root, version, "x64", "signtool.exe");
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return "";
};

const signTool = findSignTool();
for (const artifact of artifacts) {
  const result = signTool
    ? spawnSync(signTool, [
        "sign",
        "/fd", "SHA256",
        "/tr", timestampUrl,
        "/td", "SHA256",
        "/f", certificatePath,
        "/p", certificatePassword,
        artifact
      ], { stdio: "inherit", windowsHide: true, shell: false })
    : spawnSync("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy", "Bypass",
        "-Command",
        [
          "$file=$args[0]",
          "$thumb=($args[1] -replace '[^a-fA-F0-9]','')",
          "$timestamp=$args[2]",
          "$cert=Get-ChildItem Cert:\\CurrentUser\\My | Where-Object { ($_.Thumbprint -replace '[^a-fA-F0-9]','') -eq $thumb } | Select-Object -First 1",
          "if(-not $cert){ throw 'Windows imza sertifikası CurrentUser\\My deposunda bulunamadı.' }",
          "$signature=Set-AuthenticodeSignature -FilePath $file -Certificate $cert -HashAlgorithm SHA256 -TimestampServer $timestamp",
          "if($signature.Status -ne 'Valid'){ throw ('Authenticode imzası geçersiz: ' + $signature.Status + ' ' + $signature.StatusMessage) }"
        ].join("; "),
        artifact,
        expectedThumbprint,
        timestampUrl
      ], { stdio: "inherit", windowsHide: true, shell: false });
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${path.basename(artifact)} imzalanamadı (${result.status}).`);
  }
  const inspected = inspectWindowsBinary(artifact);
  if (inspected.signatureStatus !== "Valid") throw new Error(`${path.basename(artifact)} imzası geçersiz.`);
  if (normalizeDigest(inspected.signerThumbprint) !== expectedThumbprint) {
    throw new Error(`${path.basename(artifact)} yanlış Windows sertifikasıyla imzalandı.`);
  }
  console.log(`Windows imzası doğrulandı: ${artifact}`);
}
