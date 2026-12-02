// Offline regression fixture: execute the actual App model/input/resize closures.
// No browser, renderer, network, storage, or playback process is started.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const sourceArg = process.argv.indexOf('--source');
const file = path.resolve(root, sourceArg < 0 ? 'src/App.tsx' : process.argv[sourceArg + 1]);
const source = fs.readFileSync(file, 'utf8');
const app = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
assert.equal(app.parseDiagnostics.length, 0, 'App.tsx syntax');
const nodes = [];
(function visit(node) { nodes.push(node); ts.forEachChild(node, visit); })(app);
const variable = name => {
  const node = nodes.find(n => ts.isVariableDeclaration(n) && n.name.getText(app) === name);
  assert.ok(node?.initializer, `source variable ${name}`);
  return node.initializer;
};
const effect = (name, marker) => {
  const node = nodes.find(n => ts.isCallExpression(n) && n.expression.getText(app) === name
    && n.arguments[0]?.getText(app).includes(marker));
  assert.ok(node, `source ${name}: ${marker}`);
  return node;
};
const atlas = nodes.find(n => ts.isJsxSelfClosingElement(n) && n.tagName.getText(app) === 'DirectorTemporalAtlas');
assert.ok(atlas, 'active Atlas render');
const atlasCallback = name => {
  const attr = atlas.attributes.properties.find(p => p.name?.getText(app) === name);
  assert.ok(attr?.initializer?.expression, `Atlas callback ${name}`);
  return attr.initializer.expression.getText(app);
};
const rows = variable('currentViewRows');
const movies = variable('filteredMovies');
const keyEffect = effect('useEffect', 'const handledKeys = new Set');
const resizeEffect = effect('useLayoutEffect', 'const previousColumns = previousGridColumnCountRef.current');
const compile = text => ts.transpileModule(text, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const searchModule = { exports: {} };
vm.runInNewContext(compile(fs.readFileSync(path.join(root, 'src/services/catalogSearch.ts'), 'utf8')), searchModule);
const search = searchModule.exports;
const films = Array.from({ length: 13 }, (_, index) => ({
  id: `film-${index}`, title: `Film ${index}`, year: 1953 + index * 3,
  type: 'movie', director: 'Stanley Kubrick',
}));
const director = { id: 'kubrick', name: 'Stanley Kubrick' };
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
const same = (actual, expected, message) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, message);

function fixture({ cols = 6, items = films, tab = 'movies', selectedDirector = director } = {}) {
  const calls = { opened: [], watchlisted: [], back: 0, blurred: 0, activated: [] };
  const listeners = new Map();
  const memos = new Map();
  const context = {
    activeTab: tab, selectedDirector, gridColumnCount: cols,
    focusedRowIndex: 0, focusedColIndex: 0, selectedMedia: null,
    selectedBrandId: null, selectedCollectionId: null, selectedMarvelCollectionId: null, selectedDCCollectionId: null,
    isSidebarFocused: false, focusedNavIndex: 0, activeNavIndex: 2, hoveredNavIndex: null,
    isGlobalSearchOpen: false, globalSearchQuery: '', globalSearchMovieResults: [], globalSearchShowResults: [],
    globalSearchFocusedSection: 'movie', globalSearchFocusedIndex: 0,
    commandItems: [{ id: 'home' }, { id: 'directors' }, { id: 'movies' }],
    directorMovies: items, availableMedia: items, searchQuery: '',
    homeMovieList: items, homeShowList: items, DIRECTORS: [],
    filteredShows: items, filteredDirectors: items, filteredCollections: items, watchlistedMedia: items,
    previousGridColumnCountRef: { current: cols }, activeFocusedMediaRef: { current: null },
    collectionMovieCache: {}, returnRow: null, skipNextFocusResetRef: { current: false },
    ...search,
    filterStudioRows: value => value,
    getGridCols: () => context.gridColumnCount,
    matchesPageSearch: item => search.matchesCatalogSearch(item, context.searchQuery),
    handleSelectMedia: item => calls.opened.push(item.id),
    handleToggleWatchlist: id => calls.watchlisted.push(id),
    handleBackToDirectors: () => { calls.back++; },
    activateNavItem: index => calls.activated.push(index),
    returnFocusToContent: () => { context.isSidebarFocused = false; },
    document: {
      activeElement: { tagName: 'BODY', closest: () => null, getAttribute: () => null },
      querySelector: () => null,
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: name => listeners.delete(name),
    },
    useMemo(callback, deps) {
      const memo = memos.get(context.memoKey);
      if (memo && memo.deps.length === deps.length && deps.every((value, index) => Object.is(value, memo.deps[index]))) return memo.value;
      const value = callback();
      memos.set(context.memoKey, { deps, value });
      return value;
    },
  };
  for (const declaration of [rows, movies]) {
    for (const dep of declaration.arguments[1].elements) {
      const name = dep.getText(app);
      if (!(name in context)) context[name] = [];
    }
  }
  for (const name of ['FocusedRowIndex', 'FocusedColIndex', 'FocusedNavIndex', 'HoveredNavIndex', 'IsSidebarFocused',
    'SearchQuery', 'StudioSearchQuery', 'ActiveTab', 'ReturnRow', 'GlobalSearchFocusedSection', 'GlobalSearchFocusedIndex']) {
    const key = name[0].toLowerCase() + name.slice(1);
    context[`set${name}`] = value => { context[key] = typeof value === 'function' ? value(context[key]) : value; };
  }
  vm.createContext(context);
  const attach = (name, expression) => vm.runInContext(compile(`globalThis.${name} = ${expression};`), context);
  attach('evaluateRows', `() => (${rows.getText(app)})`);
  attach('evaluateMovies', `() => (${movies.getText(app)})`);
  attach('getActiveGridItem', variable('getActiveGridItem').getText(app));
  attach('installKeys', keyEffect.arguments[0].getText(app));
  attach('resizeFocus', resizeEffect.arguments[0].getText(app));
  attach('atlasFocus', atlasCallback('onFocusIndex'));
  attach('atlasQuery', atlasCallback('onQueryChange'));
  function render() {
    context.memoKey = 'movies'; context.filteredMovies = context.evaluateMovies();
    context.memoKey = 'rows'; context.currentViewRows = context.evaluateRows();
    context.installKeys();
  }
  function key(value) {
    const event = { key: value, prevented: false, stopped: false,
      preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, stopImmediatePropagation() {} };
    listeners.get('keydown')(event);
    render();
    return event;
  }
  function input(tagName = 'INPUT') {
    context.document.activeElement = { tagName, closest: () => null, getAttribute: () => null,
      blur: () => { calls.blurred++; context.document.activeElement = { tagName: 'BODY', closest: () => null, getAttribute: () => null }; } };
  }
  render();
  return { context, calls, render, key, input, focus: index => { context.atlasFocus(index); render(); },
    query: value => { context.atlasQuery(value); render(); },
    resize: cols => { context.gridColumnCount = cols; context.resizeFocus(); render(); },
    position: () => [context.focusedRowIndex, context.focusedColIndex],
  };
}

