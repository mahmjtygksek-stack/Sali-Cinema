// Exercise the active token helper and route handlers without network/config access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const ts = require('typescript');

const source = process.argv[2] === '--asar'
  ? require('@electron/asar').extractFile(process.argv[3], 'server.mjs').toString('utf8')
  : fs.readFileSync('server.mjs', 'utf8');
const tree = ts.createSourceFile('server.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const declarations = new Map();
const routes = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
    declarations.set(node.name.text, node.initializer.getText(tree));
  }
  if (ts.isCallExpression(node) && node.expression.getText(tree) === 'app.post'
      && ts.isStringLiteral(node.arguments[0])) {
    routes.set(node.arguments[0].text, node.arguments.at(-1).getText(tree));
  }
  ts.forEachChild(node, visit);
}
visit(tree);
const environment = { REAL_DEBRID_TOKEN: ' configured-token ' };
const compile = (text, globals) => {
  assert.ok(text, 'active function exists');
  return vm.runInNewContext(`(${text})`, { AbortController, ...globals });
};
const selectToken = compile(declarations.get('getBearerToken'), { process: { env: environment } });
let checks = 0;
function checkSelection(input, expected) {
  assert.equal(selectToken(input), expected);
  checks++;
}
function response() {
  return Object.assign(new EventEmitter(), { code: 200, payload: null, writableEnded: false,
    status(code) { this.code = code; return this; },
    json(payload) { this.payload = payload; this.writableEnded = true; return this; } });
}
const request = body => Object.assign(new EventEmitter(), { body });

(async () => {
  checkSelection(' manual-token ', 'manual-token');
  for (const value of [undefined, null, '', ' \t\n ', {}, [], 42, false]) {
    checkSelection(value, 'configured-token');
  }
  environment.REAL_DEBRID_TOKEN = '';
  checkSelection(undefined, '');
  checkSelection(' manual-token ', 'manual-token');
  environment.REAL_DEBRID_TOKEN = '   ';
  checkSelection('', '');
  environment.REAL_DEBRID_TOKEN = ' configured-token ';

  const calls = [];
  let rejectSource = false;
  let remembered = 0;
  const payload = { streamUrl: '/fixture/stream', filename: 'Fixture.mkv' };
  const resolve = compile(routes.get('/api/real-debrid/resolve'), {
    getBearerToken: selectToken,
    isTrustedPlaybackRelayUrl: () => false,
    createPersonalMediaPayload: async () => payload,
    resolveRealDebridSource: async input => {
      calls.push(input);
      if (rejectSource) throw Object.assign(new Error('bad_token'), { status: 401 });
      return payload;
    },
    rememberSourceBinding: () => { remembered++; return true; }
  });
  for (const [token, expected] of [[' manual-token ', 'manual-token'], ['', 'configured-token'],
    ['  ', 'configured-token'], [undefined, 'configured-token']]) {
    const res = response();
    await resolve(request({ link: 'https://fixture.invalid/file', token, remember: false,
      type: 'show', mediaKey: 'fixture:S02E03', seasonNumber: 2, episodeNumber: 3 }), res);
    assert.equal(res.code, 200);
    assert.equal(calls.at(-1).token, expected);
    assert.equal(calls.at(-1).seasonNumber, 2);
    assert.equal(calls.at(-1).episodeNumber, 3);
    checks++;
  }
  rejectSource = true;
  const rejected = response();
  const beforeReject = calls.length;
  await resolve(request({ link: 'https://fixture.invalid/file', token: 'invalid-manual-token', remember: false }), rejected);
  assert.equal(rejected.code, 401);
  assert.equal(calls.length, beforeReject + 1, 'an invalid manual token must not silently switch accounts');
  assert.equal(calls.at(-1).token, 'invalid-manual-token');
  checks++;
  const personal = response();
  await resolve(request({ link: `personal:${'a'.repeat(32)}` }), personal);
  assert.equal(personal.code, 200);
  assert.equal(calls.length, beforeReject + 1, 'personal media bypasses RD');
  assert.equal(remembered, 0);
  checks++;

  const cloudCalls = [];
  const search = compile(routes.get('/api/real-debrid/search'), {
    getBearerToken: selectToken, getSourceBindings: () => [],
    personalMediaLibrary: { sources: () => [] }, resolveLocalLibraryMedia: async () => null,
    resolveCloudMedia: async input => { cloudCalls.push(input); return payload; },
    isLikelyCorrectSource: () => true, console: { warn() {} }
  });
  for (const [token, expected] of [[' manual-token ', 'manual-token'], ['  ', 'configured-token']]) {
    const res = response();
    await search({ body: { title: 'Fixture', token, seasonNumber: 2, episodeNumber: 3 } }, res);
    assert.equal(res.code, 200);
    assert.equal(cloudCalls.at(-1).token, expected);
    assert.equal(cloudCalls.at(-1).episodeNumber, 3);
    checks++;
  }
  environment.REAL_DEBRID_TOKEN = '';
  const missing = response();
  await search({ body: { title: 'Fixture' } }, missing);
  assert.equal(missing.code, 401);
  assert.equal(cloudCalls.length, 2, 'missing tokens do not reach RD');
  checks++;
  environment.REAL_DEBRID_TOKEN = ' configured-token ';

  const refreshCalls = [];
  const refresh = compile(declarations.get('refreshStreamSession'), {
    getBearerToken: selectToken,
    unrestrictLink: async input => { refreshCalls.push(input); return { download: 'https://fixture.invalid/refreshed' }; },
    durationCache: new Map(), subtitleTrackCache: new Map(), audioTrackCache: new Map(),
    mediaInfoCache: new Map(), mediaInfoProbePromises: new Map()
  });
  for (const [token, expected] of [['manual-token', 'manual-token'], [undefined, 'configured-token']]) {
    const session = { refresh: { kind: 'link', link: 'https://fixture.invalid/file', token },
      url: 'https://fixture.invalid/old', stats: { refreshCount: 0 }, metadata: {} };
    assert.equal(await refresh(session), true);
    assert.equal(refreshCalls.at(-1).token, expected);
    assert.equal(session.stats.refreshCount, 1);
    assert.equal(session.refreshPromise, null);
    checks++;
  }
  assert.equal(environment.REAL_DEBRID_TOKEN, ' configured-token ', 'manual use must not overwrite configuration');
  console.log(`RD token priority: ${checks} targeted cases PASS (no real credentials/network).`);
})().catch(error => { console.error(error); process.exitCode = 1; });
