import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { MediaBridgeController } = require("../desktop/media-bridge.cjs");
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-media-supervisor-test-"));
const previousBridgeRoot = process.env.SALI_MEDIA_BRIDGE_ROOT;
try {
  process.env.SALI_MEDIA_BRIDGE_ROOT = temporaryRoot;
  const bridge = new MediaBridgeController({ runtimeRoot: temporaryRoot });
  bridge.writeMediaSupervisorFiles({
    zurgPath: "C:\\Media\\zurg.exe",
    rclonePath: "C:\\Media\\rclone.exe",
    zurgArguments: ["--config", bridge.configRoot],
    rcloneArguments: ["mount", "zurg:", "Z:", "--config", bridge.configRoot]
  });
  const script = fs.readFileSync(bridge.mediaSupervisorScriptPath, "utf8");
  assert.match(script, /Stop-RcloneIfZurgUnavailable/);
  assert.match(script, /\/vfs\/stats/);
  const escapedPath = bridge.mediaSupervisorScriptPath.replaceAll("'", "''");
  const parsed = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
    `$tokens=$null; $parseErrors=$null; [System.Management.Automation.Language.Parser]::ParseFile('${escapedPath}',[ref]$tokens,[ref]$parseErrors) | Out-Null; if ($parseErrors.Count -gt 0) { $parseErrors | ForEach-Object { Write-Error $_ }; exit 1 }`
  ], { windowsHide: true, encoding: "utf8", timeout: 10_000 });
  assert.equal(parsed.status, 0, parsed.stderr || parsed.stdout);
  console.log(JSON.stringify({ ok: true, supervisorSyntax: "valid", rcloneFallback: true }));
} finally {
  if (previousBridgeRoot === undefined) delete process.env.SALI_MEDIA_BRIDGE_ROOT;
  else process.env.SALI_MEDIA_BRIDGE_ROOT = previousBridgeRoot;
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