if (process.argv.includes('--expect-regression')) {
  test('old model stops after Lolita / sixth card', () => {
    const f = fixture();
    for (let i = 0; i < 20; i++) f.key('ArrowRight');
    same(f.position(), [0, 5]);
    console.log(`  reproduced: 13 films, 6 columns, focus stops at ${f.context.focusedColIndex}`);
  });
  test('old model loses absolute Enter/W selection after Atlas jump', () => {
    const f = fixture(); f.focus(12); f.key('Enter'); f.key('w');
    same(f.calls.opened, []); same(f.calls.watchlisted, []);
  });
  test('old resize remaps Atlas index 12 into hidden grid row', () => {
    const f = fixture(); f.focus(12); f.resize(4); same(f.position(), [3, 0]);
  });
} else {
  for (const cols of [2, 4, 5, 6]) {
    test(`all 13 films reachable, selected and end-capped at ${cols} columns`, () => {
      const f = fixture({ cols });
      for (let index = 0; index < films.length; index++) {
        same(f.position(), [0, index]);
        assert.equal(f.context.getActiveGridItem().id, films[index].id);
        f.key('Enter'); f.key(index % 2 ? 'W' : 'w'); f.key('ArrowRight');
      }
      same(f.position(), [0, 12]);
      f.key('ArrowRight'); same(f.position(), [0, 12]);
      same(f.calls.opened, films.map(item => item.id)); same(f.calls.watchlisted, films.map(item => item.id));
      for (let index = 11; index >= 0; index--) { f.key('ArrowLeft'); same(f.position(), [0, index]); }
      assert.equal(f.context.isSidebarFocused, false);
      f.key('ArrowLeft'); assert.equal(f.context.isSidebarFocused, true, 'left edge retains sidebar route');
      f.key('ArrowRight'); assert.equal(f.context.isSidebarFocused, false, 'sidebar can return');
      same(f.position(), [0, 0]);
    });
  }
  test('mouse/era index 12 maps to the actual Enter/W item', () => {
    const f = fixture(); f.focus(12);
    f.context.document.activeElement = { tagName: 'BUTTON', closest: () => null, getAttribute: () => null };
    f.key('Enter'); f.key('W');
    same(f.calls.opened, ['film-12']); same(f.calls.watchlisted, ['film-12']);
    f.key('ArrowLeft'); same(f.position(), [0, 11]);
  });
  test('Up/Down preserve focus throughout the single horizontal row', () => {
    const f = fixture();
    for (const index of [0, 5, 6, 12]) {
      f.focus(index); f.key('ArrowDown'); same(f.position(), [0, index]);
      f.key('ArrowUp'); same(f.position(), [0, index]);
    }
  });
  test('empty and one-film lists stay bounded with safe activation', () => {
    for (const items of [[], films.slice(0, 1)]) {
      const f = fixture({ items });
      for (const key of ['ArrowRight', 'ArrowDown', 'ArrowUp', 'Enter', 'w']) f.key(key);
      same(f.position(), [0, 0]);
      same(f.calls.opened, items.map(item => item.id)); same(f.calls.watchlisted, items.map(item => item.id));
      assert.equal(f.context.getActiveGridItem()?.id ?? null, items[0]?.id ?? null);
    }
  });
  test('search rebuilds the real filtered film list and resets Atlas focus', () => {
    const f = fixture(); f.focus(12); f.query('Film 1');
    same(f.position(), [0, 0]);
    same(f.context.filteredMovies.map(item => item.id), ['film-1', 'film-10', 'film-11', 'film-12']);
    for (let i = 0; i < 10; i++) f.key('ArrowRight');
    same(f.position(), [0, 3]); f.key('Enter'); same(f.calls.opened, ['film-12']);
    f.query('no-match'); f.key('Enter'); f.key('w');
    same(f.calls.opened, ['film-12']); same(f.calls.watchlisted, []);
    f.query(''); assert.equal(f.context.currentViewRows[0].items.length, 13); same(f.position(), [0, 0]);
  });
  test('typing and Escape preserve existing input priority and back routing', () => {
    const f = fixture(); f.query('Film 1'); f.input();
    for (const key of ['w', 'W', 'ArrowRight', 'Enter', 'Backspace', 'Delete']) assert.equal(f.key(key).prevented, false);
    same(f.position(), [0, 0]); same(f.calls.opened, []); same(f.calls.watchlisted, []);
    assert.equal(f.key('Escape').prevented, true);
    assert.equal(f.calls.blurred, 1); assert.equal(f.context.searchQuery, ''); assert.equal(f.calls.back, 0);
    f.key('Escape'); assert.equal(f.calls.back, 1);
    f.key('Backspace'); assert.equal(f.calls.back, 2);
  });
  test('global search, modal and sidebar keep priority over Atlas', () => {
    const f = fixture(); f.focus(12); f.context.document.querySelector = () => ({});
    assert.equal(f.key('ArrowLeft').prevented, false); same(f.position(), [0, 12]);
    f.context.document.querySelector = () => null;
    f.context.isSidebarFocused = true; f.context.focusedNavIndex = 1;
    f.key('ArrowDown'); assert.equal(f.context.focusedNavIndex, 2); same(f.position(), [0, 12]);
    f.key('Enter'); same(f.calls.activated, [2]); same(f.calls.opened, []);
    f.key('Escape'); assert.equal(f.context.isSidebarFocused, false); assert.equal(f.calls.back, 0);
    f.context.isGlobalSearchOpen = true; f.input();
    assert.equal(f.key('w').prevented, false); same(f.calls.watchlisted, []);
  });
  test('resize preserves absolute index 12 through 6 → 4 → 2 → 5 → 6', () => {
    const f = fixture(); f.focus(12);
    for (const cols of [4, 2, 5, 6]) {
      f.resize(cols); same(f.position(), [0, 12]);
      assert.equal(f.context.previousGridColumnCountRef.current, cols);
      assert.equal(f.context.getActiveGridItem().id, 'film-12');
    }
    f.key('Enter'); f.key('w'); same(f.calls.opened, ['film-12']); same(f.calls.watchlisted, ['film-12']);
  });
  test('selectedDirector changes invalidate the row memo with identical film arrays', () => {
    const f = fixture(); const movieList = f.context.filteredMovies;
    f.context.selectedDirector = { ...director, name: 'Another Director' };
    f.context.memoKey = 'rows'; f.context.currentViewRows = f.context.evaluateRows();
    assert.equal(f.context.currentViewRows[0].title, 'Another Director Filmografisi');
    assert.equal(f.context.currentViewRows[0].items, movieList);
    f.context.selectedDirector = null;
    f.context.currentViewRows = f.context.evaluateRows();
    same(f.context.currentViewRows.map(row => row.items.length), [6, 6, 1]);
  });
  for (const tab of ['movies', 'shows', 'directors', 'collections', 'watchlist']) {
    test(`${tab} archive retains grid chunks and resize selection`, () => {
      const f = fixture({ tab, selectedDirector: null });
      same(f.context.currentViewRows.map(row => row.items.length), [6, 6, 1]);
      f.context.focusedRowIndex = 1; f.context.focusedColIndex = 2;
      assert.equal(f.context.getActiveGridItem().id, 'film-8');
      f.resize(4); same(f.position(), [2, 0]);
      same(f.context.currentViewRows.map(row => row.items.length), [4, 4, 4, 1]);
      assert.equal(f.context.getActiveGridItem().id, 'film-8');
      f.key('ArrowDown'); same(f.position(), [3, 0]);
      f.key('ArrowUp'); same(f.position(), [2, 0]);
    });
  }
  test('home shelves retain their independent row and column on resize', () => {
    const f = fixture({ tab: 'home', selectedDirector: null });
    f.context.focusedRowIndex = 4; f.context.focusedColIndex = 8;
    f.resize(4); same(f.position(), [4, 8]);
  });
}
console.log(`${passed} targeted director-navigation checks passed (${path.relative(root, file)}).`);
