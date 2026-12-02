import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npmCli = String(process.env.npm_execpath || "");
const electronBuilder = path.join(
  projectRoot,
  "node_modules",
  "electron-builder",
  "out",
  "cli",
  "cli.js"
);
const certificatePath = path.resolve(String(process.env.SALI_WINDOWS_CERT_PATH || ""));
const certificatePassword = String(process.env.SALI_WINDOWS_CERT_PASSWORD || "");

if (!fs.existsSync(certificatePath)) throw new Error("SALI_WINDOWS_CERT_PATH geçerli bir PFX dosyasını göstermiyor.");
if (!certificatePassword) throw new Error("SALI_WINDOWS_CERT_PASSWORD tanımlı değil.");

const run = (executable, args, env = process.env) => {
  const isWindowsCommandScript = process.platform === "win32" && /\.(?:cmd|bat)$/i.test(executable);
  const command = isWindowsCommandScript ? (process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe") : executable;
  const commandArgs = isWindowsCommandScript
    ? ["/d", "/s", "/c", [executable, ...args].map((part) => `"${String(part).replace(/"/g, '""')}"`).join(" ")]
    : args;
  const result = spawnSync(command, commandArgs, {
    cwd: projectRoot,
    env,
    stdio: "inherit",
    windowsHide: true,
    shell: false
  });
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${path.basename(executable)} başarısız (${result.status}).`);
  }
};

if (!npmCli || !fs.existsSync(npmCli)) throw new Error("npm CLI yolu bulunamadı.");
run(process.execPath, [npmCli, "run", "build"]);
run(process.execPath, [npmCli, "run", "desktop:icon"]);
run(process.execPath, [npmCli, "run", "desktop:host"]);
run(process.execPath, [npmCli, "run", "desktop:verify-runtime"]);
const nativeHost = path.join(projectRoot, "desktop", "native-video-host", "SaliVideoHost.exe");
run(process.execPath, [
  path.join(projectRoot, "scripts", "sign-windows-artifacts.mjs"),
  nativeHost
]);
run(process.execPath, [electronBuilder, "--win", "nsis", "portable", "--publish", "never"], {
  ...process.env,
  CSC_LINK: certificatePath,
  CSC_KEY_PASSWORD: certificatePassword
});
run(process.execPath, [path.join(projectRoot, "scripts", "publish-local-update.mjs")]);
