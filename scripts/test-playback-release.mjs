import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tests = [
  "test-native-seek-recovery.mjs",
  "test-stream-cache-regressions.mjs",
  "test-playback-release-contract.mjs",
  "test-playback-long-seek.mjs",
  "test-playback-quality.mjs"
];

for (const test of tests) {
  const result = spawnSync(process.execPath, [path.join(root, "scripts", test)], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    windowsHide: true,
    shell: false,
    timeout: 15 * 60 * 1000
  });
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.error || result.status !== 0) {
    throw result.error || new Error(`${test} kalite kapısı başarısız (${result.status}).`);
  }
}
