// Targeted component/IPC contracts: no browser, Electron window or build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync('src/components/PersonalSourcePicker.tsx', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true
} }).outputText;
const valueText = node => node == null || typeof node === 'boolean' ? ''
  : typeof node !== 'object' ? String(node) : (node.props?.children || []).flat(Infinity).map(valueText).join('');
function nodes(node) {
  return !node || typeof node !== 'object' ? [] : [node, ...(node.props?.children || []).flat(Infinity).flatMap(nodes)];
}
function mount(picker, request, overrides = {}) {
  const state = [], refs = [], cleanup = [], added = [], activity = [];
  let stateCursor = 0, refCursor = 0, mounted = false;
  const react = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    useState: initial => {
      const index = stateCursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], value => { state[index] = typeof value === 'function' ? value(state[index]) : value; }];
    },
    useRef: initial => refs[refCursor++] ||= { current: initial },
    useEffect: effect => { if (!mounted) cleanup.push(effect()); }
  };
  const exports = {};
  const context = {
    exports, AbortController, Error, fetch: request, window: { saliDesktop: picker ? { choosePersonalMedia: picker } : undefined },
    require: name => {
      if (name === 'react') return react;
      if (name === 'lucide-react') return new Proxy({}, { get: (_, key) => key });
      throw new Error(`Unexpected import ${name}`);
    }
  };
  vm.runInNewContext(compiled, context);
  const props = {
    context: { mediaKey: 'tmdb-tv-202:S02E03', tmdbId: 202, type: 'show', seasonNumber: 2, episodeNumber: 3 },
    onAdded: item => added.push(item), onStart: () => {}, onBusyChange: value => activity.push(value),
    onSelectEpisode: () => {}, ...overrides
  };
  return {
    added, activity, props,
    render() { stateCursor = refCursor = 0; const result = exports.PersonalSourcePicker(props); mounted = true; return result; },
    unmount() { cleanup.forEach(fn => fn?.()); }
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const click = (view, label) => {
  const button = nodes(view.render()).find(node => node.type === 'button' && valueText(node).includes(label));
  assert.ok(button, `${label} button exists`);
  assert.ok(!button.props.disabled, `${label} button is enabled`);
  button.props.onClick();
};

(async () => {
  const id = 'a'.repeat(32);
  const bound = { sourceLink: `personal:${id}`, savedSource: true, filename: 'movie.mkv', host: 'PC', matchSource: 'personal-media' };
  let requests = 0;
  const bind = async (url, init) => {
    requests++;
    assert.equal(url, `/api/personal-media/${id}/bind`);
    const body = JSON.parse(init.body);
    assert.equal(body.tmdbId, 202); assert.equal(body.type, 'show');
    assert.equal(body.seasonNumber, 2); assert.equal(body.episodeNumber, 3);
    assert.ok(!('path' in body) && !('token' in body));
    return { ok: true, json: async () => bound };
  };
  for (const folder of [false, true]) {
    const view = mount(async value => { assert.equal(value, folder); return { ids: [id] }; }, bind);
    click(view, folder ? 'BDMV' : "PC'den"); await flush();
    assert.equal(view.added[0], bound);
    assert.match(valueText(view.render()), /kaydedildi/);
    assert.deepEqual(view.activity, [true, false]);
    view.unmount();
  }
  const cancelled = mount(async () => ({ cancelled: true }), () => { throw Error('Cancelled picker must not call backend'); });
  click(cancelled, "PC'den"); await flush();
  assert.equal(cancelled.added.length, 0);
  assert.equal(nodes(cancelled.render()).filter(node => node.props.role === 'alert').length, 0);
  assert.match(valueText(cancelled.render()), /iptal edildi/);

  const many = mount(async () => ({ ids: [id, 'b'.repeat(32)] }), async (url, init) => url === '/api/personal-media'
    ? { ok: true, json: async () => ({ items: [{ id, title: 'Main feature', filename: '00900.m2ts', bytes: 10 }] }) }
    : bind(url, init));
  click(many, 'BDMV'); await flush(); assert.equal(many.added.length, 0, 'multi-clip folder must not auto-bind');
  click(many, 'Main feature'); await flush(); assert.equal(many.added.length, 1);

  for (const [picker, request, message] of [
    [async () => { throw Error('ENOENT'); }, bind, /Dosyaya erişilemiyor/],
    [async () => ({ ids: [id] }), async () => { throw Error('Failed to fetch'); }, /servisine ulaşılamadı/],
    [async () => ({ ids: [id] }), async () => ({ ok: false, json: async () => ({ error: 'Dosya taşınmış veya disk bağlı değil.' }) }), /Dosya taşınmış/],
    [async () => ({ ids: [] }), bind, /kaydedilemedi/]
  ]) {
    const view = mount(picker, request);
    click(view, "PC'den"); await flush();
    assert.match(valueText(view.render()), message); assert.equal(view.added.length, 0);
  }
  let finish;
  const stale = mount(() => new Promise(resolve => { finish = resolve; }), () => { throw Error('closed picker must not bind'); });
  click(stale, "PC'den"); stale.unmount(); finish({ ids: [id] }); await flush(); assert.equal(stale.added.length, 0);
  const noEpisode = mount(async () => { throw Error('Missing episode must not pick'); }, bind, { context: { mediaKey: 'show', type: 'show' } });
  assert.ok(nodes(noEpisode.render()).find(node => node.type === 'button' && valueText(node).includes("PC'den")).props.disabled);
  assert.equal(mount(null, bind).render(), null, 'no browser upload experience');

  // Execute the existing IPC handler with a mocked native dialog, not Electron UI.
  const main = fs.readFileSync('desktop/main.cjs', 'utf8');
  const handlerCode = main.slice(main.indexOf('ipcMain.handle("personal-media:choose"'), main.indexOf('ipcMain.handle("personal-media:drop"'));
  const trustedCode = main.slice(main.indexOf('const assertTrustedMainRenderer ='), main.indexOf('ipcMain.handle("desktop:get-state"'));
  let choose, cancelledDialog = false, registered = 0, dialogOptions;
  let selectedFiles = ['C:/test/chosen.mkv'];
  const registrations = [];
  const sender = {};
  vm.runInNewContext(trustedCode + handlerCode, {
    path: require('node:path').posix,
    mainWindow: { isDestroyed: () => false, webContents: sender },
    ipcMain: { handle: (_, fn) => { choose = fn; } },
    dialog: { showOpenDialog: async (_, options) => {
      dialogOptions = options;
      assert.ok(options.properties.includes('openFile'), 'files must stay visible');
      assert.ok(!options.properties.includes('openDirectory'), 'Windows directory-only mode hides files');
      return { canceled: cancelledDialog, filePaths: selectedFiles };
    } },
    backendModule: { personalMediaLibrary: { register: async (selected, folder) => {
      registered++; registrations.push({ selected, folder }); return { ids: [id], added: 1, truncated: false };
    } } }
  });
  await assert.rejects(() => choose({ sender: {} }), /Yetkisiz/);
  cancelledDialog = true; assert.equal((await choose({ sender })).cancelled, true); assert.equal(registered, 0);
  cancelledDialog = false;
  const result = await choose({ sender }); assert.equal(result.ids[0], id); assert.equal(result.openId, id);
  assert.deepEqual(registrations.pop(), { selected: 'C:/test/chosen.mkv', folder: false });
  assert.ok(dialogOptions.filters[0].extensions.includes('bdmv'));
  selectedFiles = ['C:/test/BDMV/index.bdmv'];
  await choose({ sender }, true);
  assert.deepEqual(registrations.pop(), { selected: 'C:/test/BDMV', folder: true });
  assert.equal(dialogOptions.filters[0].extensions[0], '*', 'folder contents include all file types');
  assert.equal(dialogOptions.properties.length, 1, 'folder-content picker selects one file');
  selectedFiles = ['C:/test/BDMV/index.bdmv', 'C:/test/BDMV/MovieObject.bdmv'];
  const beforeDuplicate = registered;
  await choose({ sender }, false);
  assert.equal(registered, beforeDuplicate + 1, 'two Blu-ray markers scan their folder once');
  assert.deepEqual(registrations.pop(), { selected: 'C:/test/BDMV', folder: true });
  selectedFiles = ['C:/test/BDMV/STREAM/00900.m2ts'];
  await choose({ sender }, false);
  assert.deepEqual(registrations.pop(), { selected: selectedFiles[0], folder: false });
  await choose({ sender }, true);
  assert.deepEqual(registrations.pop(), { selected: 'C:/test/BDMV/STREAM', folder: true });
  assert.ok(!JSON.stringify(result).includes('C:/'), 'IPC result must contain IDs rather than paths');
  console.log('Personal Source Picker: file/BDMV binding, multi-file choice, context, cancellation, errors, unmount and trusted IPC passed.');
})().catch(error => { console.error(error); process.exitCode = 1; });
