import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const directory = path.dirname(fileURLToPath(import.meta.url));
const hostPath = path.join(directory, "SaliVideoHost.exe");
const mpvPath = "C:\\Program Files\\MPV Player\\mpv.exe";
const mediaPath = String(process.env.SALI_NATIVE_HOST_MEDIA || "").trim();
const subtitlePath = String(process.env.SALI_NATIVE_HOST_SUBTITLE || "").trim();
const outputPath = String(process.env.SALI_NATIVE_HOST_OUTPUT || "").trim();
const holdMilliseconds = Math.max(1000, Number(process.env.SALI_NATIVE_HOST_HOLD_MS || 8000) || 8000);
const gpuMode = String(process.env.SALI_NATIVE_HOST_GPU || "d3d11").trim().toLowerCase();

if (!fs.existsSync(hostPath) || !fs.existsSync(mpvPath) || !fs.existsSync(mediaPath)) {
  throw new Error("Native host smoke girdileri eksik.");
}

const host = spawn(hostPath, ["0", "632", "360", "1296", "728"], {
  windowsHide: true,
  stdio: ["pipe", "pipe", "pipe"]
});

const hostHandle = await new Promise((resolve, reject) => {
  let output = "";
  const timeout = setTimeout(() => reject(new Error("Native host HWND zaman aşımı.")), 5000);
  host.once("error", reject);
  host.stdout.on("data", (chunk) => {
    output += chunk.toString();
    const match = output.match(/HWND=(\d+)/);
    if (!match) return;
    clearTimeout(timeout);
    resolve(match[1]);
  });
});

const mpvArguments = [
  "--no-config",
  "--vo=gpu-next",
  ...(gpuMode === "opengl"
    ? ["--gpu-api=opengl", "--gpu-context=win"]
    : ["--gpu-api=d3d11", "--gpu-context=d3d11"]),
  "--hwdec=auto-safe",
  `--wid=${hostHandle}`,
  "--fullscreen=no",
  "--force-window=immediate",
  "--show-in-taskbar=no",
  "--media-controls=no",
  "--taskbar-progress=no",
  "--mute=yes",
  "--start=600",
  ...(subtitlePath && fs.existsSync(subtitlePath) ? [`--sub-file=${subtitlePath}`] : []),
  mediaPath
];
const mpv = spawn(mpvPath, mpvArguments, {
  windowsHide: false,
  stdio: "ignore"
});

if (outputPath) {
  fs.writeFileSync(`${outputPath}.ready`, `${JSON.stringify({
    hostHandle,
    hostPid: host.pid,
    mpvPid: mpv.pid
  }, null, 2)}\n`, "utf8");
}

await new Promise((resolve) => setTimeout(resolve, holdMilliseconds));
mpv.kill();
host.stdin.write("close\n");
host.stdin.end();

await Promise.all([
  new Promise((resolve) => mpv.once("close", resolve)),
  new Promise((resolve) => host.once("close", resolve))
]);

const report = { ok: true, hostHandle, hostPid: host.pid, mpvPid: mpv.pid };
if (outputPath) {
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}
console.log(JSON.stringify(report));
