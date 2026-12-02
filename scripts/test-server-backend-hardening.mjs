import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sali-server-hardening-"));
const packageJson = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
process.env.NODE_ENV = "production";
process.env.PORT = "0";
process.env.HOST = "127.0.0.1";
process.env.SALI_RUNTIME_ROOT = runtimeRoot;
process.env.SALI_CACHE_ROOT = path.join(runtimeRoot, "cache");
process.env.LOCAL_LIBRARY_ENABLED = "0";

const server = await import(`../server.mjs?backend-hardening-test=${Date.now()}`);

try {
  assert.equal(
    server.canonicalizeRequestPath("//API//REAL-DEBRID/Search///"),
    "/api/real-debrid/search",
    "auth paths must be case/slash canonicalized"
  );

  const metadata = new Map([
    ["embedded.apk", { path: "embedded.apk", versionCode: 44, versionName: "0.20.9", mtimeMs: 300 }],
    ["current.apk", { path: "current.apk", versionCode: 46, versionName: "0.21.1", mtimeMs: 100 }],
    ["newer-mtime-old-code.apk", { path: "newer-mtime-old-code.apk", versionCode: 45, versionName: "0.21.0", mtimeMs: 999 }]
  ]);
  const selected = server.selectNewestAndroidApkCandidate(
    [...metadata.keys()],
    (candidate) => metadata.get(candidate)
  );
  assert.equal(selected.path, "current.apk", "versionCode must outrank candidate folder order and mtime");

  const actualApk = server.resolveAndroidDebugApk();
  assert.ok(actualApk?.path && fs.existsSync(actualApk.path), "a valid Android APK must be selected");
  assert.equal(actualApk.versionCode, packageJson.saliCinema.androidVersionCode);
  assert.equal(actualApk.versionName, packageJson.saliCinema.androidVersion);

  console.log(`Backend hardening checks passed; APK ${actualApk.versionName} (${actualApk.versionCode}).`);
} finally {
  await new Promise((resolve) => server.httpServer.close(resolve));
  fs.rmSync(runtimeRoot, { recursive: true, force: true });
}
