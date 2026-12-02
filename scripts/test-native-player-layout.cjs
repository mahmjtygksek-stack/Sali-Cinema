// Offline structural and runtime contracts only; no Electron/browser/video launched.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const postcss = require('postcss');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'desktop/player-overlay.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'desktop/player-ice-glass.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'desktop/player-overlay.js'), 'utf8');
const markup = html.slice(html.indexOf('<main'), html.indexOf('</main>') + 7);
const tree = ts.createSourceFile('overlay.tsx', 'const overlay = (' + markup + ');', ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
assert.deepEqual(tree.parseDiagnostics, [], 'Actual overlay markup must remain structurally valid.');
const elements = [], ids = new Map();
const attr = (node, name) => node.attributes.properties.find(value => value.name?.getText(tree) === name);
const value = (node, name) => attr(node, name)?.initializer?.text;
const opening = element => ts.isJsxElement(element) ? element.openingElement : element;
const visit = node => {
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    elements.push(node); const id = value(opening(node), 'id');
    if (id) { assert.ok(!ids.has(id), 'Duplicate ID: ' + id); ids.set(id, node); }
  }
  ts.forEachChild(node, visit);
}; visit(tree);
const classes = node => (value(opening(node), 'class') || '').split(/\s+/);
const ancestor = (node, className) => { for (let parent = node.parent; parent; parent = parent.parent)
  if ((ts.isJsxElement(parent) || ts.isJsxSelfClosingElement(parent)) && classes(parent).includes(className)) return parent; };
let groups = 0;
const test = (name, verify) => { verify(); groups++; console.log('PASS ' + name); };

