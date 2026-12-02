const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true };
const read = file => fs.readFileSync(file, 'utf8');
function load(file, react = React, replacements = {}, globals = {}) {
  const context = { exports: {}, ...globals, require(name) {
    if (name === 'react') return react;
    if (name in replacements) return replacements[name];
    if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.tsx'), react, replacements, globals);
    return require(name);
  } };
  vm.createContext(context);
  vm.runInContext(ts.transpileModule(read(file), { compilerOptions }).outputText, context, { filename: file });
  return context.exports;
}
const all = Array.from({ length: 120 }, (_, index) => ({
  id: `m-${index}`, title: `Film ${index}`, type: 'movie', year: 2020, rating: 8,
  posterUrl: `https://image.tmdb.org/t/p/w500/poster-${index}.jpg`,
  backdropUrl: `https://image.tmdb.org/t/p/w1280/backdrop-${index}.jpg`,
  cardBackdropUrl: `https://image.tmdb.org/t/p/w780/card-${index}.jpg`,
  genres: [], overview: '', studio: '', popularityScore: 1
}));
const moduleExports = load('src/components/VirtualShelf.tsx');
const { getExpandingShelfGeometry: geometry, VirtualShelf } = moduleExports;

for (const count of [0, 1, 3, 120]) for (const viewport of [150, 320, 900]) for (const expanded of [-1, 0, count - 1]) {
  const g = geometry(count, expanded, viewport);
  assert.ok(g.posterWidth <= viewport && g.expandedWidth <= viewport);
  assert.equal(g.totalWidth, count ? g.left(count - 1) + (expanded === count - 1 ? g.expandedWidth : g.posterWidth) : 0);
  for (let index = 0; index < count; index++) {
    assert.equal(g.indexAt(g.left(index) + 1), index, `inverse coordinate at ${count}/${viewport}/${expanded}/${index}`);
    if (index) assert.equal(g.left(index) - (g.left(index - 1) + (expanded === index - 1 ? g.expandedWidth : g.posterWidth)), 20);
  }
}

