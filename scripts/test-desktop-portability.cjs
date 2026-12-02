// Offline Windows fixtures; no real environment, disks, services or media run.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const ts = require("typescript");

const projectRoot = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(projectRoot, "desktop", "media-bridge.cjs"), "utf8");
const mainSource = fs.readFileSync(path.join(projectRoot, "desktop", "main.cjs"), "utf8");
const mainTree = ts.createSourceFile("main.cjs", mainSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const mainFunctions = new Map();
for (const statement of mainTree.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    if (ts.isIdentifier(declaration.name) && declaration.initializer) {
      mainFunctions.set(declaration.name.text, declaration.initializer.getText(mainTree));
    }
  }
}
assert.equal(mainTree.parseDiagnostics.length, 0);

const runtimeRoot = "C:\\Users\\Clean\\AppData\\Roaming\\sali-cinema";
const resourcesPath = "C:\\Users\\Clean\\AppData\\Local\\Programs\\Sali Cinema\\resources";
const bundledMpv = path.win32.join(resourcesPath, "tools", "mpv", "mpv.exe");
const installedMpv = "C:\\Program Files\\MPV Player\\mpv.exe";
const explicitMpv = "E:\\Media tools\\mpv.exe";
const legacyRoot = "D:\\SaliCinema";
let passed = 0;
const test = async (name, run) => { await run(); passed++; console.log("PASS " + name); };

function fixture({ env = {}, existing = [], resources = resourcesPath } = {}) {
  const processFixture = { env: { ...env }, platform: "win32", resourcesPath: resources, pid: 42 };
  const existingPaths = new Set(existing);
  const writes = [];
  const spawns = [];
  const fakeFs = {
    existsSync: candidate => existingPaths.has(candidate),
    mkdirSync: directory => writes.push(directory),
    writeFileSync: (file, content) => writes.push({ file, content }),
    createWriteStream: () => ({ write() {}, end() {} })
  };
  const forbidden = () => { throw new Error("Unexpected process, network or timer in offline fixture"); };
  const context = vm.createContext({
    module: { exports: {} }, process: processFixture, console, Buffer, URL,
    require: name => {
      if (name === "node:fs") return fakeFs;
      if (name === "node:path") return path.win32;
      if (name === "node:os") return { homedir: () => "C:\\Users\\Clean" };
      if (name === "node:net") return { createConnection: forbidden };
      if (name === "node:child_process") return {
        spawnSync: forbidden,
        spawn: (executable, args, options) => {
          spawns.push({ executable, args, options });
          const child = new EventEmitter();
          child.exitCode = null;
          setImmediate(() => { child.exitCode = 0; child.emit("close", 0); });
          return child;
        }
      };
      if (name === "node:crypto") return require(name);
      throw new Error("Unexpected module: " + name);
    },
    setTimeout: forbidden, clearTimeout: forbidden, setInterval: forbidden, clearInterval: forbidden,
    fetch: forbidden
  });
  vm.runInContext(source + "\nmodule.exports.findMpvExecutable = findMpvExecutable;", context);
  return { ...context.module.exports, context, process: processFixture, fs: fakeFs, writes, spawns };
}

function mainFixture(options) {
  const result = fixture(options);
  Object.assign(result.context, {
    fs: result.fs,
    path: path.win32,
    app: { isPackaged: true },
    restrictUserOnlyFile() {},
    dotenv: { config() {} }
  });
  vm.runInContext(
    "globalThis.configure = " + mainFunctions.get("configureBundledMediaTools") + ";\n"
    + "globalThis.loadEnvironment = " + mainFunctions.get("loadDesktopEnvironment") + ";",
    result.context
  );
  return result;
}

