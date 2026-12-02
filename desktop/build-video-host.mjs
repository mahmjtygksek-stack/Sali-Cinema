import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.join(desktopRoot, "native-video-host", "VideoHost.cs");
const outputPath = path.join(desktopRoot, "native-video-host", "SaliVideoHost.exe");
const compilerCandidates = [
  "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
  "C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe"
];
const compilerPath = compilerCandidates.find((candidate) => fs.existsSync(candidate));

if (!compilerPath) {
  throw new Error("Windows C# derleyicisi bulunamadı.");
}

const result = spawnSync(compilerPath, [
  "/nologo",
  "/target:winexe",
  "/platform:x64",
  "/optimize+",
  `/out:${outputPath}`,
  "/reference:System.dll",
  "/reference:System.Drawing.dll",
  "/reference:System.Windows.Forms.dll",
  sourcePath
], {
  cwd: desktopRoot,
  encoding: "utf8",
  windowsHide: true
});

if (result.status !== 0) {
  throw new Error(String(result.stderr || result.stdout || "Video host derlenemedi.").trim());
}

console.log(`Native video host ready: ${outputPath}`);
