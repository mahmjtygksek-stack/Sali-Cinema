import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';

const MB = 1024 * 1024;
const runtime = fs.mkdtempSync(path.join(os.tmpdir(), 'sali-cache-regression-'));
const data = Buffer.alloc(64 * MB);
for (let i = 0; i < 64; i++) data.fill(i, i * MB, (i + 1) * MB);
const requests = [];
const schedules = new Map();
let offline = false;
const origin = http.createServer((req, res) => {
  const match = String(req.headers.range || '').match(/^bytes=(\d+)-(\d*)$/);
  const start = Number(match?.[1] || 0);
  const end = Math.min(data.length - 1, Number(match?.[2] || data.length - 1));
  requests.push({ url: req.url, start, end, bytes: end - start + 1 });
  if (offline) { res.writeHead(503); res.end('offline'); return; }
  const ignored = req.url.startsWith('/ignored');
  const schedule = schedules.get(req.url);
  const wrong = req.url.startsWith('/wrong') || (schedule?.invalidFirst && start === 0);
  const wrongSize = req.url.startsWith('/size');
  const missing = req.url.startsWith('/missing');
  res.writeHead(ignored ? 200 : 206, {
    'Content-Type': 'video/x-matroska', 'Accept-Ranges': 'bytes',
    'Content-Length': ignored ? data.length : end - start + 1,
    ...(!ignored && !missing ? { 'Content-Range': `bytes ${wrong ? start + 1 : start}-${end}/${wrongSize ? data.length + 1 : data.length}` } : {})
  });
  if (schedule && start < schedule.end) {
    schedule.started.push(start);
    schedule.active += 1;
    schedule.peak = Math.max(schedule.peak, schedule.active);
    res.once('close', () => { schedule.active -= 1; });
    if (schedule.hold || (schedule.invalidFirst && start > 0)) {
      res.flushHeaders();
      if (schedule.started.length >= 4) schedule.releaseFirst?.();
      return;
    }
    if (start === 0) {
      let released = false;
      const timer = setTimeout(() => schedule.releaseFirst(), 1000);
      res.once('close', () => clearTimeout(timer));
      schedule.releaseFirst = () => {
        if (released || res.destroyed) return;
        released = true;
        clearTimeout(timer);
        schedule.startedBeforeFirst = schedule.started.length;
        res.end(data.subarray(start, end + 1));
      };
      if (schedule.started.length >= 4) schedule.releaseFirst();
    } else {
      if (schedule.started.length >= 4) schedule.releaseFirst?.();
      const timer = setTimeout(() => res.end(data.subarray(start, end + 1)), 20);
      res.once('close', () => clearTimeout(timer));
    }
    return;
  }
  if (req.url.startsWith('/cancel')) {
    let cursor = start;
    const timer = setInterval(() => {
      const next = Math.min(end + 1, cursor + 64 * 1024);
      res.write(data.subarray(cursor, next));
      cursor = next;
      if (cursor > end) { clearInterval(timer); res.end(); }
    }, 10);
    res.once('close', () => clearInterval(timer));
    return;
  }
  // A small delay makes two consumers overlap on the same in-flight block.
  const timer = setTimeout(() => res.end(ignored ? data : data.subarray(start, end + 1)), 20);
  res.once('close', () => clearTimeout(timer));
});
let backend;
try {
  await new Promise(resolve => origin.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, { NODE_ENV: 'production', PORT: '33435', HOST: '127.0.0.1',
    SALI_RUNTIME_ROOT: runtime, SALI_CACHE_ROOT: path.join(runtime, 'cache'),
    STREAM_CACHE_ROOT: path.join(runtime, 'cache', 'blocks'), LOCAL_LIBRARY_ENABLED: '0',
    STREAM_CACHE_FOREGROUND_CONCURRENCY: '4' });
  backend = await import('../server.mjs');
  const create = filename => backend.createStreamSession(`http://127.0.0.1:${origin.address().port}/${filename}`,
    { filename, filesize: data.length, matchSource: 'regression', videoBitRate: 20_000_000 });
  const read = async (session, start, end, transport = 'cache', agent = 'Sali-Test', priority = '') => {
    const response = await fetch(`http://127.0.0.1:33435/api/real-debrid/stream/${session}?transport=${transport}${priority ? `&priority=${priority}` : ''}`, {
      headers: { Range: `bytes=${start}-${end}`, 'User-Agent': agent }, signal: AbortSignal.timeout(15_000)
    });
    return { status: response.status, body: Buffer.from(await response.arrayBuffer()), headers: response.headers };
  };
  const expectData = (response, start, end) => {
    assert.equal(response.status, 206);
    assert.equal(response.body.length, end - start + 1);
    assert.equal(createHash('sha256').update(response.body).digest('hex'),
      createHash('sha256').update(data.subarray(start, end + 1)).digest('hex'));
  };
  const scheduled = (filename, end, options = {}) => {
    const state = { started: [], active: 0, peak: 0, end, ...options };
    schedules.set(`/${filename}`, state);
    return { session: create(filename), state };
  };
  const waitFor = async (predicate, message) => {
    const deadline = Date.now() + 3000;
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(predicate(), message);
  };
  const cold = scheduled('schedule-cold.mkv', 32 * MB);
  const coldResponse = await read(cold.session, 0, 32 * MB - 1);
  expectData(coldResponse, 0, 32 * MB - 1);
  assert.equal(cold.state.startedBeforeFirst, 4, 'lookahead must start while the first cold block is held');
  assert.equal(cold.state.peak, 4, 'the first block must occupy one of the four request slots');
  assert.equal(coldResponse.headers.get('x-sali-cache-streams'), '4');

  const background = scheduled('schedule-background.mkv', 8 * MB);
  expectData(await read(background.session, 0, 8 * MB - 1, 'cache', 'Background', 'background'), 0, 8 * MB - 1);
  assert.equal(background.state.startedBeforeFirst, 1, 'background requests must retain serialized first-block delivery');

  const coldCancel = scheduled('schedule-client-cancel.mkv', 16 * MB, { hold: true });
  const coldController = new AbortController();
  const coldCancelled = fetch(`http://127.0.0.1:33435/api/real-debrid/stream/${coldCancel.session}`, {
    headers: { Range: `bytes=0-${16 * MB - 1}` }, signal: coldController.signal
  }).then(() => 'response', () => 'cancelled');
  await waitFor(() => coldCancel.state.started.length === 4, 'cold foreground window must start before headers are delivered');
  coldController.abort();
  assert.equal(await coldCancelled, 'cancelled');
  await waitFor(() => coldCancel.state.active === 0, 'client cancellation must close every early lookahead request');
  assert.equal(coldCancel.state.started.length, 4, 'cancelled delivery must not schedule replacement blocks');

  const coldSeek = scheduled('schedule-seek-cancel.mkv', 16 * MB, { hold: true });
  const coldSeekCancelled = fetch(`http://127.0.0.1:33435/api/real-debrid/stream/${coldSeek.session}`, {
    headers: { Range: `bytes=0-${16 * MB - 1}`, 'User-Agent': 'Cold-Seek-Player' }, signal: AbortSignal.timeout(5000)
  }).then(() => 'response', () => 'cancelled');
  await waitFor(() => coldSeek.state.started.length === 4, 'cold seek fixture must have a full early window');
  expectData(await read(coldSeek.session, 32 * MB, 33 * MB - 1, 'cache', 'Cold-Seek-Player'), 32 * MB, 33 * MB - 1);
  assert.equal(await coldSeekCancelled, 'cancelled', 'a distant seek must cancel the old response before its first bytes');
  await waitFor(() => coldSeek.state.active === 0, 'a distant seek must close every early lookahead request');

  const coldInvalid = scheduled('schedule-invalid.mkv', 16 * MB, { invalidFirst: true });
  const coldInvalidResponse = await read(coldInvalid.session, 0, 16 * MB - 1);
  assert.equal(coldInvalid.state.startedBeforeFirst, 4, 'invalid first range must be checked with lookahead already active');
  assert.equal(coldInvalidResponse.status, 502);
  assert.match(coldInvalidResponse.headers.get('content-type'), /text\/plain/);
  await waitFor(() => coldInvalid.state.active === 0, 'first-range failure must close every early lookahead request');

  const short = create('short.mkv');
  expectData(await read(short, 32 * MB + 123, 33 * MB + 456), 32 * MB + 123, 33 * MB + 456);
  const beforeShortRepeat = requests.length;
  expectData(await read(short, 32 * MB + 123, 33 * MB + 456), 32 * MB + 123, 33 * MB + 456);
  assert.equal(requests.length, beforeShortRepeat, 'short repeat must not access the origin');

  const seek = create('seek.mkv');
  expectData(await read(seek, 32 * MB, 48 * MB - 1), 32 * MB, 48 * MB - 1);
  const beforeSeekRepeat = requests.length;
  expectData(await read(seek, 32 * MB, 48 * MB - 1), 32 * MB, 48 * MB - 1);
  const repeatedBytes = requests.slice(beforeSeekRepeat)
    .filter(r => r.url === '/seek.mkv' && r.start >= 32 * MB && r.end < 48 * MB)
    .reduce((sum, r) => sum + r.bytes, 0);
  assert.equal(repeatedBytes, 0, 'repeating a seek must not redownload the lead or overlapping blocks');

  const shared = create('shared.mkv');
  const [a, b] = await Promise.all([
    read(shared, 8 * MB, 9 * MB - 1, 'cache', 'PC'),
    read(shared, 8 * MB + 100, 9 * MB, 'cache', 'Android')
  ]);
  expectData(a, 8 * MB, 9 * MB - 1);
  expectData(b, 8 * MB + 100, 9 * MB);
  assert.equal(requests.filter(r => r.url === '/shared.mkv').length, 1, 'clients must share an in-flight block');

  const cancelSession = create('cancel-shared.mkv');
  const cancelController = new AbortController();
  const abortedClient = fetch(`http://127.0.0.1:33435/api/real-debrid/stream/${cancelSession}`, {
    headers: { Range: `bytes=${8 * MB}-${9 * MB - 1}`, 'User-Agent': 'Cancel-PC' }, signal: cancelController.signal
  });
  const survivingClient = read(cancelSession, 8 * MB, 9 * MB - 1, 'cache', 'Surviving-Android');
  const firstClient = await abortedClient;
  const reader = firstClient.body.getReader();
  await reader.read();
  cancelController.abort();
  await reader.cancel().catch(() => undefined);
  expectData(await survivingClient, 8 * MB, 9 * MB - 1);
  assert.equal(requests.filter(r => r.url === '/cancel-shared.mkv').length, 1);

  const replaceSession = create('cancel-replace.mkv');
  const oldResponse = await fetch(`http://127.0.0.1:33435/api/real-debrid/stream/${replaceSession}`, {
    headers: { Range: `bytes=0-${16 * MB - 1}`, 'User-Agent': 'Same-Player' }
  });
  const oldFinished = oldResponse.arrayBuffer().then(() => 'completed', () => 'cancelled');
  expectData(await read(replaceSession, 32 * MB, 33 * MB - 1, 'cache', 'Same-Player'), 32 * MB, 33 * MB - 1);
  assert.equal(await oldFinished, 'cancelled', 'new seek must close the abandoned response');

  const invalidResponses = [];
  for (const mode of ['ignored', 'wrong', 'size', 'missing']) {
    for (const transport of ['cache', 'direct']) {
      const session = create(`${mode}-${transport}.mkv`);
      const response = await read(session, 4 * MB, 4 * MB + 65535, transport);
      assert.equal(response.status, 502, `${mode}/${transport} must reject invalid range data`);
      assert.match(response.headers.get('content-type'), /text\/plain/);
      invalidResponses.push(`${mode}/${transport}`);
    }
  }
  // Successfully cached bytes remain usable when the origin is unavailable.
  offline = true;
  expectData(await read(short, 32 * MB + 123, 33 * MB + 456), 32 * MB + 123, 33 * MB + 456);
  console.log(JSON.stringify({ ok: true, shortRepeatNetworkRequests: 0,
    coldFirstBlockOverlap: true, maximumColdForegroundRequests: cold.state.peak,
    backgroundFirstBlockUnchanged: true, coldClientCancellation: true,
    coldSeekCancellation: true, coldInvalidRangeCancellation: true,
    seekRepeatNetworkBytes: repeatedBytes, sharedOriginRequests: 1, invalidResponses,
    sharedClientCancellation: true, staleSeekCancellation: true, offlineCachedPlayback: true }, null, 2));
} finally {
  backend?.httpServer.closeAllConnections?.();
  if (backend) await new Promise(resolve => backend.httpServer.close(resolve));
  origin.closeAllConnections?.();
  await new Promise(resolve => origin.close(resolve));
  fs.rmSync(runtime, { recursive: true, force: true });
}
