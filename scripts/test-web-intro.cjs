const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const playerText = fs.readFileSync(path.join(root, "src/components/EmbyPlayer.tsx"), "utf8");
const serviceText = fs.readFileSync(path.join(root, "src/services/introDetection.ts"), "utf8");
let passed = 0;
const check = (label, action) => { action(); passed += 1; };
const compilerOptions = {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  jsx: ts.JsxEmit.React, esModuleInterop: true
};
const serviceExports = {};
vm.runInNewContext(ts.transpileModule(serviceText, { compilerOptions }).outputText, { exports: serviceExports });
const { getEpisodeIntroContextKey, normalizeEpisodeIntroResponse, isEpisodeIntroVisible } = serviceExports;
const source = {
  src: "/api/real-debrid/stream/session-a", title: "Test episode", type: "show", tmdbId: 1668,
  seasonNumber: 0, episodeNumber: 1, filename: "episode.mkv", filesize: 12345, runtimeSeconds: 1400
};
const ready = (overrides = {}) => ({
  status: "ready", sessionId: "session-a", sourceKey: "a".repeat(64),
  intro: { start: 40, end: 92, source: "chapter", confidence: 0.99 }, ...overrides
});
check("S00E01 is eligible", () => assert.ok(getEpisodeIntroContextKey(source, "session-a")));
for (const invalid of [
  { type: "movie" }, { type: undefined }, { tmdbId: 0 }, { tmdbId: NaN },
  { seasonNumber: -1 }, { seasonNumber: 0.5 }, { seasonNumber: undefined },
  { episodeNumber: 0 }, { episodeNumber: 1.5 }, { episodeNumber: undefined }
]) check("invalid context is ineligible", () => assert.equal(getEpisodeIntroContextKey({ ...source, ...invalid }, "session-a"), ""));
check("no session is ineligible", () => assert.equal(getEpisodeIntroContextKey(source, ""), ""));
for (const changed of [{ src: "other" }, { filename: "other.mkv" }, { filesize: 456 }, { episodeNumber: 2 }]) {
  check("source changes own a new response", () => assert.notEqual(getEpisodeIntroContextKey({ ...source, ...changed }, "session-a"), getEpisodeIntroContextKey(source, "session-a")));
}
check("ready named chapter accepted", () => assert.equal(normalizeEpisodeIntroResponse(ready(), "session-a").intro.end, 92));
check("ready fingerprint accepted", () => assert.equal(normalizeEpisodeIntroResponse(ready({ intro: { ...ready().intro, source: "audio-fingerprint", confidence: 0.92 } }), "session-a").intro.source, "audio-fingerprint"));
for (const malformed of [
  null, {}, ready({ status: "pending" }), ready({ status: "unavailable" }), ready({ sessionId: "other" }),
  ready({ sourceKey: "" }), ready({ sourceKey: null }), ready({ sourceKey: " ", intro: null }),
  ready({ sourceKey: "opaque-unversioned-source" }), ready({ sourceKey: "z".repeat(64) }),
  ...[
    { start: "40" }, { start: NaN }, { start: -1 }, { start: 601, end: 650 },
    { end: Infinity }, { end: 39 }, { end: 45 }, { end: 221 },
    { start: 590, end: 620 },
    { confidence: NaN }, { confidence: 0.89 }, { confidence: 1.01 },
    { source: "subtitle-gap" }, { source: "media-chapter" }
  ].map(intro => ready({ intro: { ...ready().intro, ...intro } }))
]) check("malformed/untrusted response rejected", () => assert.equal(normalizeEpisodeIntroResponse(malformed, "session-a"), null));
for (const [time, expected] of [[39.99, false], [40, true], [91.99, true], [92, false], [102, false], [70, true], [NaN, false]]) {
  check("exact intro bounds and rewind", () => assert.equal(isEpisodeIntroVisible(ready().intro, time, 1400), expected));
}
for (const duration of [0, undefined, NaN, Infinity, 300]) {
  check("unknown/short duration fails closed", () => assert.equal(isEpisodeIntroVisible(ready().intro, 70, duration), false));
}
check("intro end at one-quarter accepted", () => assert.equal(isEpisodeIntroVisible(ready().intro, 70, 368), true));