function hookFixture(file, name) {
  const state = [], refs = [], dependencies = [];
  let cursor = 0, dirty = false, pending = [], tree, props;
  const shelf = { scrollLeft: 0, clientWidth: 900 };
  const listeners = new Map();
  const globals = {
    window: { innerWidth: 1200, getComputedStyle: () => ({ paddingLeft: '0', paddingRight: '0' }), addEventListener: (name, listener) => listeners.set(name, listener), removeEventListener: name => listeners.delete(name) }
  };
  const fakeReact = { ...React,
    memo(component, compare) { component.compare = compare; return component; },
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
      return [state[index], next => { const value = typeof next === 'function' ? next(state[index]) : next; if (!Object.is(value, state[index])) { state[index] = value; dirty = true; } }];
    },
    useRef(initial) { const index = cursor++; return refs[index] ||= { current: initial }; },
    useMemo(callback) { cursor++; return callback(); },
    useLayoutEffect(callback, next) {
      const index = cursor++;
      if (!dependencies[index] || next.some((value, i) => !Object.is(value, dependencies[index][i]))) {
        dependencies[index] = next; pending.push(callback);
      }
    }
  };
  const component = load(file, fakeReact, { './MediaCard': { MediaCard: () => null } }, globals)[name];
  function render(next = props) {
    props = next;
    for (let count = 0; count < 20; count++) {
      dirty = false; cursor = 0; pending = []; tree = component(props);
      if (tree.props.ref) tree.props.ref.current = shelf;
      pending.forEach(callback => callback());
      if (!dirty) return tree;
    }
    throw Error('hook fixture did not settle');
  }
  return { render, shelf, component, resize(width) { shelf.clientWidth = width; listeners.get('resize')?.(); return render(); } };
}
const children = element => React.Children.toArray(element.props.children);
const slots = tree => children(children(tree)[0]);
const indexOf = slot => Number(slot.props.className.match(/focused-card-index-(\d+)/)[1]);
const expanded = tree => slots(tree).filter(slot => slot.props.children.props.isExpanded).map(indexOf);
const pointer = pointerType => ({ pointerType });
const fixture = hookFixture('src/components/VirtualShelf.tsx', 'VirtualShelf');
let selected;
let props = { rowId: 'home-current-movies', items: all, focusedIndex: 14, isRowFocused: true, threshold: 8, layout: 'landscape', expandOnFocus: true, onSelectMedia: media => selected = media.id };
let tree = fixture.render(props);
assert.deepEqual(expanded(tree), [14]);
assert.equal(children(tree)[0].props.style.height, 370);
assert.ok(slots(tree).length <= 25);
const initialKeys = slots(tree).map(slot => slot.key);
slots(tree).find(slot => indexOf(slot) === 15).props.onPointerEnter(pointer('mouse'));
tree = fixture.render(); assert.deepEqual(expanded(tree), [15], 'hover owns the single expansion');
slots(tree).find(slot => indexOf(slot) === 15).props.onPointerLeave();
tree = fixture.render(); assert.deepEqual(expanded(tree), [14], 'leave returns keyboard ownership');
slots(tree).find(slot => indexOf(slot) === 15).props.onPointerEnter(pointer('touch'));
tree = fixture.render(); assert.deepEqual(expanded(tree), [14], 'touch does not latch hover');
slots(tree).find(slot => indexOf(slot) === 15).props.onPointerEnter(pointer('mouse'));
tree = fixture.render(); tree.props.onPointerDown(pointer('touch'));
tree = fixture.render(); assert.deepEqual(expanded(tree), [14], 'touch clears an earlier mouse hover');
slots(tree).find(slot => indexOf(slot) === 15).props.onPointerEnter(pointer('mouse'));
props = { ...props, focusedIndex: 16 }; tree = fixture.render(props);
assert.deepEqual(expanded(tree), [16], 'key navigation clears stale hover');
props = { ...props, focusedIndex: 14 }; tree = fixture.render(props);
props = { ...props, focusedIndex: 0, isRowFocused: false }; tree = fixture.render(props);
assert.deepEqual(slots(tree).map(slot => slot.key), initialKeys, 'blur parks exact media keys');
assert.deepEqual(expanded(tree), []);
tree.props.onScroll({ currentTarget: { scrollLeft: 12 * 237, clientWidth: 900 } });
tree = fixture.render(); assert.deepEqual(slots(tree).map(slot => slot.key), initialKeys, 'covered late glide preserves the window');
tree.props.onScroll({ currentTarget: { scrollLeft: 70 * 237, clientWidth: 900 } });
tree = fixture.render(); assert.ok(slots(tree).some(slot => indexOf(slot) === 70), 'inactive touch scroll advances virtual window');
props = { ...props, items: all.slice().reverse() }; fixture.shelf.scrollLeft = 1000;
tree = fixture.render(props); assert.equal(indexOf(slots(tree)[0]), 0); assert.equal(fixture.shelf.scrollLeft, 0, 'dataset resets parked scroll');
props = { ...props, isRowFocused: true, focusedIndex: 119 }; tree = fixture.render(props);
assert.ok(slots(tree).some(slot => indexOf(slot) === 119)); assert.deepEqual(expanded(tree), [119]);
tree = fixture.resize(150);
assert.equal(slots(tree).find(slot => indexOf(slot) === 119).props.style.width, 150);
assert.equal(fixture.shelf.scrollLeft + 150, children(tree)[0].props.style.width, 'resize exposes complete last card');
props = { ...props, isRowFocused: false, focusedIndex: 0, rowId: 'other' }; tree = fixture.render(props);
assert.equal(indexOf(slots(tree)[0]), 0); assert.equal(fixture.shelf.scrollLeft, 0, 'row identity resets scroll');
props = { ...props, items: all.slice(0, 3), focusedIndex: 1, isRowFocused: true }; tree = fixture.render(props);
assert.equal(slots(tree).length, 3); slots(tree)[1].props.children.props.onClick(); assert.equal(selected, 'm-1');
props = { ...props, items: [] }; tree = fixture.render(props); assert.equal(slots(tree).length, 0);