(async () => {
  await test("fresh PC uses userData media-bridge without creating D drive paths", () => {
    const f = fixture({ existing: [bundledMpv] });
    const bridge = new f.MediaBridgeController({ runtimeRoot });
    assert.equal(bridge.bridgeRoot, path.win32.join(runtimeRoot, "media-bridge"));
    assert.equal(bridge.cacheRoot, path.win32.join(runtimeRoot, "media-bridge", "cache", "rclone-vfs"));
    assert.equal(bridge.getState().nativePlayerReady, true);
    assert.equal(f.writes.length, 0);
  });
  await test("existing legacy root and caches stay in place", () => {
    const f = fixture({ existing: [legacyRoot] });
    const bridge = new f.MediaBridgeController({ runtimeRoot });
    assert.equal(bridge.bridgeRoot, legacyRoot);
    assert.equal(bridge.watchLaterRoot, path.win32.join(legacyRoot, "player", "watch-later"));
    assert.equal(f.writes.length, 0);
  });
  await test("explicit root overrides both legacy and fresh defaults", () => {
    const explicitRoot = "E:\\Cinema Storage";
    const f = fixture({ env: { SALI_MEDIA_BRIDGE_ROOT: explicitRoot }, existing: [legacyRoot] });
    assert.equal(new f.MediaBridgeController({ runtimeRoot }).bridgeRoot, explicitRoot);
    assert.equal(f.writes.length, 0);
  });
  await test("constructor without runtime argument has user profile fallback", () => {
    const f = fixture({ env: { APPDATA: "C:\\Users\\Clean\\AppData\\Roaming" } });
    assert.equal(new f.MediaBridgeController().bridgeRoot, path.win32.join(runtimeRoot, "media-bridge"));
    f.process.env.SALI_RUNTIME_ROOT = "E:\\Portable Profile";
    assert.equal(new f.MediaBridgeController().bridgeRoot, "E:\\Portable Profile\\media-bridge");
  });
  await test("explicit MPV remains highest priority", () => {
    const f = fixture({ env: { MPV_PATH: explicitMpv }, existing: [explicitMpv, bundledMpv, installedMpv] });
    assert.equal(f.findMpvExecutable(), explicitMpv);
  });
  await test("packaged MPV works without external installation", () => {
    const f = fixture({ existing: [bundledMpv] });
    assert.equal(f.findMpvExecutable(), bundledMpv);
  });
  await test("external MPV remains fallback when bundle is absent", () => {
    const f = fixture({ existing: [installedMpv] });
    assert.equal(f.findMpvExecutable(), installedMpv);
  });
  await test("missing MPV reports unavailable without launching anything", () => {
    const f = fixture();
    assert.equal(f.findMpvExecutable(), "");
    assert.equal(new f.MediaBridgeController({ runtimeRoot }).getState().nativePlayerReady, false);
    assert.equal(f.spawns.length, 0);
  });
  await test("non-Electron helper does not invent a relative bundle path", () => {
    const f = fixture({ resources: "", existing: ["tools\\mpv\\mpv.exe", installedMpv] });
    assert.equal(f.findMpvExecutable(), installedMpv);
  });
  await test("main configures packaged MPV before backend media use", async () => {
    const f = mainFixture({ env: { FFMPEG_PATH: "ffmpeg", FFPROBE_PATH: "ffprobe" }, existing: [bundledMpv] });
    await f.context.configure();
    assert.equal(f.process.env.MPV_PATH, bundledMpv);
    assert.equal(f.process.env.FFMPEG_PATH, "ffmpeg");
    assert.equal(f.process.env.FFPROBE_PATH, "ffprobe");
  });
  await test("desktop.env MPV override survives bundled configuration", async () => {
    const f = mainFixture({ env: { FFMPEG_PATH: "ffmpeg", FFPROBE_PATH: "ffprobe" }, existing: [bundledMpv] });
    f.context.dotenv.config = () => { f.process.env.MPV_PATH = explicitMpv; };
    f.context.loadEnvironment(runtimeRoot);
    await f.context.configure();
    assert.equal(f.process.env.MPV_PATH, explicitMpv);
    const backend = mainFunctions.get("startBackend");
    assert(backend.indexOf("loadDesktopEnvironment(runtimeRoot)") < backend.indexOf("await configureBundledMediaTools()"));
    assert(backend.indexOf("await configureBundledMediaTools()") < backend.indexOf("new MediaBridgeController("));
  });
  await test("absent bundle leaves legacy external detection available", async () => {
    const f = mainFixture({ env: { FFMPEG_PATH: "ffmpeg", FFPROBE_PATH: "ffprobe" }, existing: [installedMpv] });
    await f.context.configure();
    assert.equal(f.process.env.MPV_PATH, undefined);
    assert.equal(f.findMpvExecutable(), installedMpv);
  });
  await test("direct native playback spawns packaged MPV from bundled directory", async () => {
    const f = fixture({ existing: [bundledMpv] });
    const bridge = new f.MediaBridgeController({ runtimeRoot });
    bridge.stopNativePlayer = async () => {};
    bridge.startNativeHealthController = () => {};
    bridge.stopNativeHealthController = () => {};
    bridge.readConfiguredToken = () => "";
    bridge.writeConfiguration = () => ({
      inputConfigPath: path.win32.join(bridge.configRoot, "mpv-input.conf"),
      mpvConfigPath: path.win32.join(bridge.configRoot, "mpv.conf")
    });
    const result = await bridge.playNative({ sourcePath: "https://media.example.invalid/sample.mkv", parentWindowHandle: "1234" });
    assert.equal(result.ok, true);
    assert.equal(f.spawns.length, 1);
    assert.equal(f.spawns[0].executable, bundledMpv);
    assert.equal(f.spawns[0].options.cwd, path.win32.dirname(bundledMpv));
    assert(f.spawns[0].args.includes("https://media.example.invalid/sample.mkv"));
    assert(f.writes.every(entry => typeof entry === "string" && entry.startsWith(runtimeRoot)));
  });
  console.log(`Desktop portability: ${passed} offline checks passed.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