test('all active JS IDs and existing installed functional controls remain present', () => {
  for (const match of js.matchAll(/getElementById\("([^"]+)"\)/g)) assert.ok(ids.has(match[1]), 'Missing active ID: ' + match[1]);
  const archive = 'C:/Users/PC/AppData/Local/Programs/SaliCinema/resources/app.asar';
  if (fs.existsSync(archive)) {
    const baseline = asar.extractFile(archive, 'desktop/player-overlay.html').toString('utf8');
    const beforeIds = [...baseline.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]).sort();
    for (const id of beforeIds) assert.ok(ids.has(id), 'Existing functional control removed: ' + id);
    for (const file of ['desktop/player-overlay-preload.cjs', 'desktop/player-overlay.css'])
      assert.ok(asar.extractFile(archive, file).equals(fs.readFileSync(path.join(root, file))), 'Unrelated base contract changed: ' + file);
  }
  assert.match(html, /default-src 'self'/);
  assert.match(html, /href="\.\/player-ice-glass\.css"/);
});
test('timeline input retains direct geometry, preview sprites and all seek attributes', () => {
  const timeline = ids.get('timeline'), node = opening(timeline);
  assert.equal(value(node, 'type'), 'range'); assert.equal(value(node, 'min'), '0'); assert.equal(value(node, 'step'), '0.05');
  assert.equal(value(node, 'aria-label'), 'Oynatma konumu');
  const wrap = ancestor(timeline, 'timeline-wrap'); assert.ok(wrap); assert.equal(timeline.parent, wrap);
  assert.equal(ancestor(ids.get('timeline-hover'), 'timeline-wrap'), wrap);
  for (const id of ['timeline-preview-fallback', 'timeline-preview-sprite-a', 'timeline-preview-sprite-b', 'timeline-hover-time']) assert.ok(ancestor(ids.get(id), 'timeline-wrap') === wrap);
  assert.ok(classes(ids.get('player-shell')).includes('reference-player'));
});
test('each audio/subtitle menu preserves its button anchor, hidden state and accessible import', () => {
  for (const type of ['audio', 'subtitle']) {
    const menu = ids.get(type + '-menu'), button = ids.get(type + '-button');
    assert.equal(ancestor(menu, 'track-menu-anchor'), ancestor(button, 'track-menu-anchor'));
    assert.ok(ancestor(menu, 'track-menu-anchor'));
    assert.equal(value(opening(menu), 'role'), 'menu'); assert.ok(attr(opening(menu), 'hidden'));
    assert.equal(value(opening(button), 'aria-haspopup'), 'menu'); assert.equal(value(opening(button), 'aria-expanded'), 'false');
  }
  assert.ok(ancestor(ids.get('subtitle-import-button'), 'track-menu'));
  assert.equal(value(opening(ids.get('subtitle-import-button')), 'role'), 'menuitem');
  assert.equal(value(opening(ids.get('subtitle-import-status')), 'aria-live'), 'polite');
  assert.ok(attr(opening(ids.get('settings-button')), 'hidden'));
  assert.ok(ids.has('info-button') && ids.has('episodes-button') && ids.has('cast-button'));
  const source = ids.get('source-menu');
  assert.equal(ancestor(source, 'track-menu-anchor'), ancestor(ids.get('source-button'), 'track-menu-anchor'));
  assert.equal(value(opening(source), 'role'), 'dialog'); assert.ok(attr(opening(source), 'hidden'));
  for (const id of ['rewind-button', 'forward-button', 'info-button', 'episodes-button', 'cast-button'])
    assert.equal(ancestor(ids.get(id), 'source-menu'), source, 'Secondary control must remain accessible: ' + id);
  assert.equal(value(opening(ids.get('volume-slider')), 'max'), '200');
});
test('CSS parses, keeps sixteen-pixel preview thumb, unclipped menus and hidden controls', () => {
  const parsed = postcss.parse(css);
  const rules = [];
  parsed.walkRules(rule => rules.push(rule));
  const declarations = selector => Object.fromEntries(rules.filter(rule => rule.selectors.includes(selector))
    .flatMap(rule => (rule.nodes || []).filter(node => node.type === 'decl').map(node => [node.prop, node.value])));
  assert.equal(declarations('.reference-player .timeline::-webkit-slider-thumb').width, '16px');
  assert.equal(declarations('.reference-player .timeline::-webkit-slider-thumb').height, '16px');
  const menu = declarations('.reference-player .track-menu');
  const base = postcss.parse(fs.readFileSync(path.join(root, 'desktop/player-overlay.css'), 'utf8'));
  for (const selector of ['.reference-player .utility-button[hidden]', '.reference-player .navigation-button[hidden]', '.reference-player .track-menu[hidden]'])
    assert.equal(declarations(selector).display, 'none', 'Display styles must not reveal hidden controls.');
  assert.ok(menu['max-height'].includes('--menu-max-height'));
  assert.ok(menu.right.includes('--menu-shift'));
  for (const selector of ['.reference-player .player-controls', '.reference-player .control-pill', '.reference-player .track-menu-anchor'])
    assert.equal(declarations(selector).overflow, 'visible', 'Menu must remain unclipped: ' + selector);
  assert.equal(declarations('.reference-player .main-play-button::after').content, 'none', 'Desktop reference uses an icon without a visible text label.');
  assert.equal(declarations('.reference-player .control-pill').background, 'transparent');
  assert.equal(declarations('.reference-player .control-pill').border, '0');
  assert.equal(declarations('.reference-player .main-play-button').background, '#fff');
  assert.ok(css.includes('prefers-reduced-motion'));
  assert.ok(base.nodes.length);
});
test('actual menu clamp retains viewport shifting for left/right edges and scaled windows', () => {
  const jsTree = ts.createSourceFile('player-overlay.js', js, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const declarations = new Map();
  const scan = node => { if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) declarations.set(node.name.text, node.initializer.getText(jsTree)); ts.forEachChild(node, scan); }; scan(jsTree);
  for (const [top, left, right, width, expected] of [[800, -50, 310, 1920, -66], [800, 1610, 1970, 1920, 66], [150, 120, 460, 600, 0]]) {
    const values = {};
    const menu = { parentElement: { getBoundingClientRect: () => ({ top }) }, getBoundingClientRect: () => ({ left, right }), style: { setProperty: (key, value) => { values[key] = value; } } };
    const context = vm.createContext({ openTrackMenuType: 'audio', audioMenu: menu, subtitleMenu: menu, innerWidth: width });
    const clamp = vm.runInContext('(' + declarations.get('positionTrackMenu') + ')', context); clamp();
    assert.equal(values['--menu-shift'], expected + 'px'); assert.equal(values['--menu-max-height'], Math.min(500, Math.max(100, top - 34)) + 'px');
  }
});
console.log(`Native player layout: ${groups} offline contract groups passed; no browser or playback.`);