// Moving the scroll position to the *final* expanded bounds before its 300ms
// width animation completes evicts a pointer from the still-narrow card.
// Keep native scrolling stable while hovered and restore keyboard visibility
// when ownership returns, including if the user scrolled during hover.
const edgeFixture = hookFixture('src/components/VirtualShelf.tsx', 'VirtualShelf');
let edgeProps = { ...props, rowId: 'edge', items: all, focusedIndex: 0, isRowFocused: false };
let edgeTree = edgeFixture.render(edgeProps);
edgeFixture.shelf.scrollLeft = 0;
slots(edgeTree).find(slot => indexOf(slot) === 3).props.onPointerEnter(pointer('mouse'));
edgeTree = edgeFixture.render();
assert.equal(edgeFixture.shelf.scrollLeft, 0, 'inactive hover does not scroll final bounds before its transition');
const initialEdge = geometry(all.length, -1, 900);
const finalEdge = geometry(all.length, 3, 900);
for (let step = 0; step <= 30; step++) {
  const t = step / 30;
  const left = initialEdge.left(3) + (finalEdge.left(3) - initialEdge.left(3)) * t;
  const width = initialEdge.posterWidth + (finalEdge.expandedWidth - initialEdge.posterWidth) * t;
  assert.ok(898 >= left - edgeFixture.shelf.scrollLeft && 898 <= left + width - edgeFixture.shelf.scrollLeft, 'pointer remains in hovered card throughout reflow');
}
slots(edgeTree).find(slot => indexOf(slot) === 3).props.onPointerLeave();
edgeTree = edgeFixture.render(); assert.deepEqual(expanded(edgeTree), []);
edgeProps = { ...edgeProps, isRowFocused: true }; edgeTree = edgeFixture.render(edgeProps);
slots(edgeTree).find(slot => indexOf(slot) === 2).props.onPointerEnter(pointer('mouse'));
edgeTree = edgeFixture.render(); assert.equal(edgeFixture.shelf.scrollLeft, 0, 'focus0 to partial hover2 keeps native scroll stable');
edgeFixture.shelf.scrollLeft = 125;
slots(edgeTree).find(slot => indexOf(slot) === 2).props.onPointerLeave();
edgeTree = edgeFixture.render();
assert.deepEqual(expanded(edgeTree), [0]); assert.equal(edgeFixture.shelf.scrollLeft, 0, 'hover exit restores complete keyboard focus after native scrolling');
assert.equal(children(edgeTree)[0].props.style.height, 370);

const cardFixture = hookFixture('src/components/MediaCard.tsx', 'MediaCard');
let cardProps = { media: all[0], isFocused: false, expandOnFocus: true, isExpanded: false, onClick() {} };
const images = element => {
  const result = [];
  function visit(node) { if (!node || !node.props) return; if (node.type === 'img') result.push(node); React.Children.forEach(node.props.children, visit); }
  visit(element); return result;
};
let card = cardFixture.render(cardProps);
assert.equal(images(card)[0].props.src, all[0].posterUrl);
assert.equal(images(card)[1].props.src, undefined, 'resting cards do not request hidden backdrops');
cardProps = { ...cardProps, isExpanded: true }; card = cardFixture.render(cardProps);
assert.equal(images(card)[1].props.src, all[0].cardBackdropUrl);
images(card)[1].props.onLoad(); card = cardFixture.render();
assert.match(images(card)[1].props.className, /opacity-100/);
cardProps = { ...cardProps, isExpanded: false }; card = cardFixture.render(cardProps);
assert.equal(images(card)[1].props.src, all[0].cardBackdropUrl, 'loaded backdrop remains for reverse crossfade');
assert.match(images(card)[1].props.className, /opacity-0/);
cardProps = { ...cardProps, media: { ...all[1], posterUrl: '', cardBackdropUrl: '' } }; card = cardFixture.render(cardProps);
assert.equal(images(card)[0].props.src, all[1].backdropUrl, 'missing poster falls back to available image');

