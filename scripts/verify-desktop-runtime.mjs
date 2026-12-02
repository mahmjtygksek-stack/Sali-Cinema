import fs from "node:fs";
import path from "node:path";

const ffmpegModule = await import("ffmpeg-static");
const ffprobeModule = await import("ffprobe-static");

const binaries = [
  {
    name: "FFmpeg",
    filePath: String(ffmpegModule.default || ""),
    minimumBytes: 8 * 1024 * 1024
  },
  {
    name: "FFprobe",
    filePath: String(ffprobeModule.default?.path || ffprobeModule.default || ""),
    minimumBytes: 1 * 1024 * 1024
  }
];

for (const binary of binaries) {
  const resolvedPath = path.resolve(binary.filePath);
  let stat = null;
  try {
    stat = fs.statSync(resolvedPath);
  } catch {}
  if (!stat?.isFile() || stat.size < binary.minimumBytes) {
    throw new Error(`${binary.name} çalışma dosyası eksik veya geçersiz: ${resolvedPath}`);
  }
  console.log(`${binary.name} hazır: ${resolvedPath} (${Math.round(stat.size / 1024 / 1024)} MB)`);
}
