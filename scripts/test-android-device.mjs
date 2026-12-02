import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const androidRoot = path.join(root, "android-app");
const localProperties = fs.readFileSync(path.join(androidRoot, "local.properties"), "utf8");
const sdkMatch = localProperties.match(/^sdk\.dir=(.+)$/m);
const sdkRoot = sdkMatch
  ? sdkMatch[1].replace(/\\:/g, ":").replace(/\\\\/g, "\\")
  : process.env.ANDROID_HOME;
const adb = process.env.ADB_PATH || path.join(sdkRoot || "", "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
const gradle = path.join(androidRoot, process.platform === "win32" ? "gradlew.bat" : "gradlew");
const reportRoot = path.join(root, "release", "diagnostics");
const outputPath = path.join(reportRoot, "android-device-quality.json");

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || root,
    encoding: "utf8",
    timeout: options.timeout || 10 * 60 * 1000,
    windowsHide: true,
    shell: false
  });
}

if (!fs.existsSync(adb)) {
  throw new Error(`ADB bulunamadı: ${adb}`);
}

const devicesResult = run(adb, ["devices", "-l"]);
const devices = devicesResult.stdout
  .split(/\r?\n/)
  .slice(1)
  .map((line) => line.trim())
  .filter((line) => /\sdevice(?:\s|$)/.test(line));
if (devices.length !== 1) {
  throw new Error(`Cihaz testi için tam bir ADB cihazı gerekli. Görünen cihaz sayısı: ${devices.length}\n${devicesResult.stdout}`);
}

const startedAt = Date.now();
const test = run(gradle, [":app:connectedDebugAndroidTest", "--stacktrace"], {
  cwd: androidRoot,
  timeout: 20 * 60 * 1000
});
const model = run(adb, ["shell", "getprop", "ro.product.model"]).stdout.trim();
const androidVersion = run(adb, ["shell", "getprop", "ro.build.version.release"]).stdout.trim();
const report = {
  ok: test.status === 0,
  device: devices[0],
  model,
  androidVersion,
  durationMs: Date.now() - startedAt,
  exitCode: test.status,
  stdout: test.stdout.slice(-30_000),
  stderr: test.stderr.slice(-15_000)
};
fs.mkdirSync(reportRoot, { recursive: true });
fs.writeFileSync(outputPath, JSON.stringify(report, null, 2));
process.stdout.write(`${test.stdout}\n${test.stderr}\nRapor: ${outputPath}\n`);
if (!report.ok) process.exit(test.status || 1);
