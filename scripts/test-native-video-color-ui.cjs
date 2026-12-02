// Actual overlay functions/listeners against an offline DOM and deferred IPC.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const postcss = require('postcss');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'desktop/player-overlay.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'desktop/player-overlay.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'desktop/player-ice-glass.css'), 'utf8');
const tree = ts.createSourceFile('player-overlay.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const values = new Map(), listeners = new Map();
let sliderSetup;
const visit = node => {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
    values.set(node.name.text, node.initializer.getText(tree));
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const target = node.expression.expression.getText(tree), method = node.expression.name.text;
    if (method === 'addEventListener') {
      const key = target + ':' + node.arguments[0]?.text;
      listeners.set(key, [...(listeners.get(key) || []), node.arguments[1].getText(tree)]);
    }
    if (target === 'videoColorKeys' && method === 'forEach' && node.parent.kind === ts.SyntaxKind.ExpressionStatement)
      sliderSetup = node.getText(tree);
  }
  ts.forEachChild(node, visit);
};
visit(tree);
const plain = value => JSON.parse(JSON.stringify(value));
const neutral = () => ({ saturation: 0, hue: 0, brightness: 0, contrast: 0 });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
let groups = 0;
const test = async (name, run) => { await run(); groups++; console.log('PASS ' + name); };

