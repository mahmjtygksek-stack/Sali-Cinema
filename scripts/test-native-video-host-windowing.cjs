const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../desktop/native-video-host/VideoHost.cs'), 'utf8');
const methodBody = (name) => {
  const signature = new RegExp('\\b' + name + '\\([^)]*\\)\\s*\\{').exec(source);
  assert.ok(signature, 'Missing native method: ' + name);
  const start = signature.index + signature[0].length;
  let depth = 1;
  for (let index = start; index < source.length; index++) {
    if (source[index] === '{') depth++;
    if (source[index] === '}' && --depth === 0) return source.slice(start, index);
  }
  assert.fail('Unclosed native method: ' + name);
};
const constants = Object.fromEntries([...source.matchAll(/private const (?:int|uint) (\w+) = (0x[\dA-Fa-f]+|\d+);/g)]
  .map((match) => [match[1], Number(match[2])]));
const asJavaScript = (body) => body
  .replace(/\b(?:bool|uint|int|string|Rectangle|IntPtr|NativeRectangle)\s+(\w+)\s*(?=[=;])/g, 'let $1 ')
  .replace(/IntPtr\.Zero/g, '0')
  .replace(/Bounds == targetBounds/g, 'sameBounds(Bounds, targetBounds)')
  .replace(/GetWindowRect\(overlayHandle, out overlayRectangle\)/g, '(overlayRectangle = GetWindowRect(overlayHandle))')
  .replace(/(\w+)\.ToString\("X", CultureInfo\.InvariantCulture\)/g, '$1.toString(16)')
  .replace(/(\w+)\.ToString\(CultureInfo\.InvariantCulture\)/g, 'String($1)')
  .replace(/DateTime\.UtcNow\.ToString\("o", CultureInfo\.InvariantCulture\)/g, '"fixture-time"');
const sameBounds = (left, right) => ['X', 'Y', 'Width', 'Height'].every((key) => left[key] === right[key]);
const rectangle = (X, Y, Width, Height) => ({ X, Y, Width, Height });
const main = 100;
const overlay = 101;
const nativeHost = 102;
const desktopApp = 200;
const monitorBounds = rectangle(0, 0, 1920, 1080);
const pipBounds = rectangle(1256, 680, 640, 360);

// Execute the real C# decision bodies with Win32 calls stubbed. No compiler,
// native helper, Electron process, player, or browser is launched.
const runTick = (overrides = {}) => {
  const state = {
    owner: main, overlay, foreground: overlay, foregroundRootOwner: main,
    ownerValid: true, ownerVisible: true, ownerIconic: false,
    overlayValid: true, overlayVisible: true, hostVisible: true,
    overlayDiagnosticPending: false, diagnosticFailureActive: false,
    handleCreated: true, disposed: false, currentBounds: monitorBounds,
    targetBounds: monitorBounds, ...overrides
  };
  const calls = [];
  let geometryReads = 0;
  let diagnosticReads = 0;
  const context = {
    ...constants, IsHandleCreated: state.handleCreated, IsDisposed: state.disposed,
    Handle: nativeHost, ownerHandle: state.owner, overlayHandle: state.overlay,
    Bounds: state.currentBounds, sameBounds,
    overlayDiagnosticPending: state.overlayDiagnosticPending,
    diagnosticFailureActive: state.diagnosticFailureActive,
    IsWindow: (handle) => handle === main ? state.ownerValid : state.overlayValid,
    IsWindowVisible: (handle) => handle === main ? state.ownerVisible
      : handle === overlay ? state.overlayVisible : state.hostVisible,
    IsIconic: () => state.ownerIconic,
    GetForegroundWindow: () => state.foreground,
    GetAncestor: (handle, flag) => {
      assert.equal(handle, state.foreground);
      assert.equal(flag, 3, 'Foreground group must include parent and owner chains.');
      return state.foregroundRootOwner;
    },
    ResolvePlaybackBounds: () => { geometryReads++; return state.targetBounds; },
    SetWindowPos: (...args) => { calls.push(args); return true; },
    DescribeWindow: () => { diagnosticReads++; return 'fixture-window'; },
    ReportWindowState: () => assert.equal(calls.length, 1)
  };
  vm.runInNewContext('(function () {' + asJavaScript(methodBody('MaintainLayerOrder')) + '})()', context);
  return { calls, geometryReads, diagnosticReads };
};
const hideFlags = 0x0001 | 0x0002 | 0x0004 | 0x0010 | 0x0200 | 0x0080;
let groups = 0;
const test = (name, verify) => { verify(); groups++; console.log('PASS ' + name); };