// Render real source through React SSR, and compare legacy markup to the exact
// working-tree baseline captured before this task (when that baseline exists).
const { MediaCard } = load('src/components/MediaCard.tsx');
let legacyComparisons = 0;
for (const layout of ['poster', 'landscape']) for (const isFocused of [false, true]) {
  const legacyProps = { media: all[0], layout, isFocused, onClick() {} };
  const actual = renderToStaticMarkup(React.createElement(MediaCard, legacyProps));
  const baseline = 'tmp/popular-rail-20261015/baseline/MediaCard.tsx';
  if (fs.existsSync(baseline)) {
    const old = load(baseline).MediaCard;
    assert.equal(actual, renderToStaticMarkup(React.createElement(old, legacyProps)), `${layout}/${isFocused} legacy markup`);
    legacyComparisons++;
  }
}
for (const active of [false, true]) {
  const html = renderToStaticMarkup(React.createElement(VirtualShelf, { ...props, items: all, focusedIndex: 80, isRowFocused: active }));
  assert.equal((html.match(/data-expanded="true"/g) || []).length, active ? 1 : 0);
  assert.ok((html.match(/data-card-image="poster"/g) || []).length <= 25);
  assert.equal((html.match(/src="[^\"]*card-/g) || []).length, active ? 1 : 0, 'only expanded backdrop has a source');
}
const app = read('src/App.tsx');
assert.equal((app.match(/\n\s+expandOnFocus\r?\n/g) || []).length, 1, 'only one Home shelf opts in');
assert.ok(app.includes('row.layout === "landscape" || row.layout === "poster"'), 'Enter opening contract remains');
const scrollStart = app.indexOf('      if (activeRowRef.current && focusedRowIndex !== 2)');
const scrollEnd = app.indexOf('      // Home uses one stable', scrollStart);
assert.ok(scrollStart > 0 && scrollEnd > scrollStart);
const scrollCode = ts.transpileModule(app.slice(scrollStart, scrollEnd), { compilerOptions }).outputText;
for (const viewport of [150, 320, 900, 1720]) for (const index of [0, 1, 2, 14, 119]) {
  const g = geometry(all.length, index, viewport);
  let target = 0;
  const container = { offsetWidth: viewport, scrollWidth: g.totalWidth, scrollLeft: 0,
    dataset: { cardStep: String(g.cardStep), shelfViewport: String(viewport) } };
  const element = { offsetLeft: -9999, dataset: { cardLeft: String(g.left(index)), cardWidth: String(g.expandedWidth) } };
  const context = { activeRowRef: { current: { querySelector: selector => selector === '.overflow-x-auto' ? container : element } },
    focusedRowIndex: 0, focusedColIndex: index, previousHomeFocus: { viewKey: 'home' }, homeViewKey: 'home',
    kodiPosterMovementSlot: 2, VIRTUAL_POSTER_CARD_STEP: 237, stopHorizontalScrollAnimation() {},
    animateHorizontalScroll(_container, left) { target = left; } };
  vm.createContext(context); vm.runInContext(scrollCode, context);
  assert.ok(target >= 0 && target <= Math.max(0, g.totalWidth - viewport));
  assert.ok(g.left(index) >= target && g.left(index) + g.expandedWidth <= target + viewport + 0.001,
    `App exposes complete focused card at viewport ${viewport}/index ${index}`);
}
const css = read('src/index.css');
assert.match(css, /\.sali-expanding-shelf \.sali-expanding-shelf-slot[^}]*300ms/);
assert.match(css, /prefers-reduced-motion: reduce[^@]*\.sali-expanding-shelf-slot[^}]*transition: none/s);

// Narrow semantic check for the changed card/shelf and their Media contract.
// App syntax is checked without following its unrelated backend imports.
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile).config;
const options = ts.convertCompilerOptionsFromJson(config.compilerOptions, process.cwd()).options;
const program = ts.createProgram(['src/components/MediaCard.tsx', 'src/components/VirtualShelf.tsx', 'src/types.ts'], { ...options, noEmit: true });
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) throw Error(ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: name => name, getCurrentDirectory: () => process.cwd(), getNewLine: () => '\n' }));
const appSyntax = ts.transpileModule(app, { compilerOptions, reportDiagnostics: true }).diagnostics;
assert.equal(appSyntax.length, 0, 'App syntax');
console.log(`Popular film rail PASS: geometry/inverse bounds, hover/focus/touch, parked/reset/deep/end/resize, lazy alternate images, real SSR, ${legacyComparisons} legacy card comparisons, scoped motion, narrow TS and App syntax. No browser or full build.`);