// Evaluate the actual component with named hook slots. Only the intro and
// keyboard effects run: playback/media fetches and browser/E2E are excluded.
const instrumentHooks = context => {
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isCallExpression(node.initializer)
      && ts.isIdentifier(node.initializer.expression)) {
      const hook = node.initializer.expression.text;
      const name = hook === "useState" && ts.isArrayBindingPattern(node.name)
        ? node.name.elements[0].name.getText()
        : hook === "useRef" && ts.isIdentifier(node.name) ? node.name.text : "";
      if (name) {
        return ts.factory.updateVariableDeclaration(node, node.name, node.exclamationToken, node.type,
          ts.factory.createCallExpression(ts.factory.createIdentifier(hook === "useState" ? "__namedUseState" : "__namedUseRef"), undefined,
            [ts.factory.createStringLiteral(name), ...node.initializer.arguments]));
      }
    }
    return ts.visitEachChild(node, visit, context);
  };
  return node => ts.visitNode(node, visit);
};
const compiled = ts.transpileModule(playerText.replaceAll("import.meta.env", "({})"), {
  fileName: "EmbyPlayer.tsx", compilerOptions, reportDiagnostics: true,
  transformers: { before: [instrumentHooks] }
});
check("actual player parses", () => assert.equal(compiled.diagnostics.length, 0));
class Element {
  constructor(kind = "plain") { this.kind = kind; this.isContentEditable = kind === "editable"; }
  closest(selector) {
    if (selector.includes("data-sali-skip-intro")) return this.kind === "skip" ? this : null;
    return ["input", "editable"].includes(this.kind) ? this : null;
  }
}
class Input extends Element { constructor(type = "text") { super("input"); this.type = type; } }
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const harness = () => {
  const state = new Map(), refs = new Map(), timers = new Map(), listeners = new Map(), requests = [];
  let effects = [], timerSerial = 0, elapsed = 0;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useEffect: callback => effects.push(callback), useMemo: callback => callback(), useCallback: callback => callback
  };
  const globals = {
    exports: {}, URL, URLSearchParams, AbortController, HTMLElement: Element, HTMLInputElement: Input,
    HTMLMediaElement: { HAVE_FUTURE_DATA: 3 }, console, performance: { now: () => elapsed },
    navigator: {}, document: {},
    __namedUseState: (name, initial) => {
      if (!state.has(name)) state.set(name, typeof initial === "function" ? initial() : initial);
      return [state.get(name), value => state.set(name, typeof value === "function" ? value(state.get(name)) : value)];
    },
    __namedUseRef: (name, initial) => {
      if (!refs.has(name)) refs.set(name, { current: initial });
      return refs.get(name);
    },
    window: {
      location: { href: "http://localhost/" },
      setTimeout: (callback, ms) => { const id = ++timerSerial; timers.set(id, { callback, at: elapsed + ms }); return id; },
      clearTimeout: id => timers.delete(id),
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: name => listeners.delete(name),
      localStorage: { getItem: () => { throw new Error("legacy intro cache read"); }, setItem: () => { throw new Error("legacy intro cache write"); } }
    },
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
    require: name => {
      if (name === "react") return { __esModule: true, default: react, ...react };
      if (name === "motion/react") return { AnimatePresence: "AnimatePresence", motion: new Proxy({}, { get: (_, name) => `motion.${name}` }) };
      if (name === "lucide-react") return new Proxy({}, { get: (_, name) => `icon.${name}` });
      if (name.endsWith("introDetection")) return serviceExports;
      if (name.endsWith("livingInfo")) return { getCachedSeasonEpisodes: () => null };
      return new Proxy({}, { get: () => () => null });
    }
  };
  vm.runInNewContext(`${compiled.outputText}\nexports.browser = BrowserEmbyPlayer; exports.native = NativePlayerLaunch;`, globals);
  const render = (props = source, native = false) => {
    effects = [];
    return (native ? globals.exports.native : globals.exports.browser)({ source: props, onClose: () => {}, sessionId: "session-a" });
  };
  const effect = needle => {
    const callback = effects.find(value => value.toString().includes(needle));
    assert.ok(callback, `missing actual effect: ${needle}`);
    return callback();
  };
  const advance = async ms => {
    elapsed += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= elapsed) { timers.delete(id); timer.callback(); }
    await flush();
  };
  const resolve = async (index, payload, ok = true) => { requests[index].resolve({ ok, json: async () => payload }); await flush(); };
  return { state, refs, requests, timers, listeners, render, effect, advance, resolve, globals };
};
const skipButton = tree => {
  if (!tree || typeof tree !== "object") return null;
  if (tree.props?.["data-sali-skip-intro"] === "true") return tree;
  for (const child of (Array.isArray(tree) ? tree : tree.children || [])) {
    const found = skipButton(child); if (found) return found;
  }
  return null;
};
const event = (key, target = new Element(), extra = {}) => {
  const value = { key, target, prevented: false, stopped: false, ...extra };
  value.preventDefault = () => { value.prevented = true; };
  value.stopPropagation = value.stopImmediatePropagation = () => { value.stopped = true; };
  return value;
};