test('host creation and first show cannot activate and retain the main owner', () => {
  assert.equal(constants.WsExNoActivate, 0x08000000);
  assert.equal(constants.WsExToolWindow, 0x00000080);
  assert.match(source, /parameters\.ExStyle \|= WsExToolWindow \| WsExNoActivate;/);
  assert.match(source, /protected override bool ShowWithoutActivation\s*\{\s*get\s*\{\s*return true;/);
  assert.doesNotMatch(source, /\b(?:BringToFront|Activate|SetForegroundWindow|SetParent)\s*\(/);
  const creation = methodBody('CreateHandle');
  assert.match(creation, /SetWindowLongPtr64\(Handle, GwlHwndParent, ownerHandle\)/);
  assert.match(creation, /SetWindowLong32\(Handle, GwlHwndParent, ownerHandle\.ToInt32\(\)\)/);
  assert.ok(creation.indexOf('base.CreateHandle();') < creation.indexOf('SetWindowLongPtr64('),
    'Native owner must be assigned after Form has finished replacing its hidden taskbar owner.');
  assert.ok(creation.indexOf('GetWindow(Handle, GwOwner) != ownerHandle') < creation.indexOf('Console.Out.WriteLine('),
    'Readiness must verify actual native ownership before emitting HWND.');
  assert.doesNotMatch(source, /protected override void OnHandleCreated/);
  assert.match(methodBody('OnShown'), /MaintainLayerOrder\(\)/);
});

test('hidden, minimized, missing and invalid owners or overlays hide without z-order changes', () => {
  for (const state of [
    { owner: 0 }, { ownerValid: false }, { ownerVisible: false }, { ownerIconic: true },
    { overlay: 0 }, { overlayValid: false }, { overlayVisible: false }
  ]) {
    const tick = runTick(state);
    assert.equal(tick.geometryReads, 0);
    assert.equal(tick.calls.length, 1);
    assert.deepEqual(tick.calls[0], [nativeHost, 0, 0, 0, 0, 0, hideFlags]);
  }
});

test('foreground main, overlay, and owned dialogs repair only video below the overlay', () => {
  for (const foreground of [main, overlay, 103]) {
    const tick = runTick({ foreground, foregroundRootOwner: main });
    assert.equal(tick.calls.length, 1);
    const [handle, after, , , , , flags] = tick.calls[0];
    assert.equal(handle, nativeHost);
    assert.equal(after, overlay);
    assert.equal(flags & 0x0004, 0);
    assert.ok(flags & 0x0010);
    assert.ok(flags & 0x0200);
    assert.equal(flags & 0x0040, 0, 'Visible host must not be re-shown on every tick.');
  }
});

test('focused overlay with a self root-owner and overlay-owned dialogs still repair native layering', () => {
  // Observed Win32 state: overlay GW_OWNER is main, but GA_ROOTOWNER returns
  // the overlay itself. Accept the known HWNDs and both owner roots explicitly.
  for (const [foreground, foregroundRootOwner] of [[overlay, overlay], [main, main], [103, overlay]]) {
    const tick = runTick({ foreground, foregroundRootOwner });
    assert.equal(tick.calls[0][1], overlay);
    assert.equal(tick.calls[0][6] & 0x0004, 0, 'Known playback windows must not leave the host behind the catalog.');
    assert.ok(tick.calls[0][6] & 0x0010);
    assert.ok(tick.calls[0][6] & 0x0200);
  }
});

test('other app, unrelated dialog and no foreground update PiP geometry without lifting the group', () => {
  for (const [foreground, foregroundRootOwner] of [[desktopApp, desktopApp], [201, desktopApp], [0, 0]]) {
    const tick = runTick({ foreground, foregroundRootOwner, targetBounds: pipBounds });
    assert.deepEqual(tick.calls[0], [nativeHost, 0, 1256, 680, 640, 360, 0x0004 | 0x0010 | 0x0200]);
  }
});

test('hidden to visible preserves native bounds and never activates or changes owner order', () => {
  for (const foregroundRootOwner of [main, desktopApp]) {
    const tick = runTick({ hostVisible: false, foreground: foregroundRootOwner === main ? overlay : desktopApp,
      foregroundRootOwner, targetBounds: pipBounds });
    const [handle, after, X, Y, Width, Height, flags] = tick.calls[0];
    assert.equal(handle, nativeHost);
    assert.equal(after, foregroundRootOwner === main ? overlay : 0);
    assert.deepEqual([X, Y, Width, Height], [1256, 680, 640, 360]);
    assert.ok(flags & 0x0040);
    assert.ok(flags & 0x0010);
    assert.ok(flags & 0x0200);
    assert.equal(Boolean(flags & 0x0004), foregroundRootOwner !== main);
  }
});

test('live overlay rectangles including negative monitor coordinates retain existing size validation', () => {
  const resolve = (overlayRectangle) => vm.runInNewContext(
    '(function () {' + asJavaScript(methodBody('ResolvePlaybackBounds')) + '})()',
    {
      Bounds: monitorBounds, overlayHandle: overlay,
      ResolveOwnerMonitorBounds: () => monitorBounds,
      IsWindow: () => true, GetWindowRect: () => overlayRectangle,
      Rectangle: function (X, Y, Width, Height) { Object.assign(this, rectangle(X, Y, Width, Height)); }
    }
  );
  for (const rect of [null, { Left: 0, Top: 0, Right: 63, Bottom: 360 }, { Left: 0, Top: 0, Right: 640, Bottom: 63 }]) {
    assert.ok(sameBounds(resolve(rect), monitorBounds));
  }
  assert.ok(sameBounds(resolve({ Left: -640, Top: -360, Right: 0, Bottom: 0 }), rectangle(-640, -360, 640, 360)));
  assert.ok(sameBounds(resolve({ Left: 0, Top: 0, Right: 64, Bottom: 64 }), rectangle(0, 0, 64, 64)));
  assert.match(source, /AutoScaleMode = AutoScaleMode\.None;/);
  assert.match(source, /SetProcessDPIAware\(\);/);
});

test('destroyed and not-yet-created hosts cannot make native calls; lifecycle protocol stays present', () => {
  for (const state of [{ handleCreated: false }, { disposed: true }]) assert.equal(runTick(state).calls.length, 0);
  assert.match(methodBody('CreateHandle'), /Console\.Out\.WriteLine\(\s*"HWND="/);
  assert.match(methodBody('CreateHandle'), /Console\.Out\.Flush\(\)/);
  assert.match(source, /ownerTimer\.Interval = 100;/);
  assert.match(source, /if \(ownerHandle != IntPtr\.Zero && !IsWindow\(ownerHandle\)\)\s*\{\s*form\.Close\(\);/);
  assert.match(source, /string\.Equals\(cleanLine, "close", StringComparison\.OrdinalIgnoreCase\)/);
  assert.match(source, /cleanLine\.StartsWith\("overlay ", StringComparison\.OrdinalIgnoreCase\)/);
  assert.match(source, /form\.SetOverlayHandle\(parsedOverlay\)/);
});

test('helper diagnostics use stderr, report only receipts, failures and recovery, and cap repeated failures', () => {
  const lines = [];
  let hostState = 'visible';
  let actualOwner = main;
  let diagnosticWindowReads = 0;
  const context = vm.createContext({
    ...constants, ownerHandle: main, overlayHandle: overlay, Handle: nativeHost,
    overlayDiagnosticPending: false, diagnosticFailureActive: false, lastDiagnosticState: '', diagnosticCount: 0,
    GetForegroundWindow: () => overlay, GetAncestor: () => main,
    GetWindow: () => { diagnosticWindowReads++; return actualOwner; },
    DescribeWindow: (handle) => handle === nativeHost ? hostState + ',owner=' + actualOwner : String(handle),
    FormatHandle: String,
    Console: { Error: { WriteLine: (line) => lines.push(line), Flush: () => {} } }
  });
  const report = (positioned = true, error = 0) => {
    Object.assign(context, { hostBefore: 'hidden', flags: 0x0210, positioned, error });
    vm.runInContext('(function () {' + asJavaScript(methodBody('ReportWindowState')) + '})()', context);
  };
  report();
  report();
  assert.equal(lines.length, 0, 'Healthy 100 ms ticks must stay quiet.');
  assert.equal(diagnosticWindowReads, 0, 'Healthy timer diagnostics must not query native ownership.');
  assert.equal(runTick().diagnosticReads, 0, 'Healthy timer must not collect verbose pre-state.');
  assert.equal(runTick({ overlayDiagnosticPending: true }).diagnosticReads, 1);
  assert.equal(runTick({ diagnosticFailureActive: true }).diagnosticReads, 1);
  context.overlayDiagnosticPending = true;
  report();
  assert.equal(lines.length, 1, 'An overlay receipt must be reported even with stable state.');
  assert.match(lines.at(-1), /stage=overlay-received/);
  hostState = 'hidden';
  report();
  assert.equal(lines.length, 1, 'Normal visibility changes need no product telemetry.');
  report(false, 1400);
  report(false, 1400);
  assert.equal(lines.length, 2, 'Repeated identical Win32 failure must stay quiet.');
  assert.match(lines.at(-1), /positioned=false error=1400/);
  report();
  assert.equal(lines.length, 3, 'Recovery must be reported.');
  actualOwner = 7931872;
  context.overlayDiagnosticPending = true;
  report();
  assert.equal(lines.length, 4, 'Unexpected hidden taskbar ownership must be reported even after successful SetWindowPos.');
  assert.match(lines.at(-1), /stage=overlay-received/);
  assert.equal(context.diagnosticFailureActive, true, 'Ownership mismatch must start bounded failure tracking.');
  for (let index = 0; index < 100; index++) { hostState = 'state-' + index; report(false, 1400); }
  assert.equal(lines.length, 64, 'Per-session output must be bounded.');
  assert.match(methodBody('ReportWindowState'), /Console\.Error\.WriteLine/);
  assert.doesNotMatch(methodBody('ReportWindowState'), /Console\.Out/);
  assert.match(methodBody('SetOverlayHandle'), /overlayDiagnosticPending = true/);
  assert.match(source, /DllImport\("user32\.dll", SetLastError = true\)\]\s*private static extern bool SetWindowPos/);
  assert.match(methodBody('MaintainLayerOrder'), /positioned \? 0 : Marshal\.GetLastWin32Error\(\)/);
  assert.match(methodBody('MaintainLayerOrder'), /hidden \? 0 : Marshal\.GetLastWin32Error\(\)/);
});

console.log(`${groups} native video host windowing groups passed`);