function fixture(initial = {}) {
  const nodes = {}, timers = new Map(), calls = [], seeks = [];
  let nextTimer = 0;
  const document = { activeElement: null, getElementById: id => nodes[id] };
  class Element {
    constructor(id, tagName = 'div', classes = '') {
      this.id = id; this.tagName = tagName; this.disabled = false; this.hidden = false; this.value = '0';
      this.textContent = ''; this.attributes = {}; this.children = []; this.listeners = {};
      this.parentElement = null; this.properties = {}; this.bounds = { top: 320, left: 20, right: 380 };
      const names = new Set(classes.split(' '));
      this.classList = { contains: name => names.has(name), add: name => names.add(name),
        remove: name => names.delete(name), toggle: (name, on) => on ? names.add(name) : names.delete(name) };
      this.style = { setProperty: (key, value) => { this.properties[key] = value; } };
    }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
    dispatch(type, event = {}) { if (!event.target) event.target = this; for (const listener of this.listeners[type] || []) listener(event); }
    click() { if (!this.disabled) this.dispatch('click'); }
    focus() { if (!this.disabled) { document.activeElement = this; this.focusCount = (this.focusCount || 0) + 1; } }
    scrollIntoView() {}
    getBoundingClientRect() { return this.bounds; }
    matches(selector) {
      selector = selector.trim();
      if (selector.includes(':not(:disabled)') && this.disabled) return false;
      if (selector.includes(':not([hidden])') && this.hidden) return false;
      selector = selector.replace(':not(:disabled)', '').replace(':not([hidden])', '');
      if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
      if (selector.startsWith('[role=')) return selector.includes("'" + this.attributes.role + "'");
      return selector === this.tagName;
    }
    closest(selector) { for (let item = this; item; item = item.parentElement)
      if (selector.split(',').some(value => item.matches(value))) return item; return null; }
    querySelectorAll(selector) { return this.children.flatMap(item => [item, ...item.querySelectorAll(selector)])
      .filter(item => selector.split(',').some(value => item.matches(value))); }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    append(...children) { children.forEach(child => { child.parentElement = this; this.children.push(child); }); }
  }
  const node = (id, tag, classes) => nodes[id] = new Element(id, tag, classes);
  const body = node('body', 'body'); body.focus();
  const menuNames = ['video-color', 'audio', 'subtitle', 'source'];
  menuNames.forEach(name => {
    const anchor = node(name + '-anchor', 'div', 'track-menu-anchor');
    const button = node(name + '-button', 'button', 'utility-button');
    const menu = node(name + '-menu', 'div', 'track-menu'); menu.hidden = true;
    menu.setAttribute('role', ['video-color', 'source'].includes(name) ? 'dialog' : 'menu');
    anchor.append(button, menu);
  });
  for (const key of Object.keys(neutral())) {
    const slider = node('video-color-' + key, 'input', 'video-color-slider');
    nodes['video-color-menu'].append(slider);
    node('video-color-' + key + '-value', 'output');
  }
  nodes['video-color-menu'].append(node('video-color-reset-button', 'button', 'video-color-reset-button'));
  node('video-color-status'); node('skip-intro-button'); node('timeline-hover');
  const track = node('fixture-track', 'button', 'track-option'); nodes['audio-menu'].append(track);
  nodes['source-menu'].append(node('fixture-source-option', 'button'));
  let backend = { active: true, sessionId: 'session-one', mediaPath: 'fixture-path', videoColor: neutral(), ...initial };
  const context = vm.createContext({ document, Element, console, innerWidth: 800,
    polling: false, trackSelectionPending: false, subtitleImportButton: { disabled: false },
    subtitleDelayRevision: 0, subtitleDelayGeneration: 0, volumeRevision: 0, volumeTimer: 0,
    volumeWritePromise: null, pendingVolume: null, volumeEditing: false,
    openTrackMenuType: '', latestSnapshot: null, introSnapshot: null,
    clearTimeout: id => timers.delete(id),
    revealControls() {}, updateIntroButton() {}, updateSubtitleDelaySnapshot() {},
    renderTrackMenu() {}, showToast() {}, issueCommand() {}, changeWindowMode() {},
    queueRelativeSeek: value => seeks.push(value),
    window: { setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
      requestAnimationFrame: fn => fn() },
    api: { async command(action, value) { calls.push({ action, value: plain(value) });
      if (action === 'set-video-color') backend = { ...backend, videoColor: plain(value) };
      return { ok: true, videoColor: plain(backend.videoColor) };
    }, async getStatus() { return plain(backend); } }
  });
  for (const name of ['videoColorButton', 'videoColorMenu', 'videoColorResetButton', 'videoColorStatus',
    'videoColorKeys', 'videoColorSliders', 'videoColorOutputs', 'videoColorAcknowledged', 'videoColorTarget',
    'pendingVideoColor', 'videoColorTimer', 'videoColorWritePromise', 'videoColorWriteGeneration',
    'videoColorSessionKey', 'videoColorGeneration', 'videoColorRevision', 'videoColorEditing'])
    vm.runInContext(name + ' = (' + values.get(name) + ')', context);
  Object.assign(context, { audioButton: nodes['audio-button'], subtitleButton: nodes['subtitle-button'],
    sourceButton: nodes['source-button'], audioMenu: nodes['audio-menu'], subtitleMenu: nodes['subtitle-menu'],
    sourceMenu: nodes['source-menu'], skipIntroButton: nodes['skip-intro-button'], timelineHover: nodes['timeline-hover'] });
  for (const name of ['neutralVideoColor', 'getKnownVideoColor', 'getVideoColorSessionKey', 'canAdjustVideoColor',
    'updateVideoColorControls', 'updateVideoColorSnapshot', 'closeTrackMenus', 'positionTrackMenu',
    'toggleTrackMenu', 'flushVideoColor', 'queueVideoColor', 'finishVideoColor', 'pollStatus', 'flushVolume'])
    vm.runInContext(name + ' = (' + values.get(name) + ')', context);
  context.updateInterface = (snapshot, options) => { context.latestSnapshot = snapshot; context.updateVideoColorSnapshot(snapshot, options); };
  const attach = (name, event, element) => element.addEventListener(event,
    vm.runInContext('(' + listeners.get(name + ':' + event)[0] + ')', context));
  vm.runInContext(sliderSetup, context);
  attach('videoColorButton', 'click', context.videoColorButton);
  attach('videoColorResetButton', 'click', context.videoColorResetButton);
  attach('videoColorMenu', 'keydown', context.videoColorMenu);
  attach('sourceButton', 'click', context.sourceButton);
  const globalKeydown = vm.runInContext('(' + listeners.get('window:keydown')[0] + ')', context);
  const key = (target, value, extra = {}) => {
    const event = { target, key: value, prevented: false, stopped: false,
      preventDefault() { this.prevented = this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...extra };
    target.dispatch('keydown', event);
    if (target.closest("[role='dialog']") === context.videoColorMenu) context.videoColorMenu.dispatch('keydown', event);
    if (!event.stopped) globalKeydown(event);
    return event;
  };
  context.updateInterface(plain(backend));
  return { context, nodes, calls, seeks, document, key, timers,
    input(key, value) { const slider = context.videoColorSliders[key]; slider.value = String(value); slider.dispatch('input'); },
    runTimers() { for (const [id, timer] of [...timers]) { timers.delete(id); timer.fn(); } },
    update(changes) { backend = { ...backend, ...changes }; context.updateInterface(plain(backend)); },
    setBackend(changes) { backend = { ...backend, ...changes }; },
    snapshot: () => plain(backend),
    settle: async () => { if (context.videoColorWritePromise) await context.videoColorWritePromise; await tick(); } };
}

(async () => {
  await test('dialog has four neutral labeled integer sliders and matching utility trigger', () => {
    for (const [key, label] of Object.entries({ saturation: 'Doygunluk', hue: 'Renk tonu', brightness: 'Parlaklık', contrast: 'Kontrast' })) {
      assert.match(html, new RegExp('for="video-color-' + key + '"[\\s\\S]*?' + label));
      assert.match(html, new RegExp('id="video-color-' + key + '"[^>]*type="range"[^>]*min="-100"[^>]*max="100"[^>]*step="1"[^>]*value="0"'));
    }
    assert.match(html, /id="video-color-button" class="utility-button"[^>]*aria-label="Görüntü ayarları"[^>]*title="Görüntü ayarları"/);
    assert.match(html, /id="video-color-menu" class="track-menu video-color-menu" role="dialog"/);
    assert.match(html, /GÖRÜNTÜ AYARLARI/);
    assert.match(html, /Ayarlar tüm film ve bölümler için hatırlanır\./);
    assert.match(css, /\.video-color-panel-body\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/s);
    assert.equal(/localStorage/.test(values.get('queueVideoColor')), false);
  });
  await test('startup uses acknowledged preferences without issuing a preset or stealing focus', () => {
    const f = fixture({ videoColor: { saturation: -35, hue: 4, brightness: 0, contrast: 12 } });
    assert.equal(f.calls.length, 0); assert.equal(f.context.videoColorSliders.saturation.value, '-35');
    assert.equal(f.context.videoColorOutputs.hue.textContent, '+4');
    assert.equal(f.context.videoColorOutputs.contrast.textContent, '+12');
    f.context.videoColorSliders.hue.focus(); const focused = f.document.activeElement, count = focused.focusCount;
    for (let n = 0; n < 3; n++) f.context.updateInterface(f.snapshot());
    assert.equal(f.document.activeElement, focused); assert.equal(focused.focusCount, count);
  });
  await test('finite fractional preferences display and retain untouched fields on an integer slider edit', async () => {
    const f = fixture({ videoColor: { saturation: -25.5, hue: 2.25, brightness: -0.5, contrast: 12.75 } });
    assert.equal(f.context.videoColorButton.disabled, false);
    assert.equal(f.context.videoColorOutputs.saturation.textContent, '-25,5');
    assert.equal(f.context.videoColorOutputs.hue.textContent, '+2,25');
    f.input('saturation', -30); f.runTimers(); await f.settle();
    assert.deepEqual(f.calls[0].value, { saturation: -30, hue: 2.25, brightness: -0.5, contrast: 12.75 });
  });
  await test('drag debounce combines all fields and clamps to integer bounds', async () => {
    const f = fixture();
    f.input('saturation', -30); f.input('hue', 4); f.input('brightness', 200.5); f.input('contrast', -300);
    assert.equal(f.calls.length, 0); assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].delay, 80);
    assert.equal(f.context.videoColorOutputs.saturation.textContent, '-30');
    f.runTimers(); await f.settle();
    assert.deepEqual(f.calls, [{ action: 'set-video-color', value: { saturation: -30, hue: 4, brightness: 100, contrast: -100 } }]);
    assert.deepEqual(plain(f.context.videoColorAcknowledged), f.calls[0].value);
  });
  await test('one outstanding IPC preserves newest all-field drag and reset over an old ACK', async () => {
    const f = fixture({ videoColor: { ...neutral(), saturation: -20 } }), wait = deferred();
    let active = 0, maximum = 0;
    f.context.api.command = async (action, value) => {
      f.calls.push({ action, value: plain(value) }); active++; maximum = Math.max(maximum, active);
      if (f.calls.length === 1) await wait.promise;
      f.setBackend({ videoColor: plain(value) }); active--; return { ok: true, videoColor: plain(value) };
    };
    f.input('saturation', -40); f.runTimers();
    f.input('hue', 10); f.input('contrast', 30); f.runTimers();
    f.context.videoColorResetButton.click();
    assert.equal(f.context.videoColorSliders.saturation.value, '0'); assert.equal(f.calls.length, 1);
    wait.resolve(); await f.settle();
    assert.equal(maximum, 1); assert.equal(f.calls.length, 2); assert.deepEqual(f.calls[1].value, neutral());
    assert.deepEqual(plain(f.context.videoColorAcknowledged), neutral());
  });
  await test('failed or invalid ACK reconciles confirmed values and permits a retry', async () => {
    for (const kind of ['reject', 'not-ok', 'truthy-ok', 'invalid-number', 'wrong-values']) {
      const f = fixture({ videoColor: { ...neutral(), saturation: -10 } }), wait = deferred();
      f.context.api.command = async (action, value) => {
        f.calls.push({ action, value: plain(value) }); await wait.promise;
        if (kind === 'reject') throw new Error('offline fixture');
        return { ok: kind === 'truthy-ok' ? 'true' : kind !== 'not-ok', videoColor: {
          ...plain(value), saturation: kind === 'invalid-number' ? NaN : kind === 'wrong-values' ? -15 : value.saturation } };
      };
      f.input('saturation', -50); f.runTimers(); wait.resolve(); await f.settle();
      assert.equal(f.calls.length, 1, kind); assert.equal(f.context.pendingVideoColor, null, kind);
      assert.equal(f.context.videoColorSliders.saturation.value, '-10', kind);
      assert.match(f.context.videoColorStatus.textContent, /uygulanamadı/);
      f.context.api.command = async (_action, value) => { f.setBackend({ videoColor: plain(value) }); return { ok: true, videoColor: plain(value) }; };
      f.input('saturation', -25); f.runTimers(); await f.settle();
      assert.equal(f.context.videoColorSliders.saturation.value, '-25'); assert.equal(f.context.videoColorStatus.textContent, '');
    }
  });
  await test('a newer reset still applies after the previous in-flight adjustment rejects', async () => {
    const f = fixture({ videoColor: { ...neutral(), saturation: -15 } }), wait = deferred();
    f.context.api.command = async (action, value) => {
      f.calls.push({ action, value: plain(value) });
      if (f.calls.length === 1) { await wait.promise; throw new Error('first adjustment failed'); }
      f.setBackend({ videoColor: plain(value) }); return { ok: true, videoColor: plain(value) };
    };
    f.input('saturation', -45); f.runTimers(); f.context.videoColorResetButton.click();
    wait.resolve(); await f.settle();
    assert.equal(f.calls.length, 2); assert.deepEqual(f.calls[1].value, neutral());
    assert.deepEqual(plain(f.context.videoColorAcknowledged), neutral()); assert.equal(f.context.videoColorStatus.textContent, '');
  });
  await test('status reads begun before input cannot undo a final ACK or apply stale inactivity', async () => {
    for (const active of [true, false]) {
      const f = fixture(), read = deferred(); let reads = 0;
      f.context.api.getStatus = () => ++reads === 1 ? read.promise : Promise.resolve(f.snapshot());
      const polling = f.context.pollStatus();
      f.input('saturation', -45); f.runTimers(); await f.settle();
      read.resolve({ ...f.snapshot(), active, videoColor: neutral() }); await polling;
      assert.equal(f.context.videoColorSliders.saturation.value, '-45'); assert.equal(f.context.videoColorSliders.saturation.disabled, false);
    }
  });
  await test('session/path changes discard pending input and ignore late acknowledgements', async () => {
    for (const changes of [{ sessionId: 'session-two' }, { mediaPath: 'different-path' }, { active: false }]) {
      const f = fixture(), wait = deferred();
      f.context.api.command = async (action, value) => { f.calls.push({ action, value: plain(value) }); await wait.promise; return { ok: true, videoColor: plain(value) }; };
      f.input('saturation', -60); f.runTimers(); f.input('hue', 20);
      f.update({ ...changes, videoColor: { ...neutral(), saturation: 15 } });
      assert.equal(f.context.videoColorSliders.hue.disabled, true);
      wait.resolve(); await f.settle();
      assert.equal(f.calls.length, 1); assert.equal(f.context.videoColorStatus.textContent, '');
      assert.equal(f.context.videoColorSliders.saturation.value, changes.active === false ? '0' : '15');
      assert.equal(f.context.videoColorSliders.hue.disabled, changes.active === false);
    }
  });
  await test('inactive or unknown profiles disable controls and make no writes', async () => {
    for (const initial of [{ active: false }, { videoColor: null }, { videoColor: { ...neutral(), hue: 101 } }]) {
      const f = fixture(initial); assert.equal(f.context.videoColorButton.disabled, true);
      f.input('saturation', -50); f.context.videoColorResetButton.click(); f.runTimers(); await f.settle();
      assert.equal(f.calls.length, 0);
    }
  });
  await test('color, source, audio and subtitle menus are mutually exclusive and Escape restores trigger', () => {
    const f = fixture(); f.context.videoColorButton.click();
    assert.equal(f.context.openTrackMenuType, 'video-color'); assert.equal(f.context.videoColorMenu.hidden, false);
    assert.equal(f.document.activeElement, f.context.videoColorSliders.saturation);
    f.context.sourceButton.click(); assert.equal(f.context.videoColorMenu.hidden, true);
    f.context.videoColorButton.click(); assert.equal(f.context.sourceMenu.hidden, true);
    f.context.toggleTrackMenu('audio'); assert.equal(f.context.videoColorMenu.hidden, true);
    f.context.videoColorButton.click(); assert.equal(f.context.audioMenu.hidden, true);
    f.context.toggleTrackMenu('sub'); assert.equal(f.context.videoColorMenu.hidden, true);
    f.context.videoColorButton.click(); assert.equal(f.context.subtitleMenu.hidden, true);
    const escape = f.key(f.context.videoColorSliders.hue, 'Escape');
    assert.equal(escape.prevented, true); assert.equal(f.context.videoColorMenu.hidden, true);
    assert.equal(f.document.activeElement, f.context.videoColorButton);
    assert.equal(f.context.videoColorButton.attributes['aria-expanded'], 'false');
  });
  await test('native arrow and Tab keys stay available without global playback shortcuts', () => {
    const f = fixture(); f.context.videoColorButton.click();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab', ' ', 'a', 's']) {
      const event = f.key(f.context.videoColorSliders.contrast, key);
      assert.equal(event.prevented, false, key); assert.equal(event.stopped, true, key);
    }
    assert.equal(f.key(f.context.videoColorSliders.hue, 'Tab', { shiftKey: true }).prevented, false);
    assert.equal(f.seeks.length, 0); assert.equal(f.calls.length, 0);
  });
  await test('color menu uses existing viewport constraints and remains scrollable at short heights', () => {
    const f = fixture(); f.context.videoColorMenu.parentElement.bounds.top = 170;
    f.context.videoColorMenu.bounds = { top: 30, left: -14, right: 346 };
    f.context.videoColorButton.click();
    assert.equal(f.context.videoColorMenu.properties['--menu-max-height'], '136px');
    assert.equal(f.context.videoColorMenu.properties['--menu-shift'], '-30px');
  });
  await test('the extra utility button fits 320px and wraps the row before medium-width overflow', () => {
    const parsed = postcss.parse(css);
    const styleAt = (selector, width) => {
      const result = {};
      parsed.walkRules(rule => {
        if (!rule.selectors.includes(selector)) return;
        for (let parent = rule.parent; parent; parent = parent.parent) {
          if (parent.type !== 'atrule') continue;
          if (parent.params.includes('height:') || parent.params.includes('prefers-')) return;
          const max = /max-width:\s*(\d+)px/.exec(parent.params), min = /min-width:\s*(\d+)px/.exec(parent.params);
          if ((max && width > +max[1]) || (min && width < +min[1])) return;
        }
        rule.nodes.forEach(node => { if (node.type === 'decl') result[node.prop] = node.value; });
      });
      return result;
    };
    for (const width of [320, 419, 760, 761, 800, 850, 851, 1000, 1440]) {
      const shell = styleAt('.reference-player', width), row = styleAt('.reference-player .controls-row', width);
      const pill = styleAt('.reference-player .control-pill', width), button = styleAt('.reference-player .utility-button', width);
      const volume = styleAt('.reference-player .volume-button', width), slider = styleAt('.reference-player .volume-slider', width);
      const status = styleAt('.reference-player .playback-status', width), control = styleAt('.reference-player .volume-control', width);
      const number = value => parseFloat(value || '0');
      const available = width - 2 * number(shell['--control-edge']);
      const left = 7 * number(button.width) + 6 * number(pill.gap);
      const right = number(volume.width || button.width) + number(control.gap) + number(slider.width) + number(status.gap) + 120;
      assert.ok(left <= available, width + ': left controls must fit');
      assert.ok(right <= available, width + ': playback status must fit');
      if (row['flex-wrap'] !== 'wrap') assert.ok(left + right + number(row['column-gap'] || row.gap) <= available, width + ': single row must fit');
    }
  });
  await test('volume writes preserve queued color edits and their session generation', async () => {
    const f = fixture(); f.input('saturation', -30);
    const generation = f.context.videoColorGeneration, colorTimer = f.context.videoColorTimer;
    f.context.pendingVolume = 45; f.context.volumeEditing = true;
    await f.context.flushVolume();
    assert.equal(f.context.videoColorGeneration, generation); assert.equal(f.context.videoColorTimer, colorTimer);
    assert.equal(f.context.pendingVideoColor.saturation, -30);
    f.runTimers(); await f.settle();
    assert.deepEqual(f.calls.map(call => call.action), ['set-volume', 'set-video-color']);
  });
  console.log('PASS ' + groups + ' native video color UI groups (offline; no browser or build)');
})().catch(error => { console.error(error); process.exitCode = 1; });
