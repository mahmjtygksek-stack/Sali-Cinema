import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env || process.env,
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: options.timeout || 120_000
  });
  if (result.error || result.status !== 0) {
    const detail = String(result.stderr || result.stdout || result.error?.message || "bilinmeyen hata").trim();
    throw result.error || new Error(`${path.basename(command)} başarısız (${result.status}): ${detail}`);
  }
  return String(result.stdout || "");
}

function decodeAndroidSdkPath(value) {
  return String(value || "").trim().replace(/\\:/g, ":").replace(/\\\\/g, "\\");
}

export function findAndroidBuildTool(androidRoot, name) {
  const localProperties = path.join(androidRoot, "local.properties");
  const localText = fs.existsSync(localProperties) ? fs.readFileSync(localProperties, "utf8") : "";
  const localSdk = decodeAndroidSdkPath(localText.match(/^sdk\.dir=(.+)$/m)?.[1]);
  const sdkRoot = localSdk || process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME;
  if (!sdkRoot || !fs.existsSync(sdkRoot)) throw new Error("Android SDK bulunamadı.");
  const buildToolsRoot = path.join(sdkRoot, "build-tools");
  const versions = fs.readdirSync(buildToolsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
  const fileName = process.platform === "win32" && name === "apksigner" ? "apksigner.bat" : name;
  for (const version of versions) {
    const candidate = path.join(buildToolsRoot, version, fileName);
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Android build aracı bulunamadı: ${name}`);
}

function runAndroidTool(tool, args, cwd) {
  if (process.platform === "win32" && tool.toLowerCase().endsWith(".bat")) {
    return run(process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe", ["/d", "/s", "/c", "call", tool, ...args], { cwd });
  }
  return run(tool, args, { cwd });
}

export function normalizeDigest(value) {
  return String(value || "").replace(/[^a-fA-F0-9]/g, "").toLowerCase();
}

export function inspectApk({ androidRoot, apkPath }) {
  const aapt = findAndroidBuildTool(androidRoot, process.platform === "win32" ? "aapt.exe" : "aapt");
  const apksigner = findAndroidBuildTool(androidRoot, "apksigner");
  const badging = runAndroidTool(aapt, ["dump", "badging", apkPath], androidRoot);
  const signature = runAndroidTool(apksigner, ["verify", "--verbose", "--print-certs", apkPath], androidRoot);
  const packageMatch = badging.match(/package: name='([^']+)' versionCode='([^']+)' versionName='([^']+)'/);
  if (!packageMatch) throw new Error("APK package metadata okunamadı.");
  const signerDn = signature.match(/Signer #1 certificate DN:\s*(.+)/)?.[1]?.trim() || "";
  const signerSha256 = normalizeDigest(signature.match(/Signer #1 certificate SHA-256 digest:\s*([^\r\n]+)/)?.[1]);
  return {
    packageName: packageMatch[1],
    versionCode: Number(packageMatch[2]),
    versionName: packageMatch[3],
    minSdk: Number(badging.match(/sdkVersion:'(\d+)'/)?.[1] || 0),
    targetSdk: Number(badging.match(/targetSdkVersion:'(\d+)'/)?.[1] || 0),
    signerDn,
    signerSha256,
    debugSigned: /CN=Android Debug(?:,|$)/i.test(signerDn),
    verifiedV2: /Verified using v2 scheme[^:]*:\s*true/i.test(signature),
    verifiedV3: /Verified using v3(?:\.1)? scheme[^:]*:\s*true/i.test(signature)
  };
}

export function inspectWindowsBinary(filePath) {
  if (process.platform !== "win32") return null;
  const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "inspect-windows-binary.ps1");
  const windowsRoot = process.env.WINDIR || "C:\\Windows";
  const windowsPowerShellModulePath = [
    path.join(process.env.USERPROFILE || "", "Documents", "WindowsPowerShell", "Modules"),
    path.join(process.env.ProgramFiles || "C:\\Program Files", "WindowsPowerShell", "Modules"),
    path.join(windowsRoot, "System32", "WindowsPowerShell", "v1.0", "Modules")
  ].join(path.delimiter);
  const stdout = run("powershell.exe", [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy", "Bypass",
    "-File", scriptPath,
    "-FilePath", path.resolve(filePath)
  ], { env: { ...process.env, PSModulePath: windowsPowerShellModulePath } });
  return JSON.parse(stdout);
}