(async () => {
  const h = harness();
  h.render();
  const cleanup = h.effect("/api/real-debrid/intro/");
  check("eligible mount requests cache immediately", () => assert.equal(h.requests[0].url, "/api/real-debrid/intro/session-a"));
  check("fetch bypasses HTTP cache", () => assert.equal(h.requests[0].options.cache, "no-store"));
  await h.advance(3000);
  check("requests never overlap", () => assert.equal(h.requests.length, 1));
  await h.resolve(0, ready());
  h.state.set("currentTime", 70);
  check("catalog runtime alone cannot validate intro", () => assert.equal(skipButton(h.render()), null));
  h.state.set("probedDuration", 1400);
  let button = skipButton(h.render());
  check("actual S00E01 component renders Skip", () => assert.ok(button));
  check("existing appearance retained", () => assert.ok(button.props.className.includes("absolute bottom-28 right-5 z-30")));
  check("existing motion retained", () => assert.equal(button.props.transition.duration, 0.2));
  h.state.set("probedDuration", 300);
  check("shorter duration immediately revalidates evidence", () => assert.equal(skipButton(h.render()), null));
  h.state.set("probedDuration", 1400);
  check("exact duration restoration revalidates evidence", () => assert.ok(skipButton(h.render())));
  h.state.set("probedDuration", 0);
  h.state.set("mediaInfo", { media: { format: { names: ["matroska"], durationSeconds: 1400 }, video: null, audio: [], subtitles: [], chapters: [] } });
  check("existing media-info duration validates intro", () => assert.ok(skipButton(h.render())));
  h.state.set("mediaInfo", null); h.state.set("probedDuration", 1400);
  check("source switch hides old ready state before effects", () => assert.equal(skipButton(h.render({ ...source, filename: "another-release.mkv" })), null));
  for (const time of [39, 92, 500]) {
    h.state.set("currentTime", time);
    check("actual component hides before/at/after intro", () => assert.equal(skipButton(h.render()), null));
  }
  h.state.set("currentTime", 70);
  check("actual component reappears after rewind", () => assert.ok(skipButton(h.render())));
  for (const menu of ["subtitleMenuOpen", "audioMenuOpen", "settingsMenuOpen", "playbackInfoOpen"]) {
    h.state.set(menu, true);
    check("menus suppress Skip", () => assert.equal(skipButton(h.render()), null));
    h.state.set(menu, false);
  }
  const video = { currentTime: 70, duration: 1400, paused: false, readyState: 4, play: async () => {}, pause: () => {} };
  h.refs.get("videoRef").current = video;
  h.state.set("currentSrc", source.src);
  button = skipButton(h.render());
  button.props.onClick();
  check("Skip uses exact backend end", () => assert.equal(video.currentTime, 92));
  h.state.set("currentTime", 92);
  check("Skip disappears at seek destination", () => assert.equal(skipButton(h.render()), null));
  h.state.set("currentTime", 65);
  check("no permanent skipped latch", () => assert.ok(skipButton(h.render())));

  h.render(); h.effect("handleKeyDown");
  for (const key of ["Enter", " "]) {
    const press = event(key, new Element("skip")); h.listeners.get("keydown")(press);
    check("focused Skip retains native keyboard activation", () => assert.equal(press.prevented, false));
  }
  const ordinaryEnter = event("Enter"); h.listeners.get("keydown")(ordinaryEnter);
  check("playback Enter remains handled", () => assert.equal(ordinaryEnter.prevented, true));
  for (const press of [event("s", new Input()), event("s", new Element("editable")), event("s", new Element(), { ctrlKey: true }), event("s", new Element(), { altKey: true }), event("s", new Element(), { metaKey: true })]) {
    h.listeners.get("keydown")(press);
    check("subtitle S respects input/modifiers", () => assert.equal(press.prevented, false));
  }
  for (const menu of ["subtitleMenuOpen", "audioMenuOpen", "settingsMenuOpen", "playbackInfoOpen"]) {
    h.state.set(menu, true); h.render(); h.effect("handleKeyDown");
    const press = event("s"); h.listeners.get("keydown")(press);
    check("subtitle S respects menus", () => assert.equal(press.prevented, false));
    h.state.set(menu, false);
  }
  h.render(); h.effect("handleKeyDown");
  const ordinaryS = event("s"); h.listeners.get("keydown")(ordinaryS);
  check("existing subtitle S retained", () => assert.equal(ordinaryS.prevented, true));

  h.state.set("isPlaying", true); h.state.set("currentTime", 1100); h.render();
  await h.advance(10000);
  check("heartbeat continues long after intro", () => assert.equal(h.requests.length, 2));
  await h.resolve(1, ready({ status: "pending", sourceKey: null, intro: null }));
  check("pending revokes prior evidence", () => assert.equal(skipButton(h.render()), null));
  await h.advance(10000);
  check("playing heartbeat keeps polling", () => assert.equal(h.requests.length, 3));
  await h.resolve(2, ready({ sourceKey: "b".repeat(64), intro: { ...ready().intro, start: 1100, end: 1150 } }));
  check("malformed backend start rejected", () => assert.equal(skipButton(h.render()), null));
  h.state.set("isPlaying", false); h.render();
  await h.advance(10000);
  check("paused player sends no heartbeat", () => assert.equal(h.requests.length, 3));
  cleanup();
  check("unmount clears poll timer", () => assert.equal(h.timers.size, 0));

  const stale = harness(); stale.render();
  const stopOld = stale.effect("/api/real-debrid/intro/");
  stale.render({ ...source, episodeNumber: 2, src: "/api/real-debrid/stream/session-b" });
  await stale.resolve(0, ready());
  check("render-time source owner rejects late response", () => assert.equal(stale.state.get("episodeIntroState"), null));
  stopOld();
  check("stale request leaves no heartbeat", () => assert.equal(stale.timers.size, 0));
  const stopNew = stale.effect("/api/real-debrid/intro/");
  stopNew();
  check("source cleanup aborts in-flight request", () => assert.equal(stale.requests[1].options.signal.aborted, true));
  check("source cleanup clears request timeout", () => assert.equal(stale.timers.size, 0));
  await stale.resolve(1, ready({ sessionId: "session-b" }));
  check("late aborted response cannot update state", () => assert.equal(stale.state.get("episodeIntroState"), null));

  const timed = harness(); timed.render(); const stopTimed = timed.effect("/api/real-debrid/intro/");
  await timed.advance(4000);
  check("request timeout aborts within four seconds", () => assert.equal(timed.requests[0].options.signal.aborted, true));
  timed.requests[0].reject(new Error("aborted")); await flush();
  check("timeout fails silently and clears evidence", () => assert.equal(timed.state.get("episodeIntroState"), null));
  stopTimed();
  const expired = harness(); expired.render(); const stopExpired = expired.effect("/api/real-debrid/intro/");
  await expired.resolve(0, ready());
  expired.state.set("isPlaying", true); expired.render();
  await expired.advance(10000); await expired.advance(4000);
  check("heartbeat timeout immediately revokes old evidence", () => assert.equal(expired.state.get("episodeIntroState"), null));
  await expired.resolve(1, ready());
  check("timed-out response cannot revive evidence", () => assert.equal(expired.state.get("episodeIntroState"), null));
  stopExpired();
  for (const props of [{ ...source, type: "movie" }, { ...source, tmdbId: undefined }, { ...source, src: "https://example.invalid/video" }]) {
    const invalid = harness(); invalid.render(props); invalid.effect("/api/real-debrid/intro/");
    check("ineligible component never requests intro", () => assert.equal(invalid.requests.length, 0));
    check("ineligible component never renders Skip", () => assert.equal(skipButton(invalid.render(props)), null));
  }
  const native = harness(); let nativeRequest;
  native.globals.window.saliDesktop = { playNative: async request => { nativeRequest = request; return { ok: true }; } };
  native.render(source, true); native.effect("desktop.playNative"); await flush();
  check("native launch never forwards old local intro cache", () => assert.equal(Object.hasOwn(nativeRequest, "introWindow"), false));
  check("native episode context preserved", () => assert.equal(nativeRequest.seasonNumber, 0));
  console.log(`Web intro: ${passed} targeted checks PASS`);
})().catch(error => { console.error(error); process.exitCode = 1; });
