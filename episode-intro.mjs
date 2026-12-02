import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

// Algorithm 1 is Chromaprint TEST2, without silence trimming. Timing comes from
// acoustid/chromaprint src/fingerprinter_configuration.{cpp,h}: 4096 FFT, hop
// floor(4096/3), five chroma coefficients and maximum classifier width 16.
export const FINGERPRINT_STEP = 1365 / 11025;
export const FINGERPRINT_DELAY = (19 * 1365 + 2731) / 11025;
export const INTRO_LIMITS = Object.freeze({ opening: 600, minimum: 10, audioMinimum: 25, maximum: 180,
  frames: 4900, records: 128, bytes: 4 * 1024 * 1024, leaseMs: 25_000, extractionMs: 45_000 });
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const hashKey = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const round = value => Math.round(value * 1000) / 1000;
const abortError = () => Object.assign(new Error('Intro analysis cancelled'), { name: 'AbortError' });

export function introEpisodeContext(contextKey) {
  const match = typeof contextKey === 'string' && /^show:([1-9]\d*):(0|[1-9]\d*):([1-9]\d*)$/.exec(contextKey);
  if (!match || match.slice(1).some(value => !Number.isSafeInteger(Number(value)))) return null;
  return { episodeKey: hash(contextKey), seasonKey: hash(`show:${match[1]}:${match[2]}`) };
}

export function introSourceKey(contextKey, identity, version) {
  return introEpisodeContext(contextKey) && typeof identity === 'string' && identity && version
    ? hash([contextKey, identity, version]) : '';
}

export function isPotentialPhysicalPath(file) {
  return typeof file === 'string' && file.length <= 32768 && path.isAbsolute(file)
    && !/^(?:[a-z][a-z\d+.-]*:\/\/|[zZ]:[\\/]|\\\\|\/\/|\/proc\/|\/sys\/|\/dev\/)/.test(file);
}

export function readIntroFileVersion(file) {
  if (!isPotentialPhysicalPath(file)) return null;
  try {
    const info = fs.statSync(file);
    return info.isFile() && info.size > 0 && info.size <= 80 * 1024 ** 3
      ? { size: info.size, modifiedAt: info.mtimeMs } : null;
  } catch { return null; }
}

export function sameIntroFileVersion(a, b) {
  return Boolean(a && b && a.size === b.size && a.modifiedAt === b.modifiedAt);
}

export function validIntro(intro, duration) {
  return Boolean(intro && finite(intro.start) && finite(intro.end) && finite(intro.confidence)
    && intro.start >= 0 && intro.start <= INTRO_LIMITS.opening && intro.end > intro.start
    && intro.end - intro.start >= INTRO_LIMITS.minimum && intro.end - intro.start <= INTRO_LIMITS.maximum
    && finite(duration) && duration > intro.end && intro.end <= Math.min(INTRO_LIMITS.opening, duration * 0.25)
    && ['chapter', 'audio-fingerprint'].includes(intro.source) && intro.confidence >= 0.9 && intro.confidence <= 1);
}

export function findChapterIntro(chapters, duration) {
  if (!Array.isArray(chapters) || chapters.length > 512 || !finite(duration) || duration <= 0) return null;
  const matches = [];
  for (let index = 0; index < chapters.length; index++) {
    const chapter = chapters[index];
    if (!chapter || typeof chapter.title !== 'string' || chapter.title.length > 256) continue;
    const title = chapter.title.normalize('NFKC').toLowerCase().trim();
    // Explicit labels only. A numbered chapter, subtitle gap or a show name is
    // never intro evidence; end credits and recaps have their own meaning.
    if (!/^(?:intro(?:duction)?|opening(?:\s+(?:credits|titles|theme|sequence))?|title\s+sequence|main\s+titles|açılış(?:\s+jeneriği)?|acilis(?:\s+jenerigi)?|giriş\s+jeneriği|giris\s+jenerigi)(?:\s*[-:–]\s*[^\r\n]{1,100})?$/iu.test(title)
      || /\b(?:end|ending|outro|recap|previously|next|final|closing)\b|kapanış|kapanis|özet|ozet/iu.test(title)) continue;
    const start = chapter.startTime ?? chapter.start ?? chapter.time;
    const end = chapter.endTime ?? chapter.end ?? chapters[index + 1]?.time ?? chapters[index + 1]?.startTime ?? duration;
    const intro = { start, end, source: 'chapter', confidence: 0.99 };
    const previous = chapters[index - 1], next = chapters[index + 1];
    const previousStart = previous?.startTime ?? previous?.start ?? previous?.time;
    const previousEnd = previous?.endTime ?? previous?.end;
    const nextStart = next?.startTime ?? next?.start ?? next?.time;
    if (validIntro(intro, duration)
      && (!previous || (finite(previousStart) && previousStart < start && (!finite(previousEnd) || previousEnd <= start + 0.05)))
      && (!next || (finite(nextStart) && nextStart >= end - 0.05))) matches.push(intro);
  }
  // Conflicting labels are safer to leave unavailable.
  return matches.length === 1 ? matches[0] : null;
}

export function hamming32(a, b) {
  let value = (a ^ b) >>> 0;
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return (((value + (value >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function diverse(frames, start = 0, end = frames.length) {
  const counts = new Map();
  let changes = 0, maximum = 0;
  for (let i = start; i < end; i++) {
    const count = (counts.get(frames[i]) || 0) + 1;
    counts.set(frames[i], count); maximum = Math.max(maximum, count);
    if (i > start) changes += hamming32(frames[i], frames[i - 1]);
  }
  return end - start >= 50 && counts.size >= 30 && maximum / (end - start) < 0.12 && changes / (end - start) >= 0.6;
}

function validFrames(frames) {
  return Array.isArray(frames) && frames.length >= 200 && frames.length <= INTRO_LIMITS.frames
    && frames.every(value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff);
}

// Offset voting is bounded and tolerant of changed bits. Contiguous near-Hamming
// matches, informative frames and different surrounding material are all needed.
export function matchIntroFingerprints(current, reference) {
  if (!validFrames(current) || !validFrames(reference) || !diverse(current) || !diverse(reference)
    || hash(current) === hash(reference)) return [];
  const buckets = new Map();
  for (let j = 0; j < reference.length; j++) for (let band = 0; band < 4; band++) {
    const key = band * 256 + ((reference[j] >>> (band * 8)) & 255);
    const positions = buckets.get(key) || [];
    if (positions.length < 64) positions.push(j);
    buckets.set(key, positions);
  }
  const votes = new Map();
  for (let i = 0; i < current.length; i += 3) for (let band = 0; band < 4; band++) {
    const positions = buckets.get(band * 256 + ((current[i] >>> (band * 8)) & 255)) || [];
    for (const j of positions) if (hamming32(current[i], reference[j]) <= 5) {
      const offset = j - i;
      votes.set(offset, (votes.get(offset) || 0) + 1);
    }
  }
  const offsets = [...votes].filter(([, count]) => count >= 20).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const candidates = [];
  for (const [offset] of offsets) {
    const begin = Math.max(0, -offset), finish = Math.min(current.length, reference.length - offset);
    let runStart = -1, lastGood = -1, misses = 0, errors = 0, good = 0;
    const flush = () => {
      if (runStart < 0) return;
      const end = lastGood + 1, span = end - runStart;
      const seconds = span * FINGERPRINT_STEP;
      if (seconds >= INTRO_LIMITS.audioMinimum + FINGERPRINT_DELAY && seconds <= INTRO_LIMITS.maximum
        && good / span >= 0.9 && errors / good <= 3.5 && diverse(current, runStart, end)
        // A match truncated by the ten-minute scan is not a known intro end.
        && end < current.length - 12 && end + offset < reference.length - 12) {
        let exterior = 0, different = 0;
        for (let i = begin; i < finish; i += 3) if (i < runStart - 5 || i > end + 5) {
          exterior++; if (hamming32(current[i], reference[i + offset]) >= 9) different++;
        }
        if (exterior >= 15 && different / exterior >= 0.6) candidates.push({
          // Keep the uncertain filter support inside the intro, so seeking can
          // leave some theme audio but never skip dialogue after the intro.
          start: round(runStart * FINGERPRINT_STEP + FINGERPRINT_DELAY),
          end: round(end * FINGERPRINT_STEP), score: 1 - errors / (good * 32), offset
        });
      }
      runStart = -1; lastGood = -1; misses = 0; errors = 0; good = 0;
    };
    for (let i = begin; i < finish; i++) {
      const distance = hamming32(current[i], reference[i + offset]);
      if (distance <= 6) {
        if (runStart < 0) runStart = i;
        lastGood = i; misses = 0; good++; errors += distance;
      } else if (runStart >= 0 && ++misses > 6) flush();
    }
    flush();
  }
  // Neighboring offset votes describe the same interval, not extra evidence.
  return candidates.sort((a, b) => b.score - a.score).filter((candidate, index, all) =>
    !all.slice(0, index).some(other => Math.abs(other.start - candidate.start) < 3 && Math.abs(other.end - candidate.end) < 3));
}

export function findFingerprintConsensus(current, references) {
  if (!current || !validFrames(current.frames) || !hashKey(current.episodeKey) || !hashKey(current.seasonKey)) return null;
  const matches = [], episodes = new Set([current.episodeKey]), fingerprints = new Set([hash(current.frames)]);
  for (const reference of references.slice(0, INTRO_LIMITS.records)) {
    if (!reference || reference.seasonKey !== current.seasonKey || !hashKey(reference.episodeKey)
      || episodes.has(reference.episodeKey) || !validFrames(reference.frames)) continue;
    const fingerprintHash = hash(reference.frames);
    if (fingerprints.has(fingerprintHash)) continue;
    const candidates = matchIntroFingerprints(current.frames, reference.frames);
    // Multiple disjoint repeated sequences are ambiguous, even at high scores.
    if (candidates.length !== 1) continue;
    episodes.add(reference.episodeKey); fingerprints.add(fingerprintHash);
    matches.push({ ...candidates[0], episodeKey: reference.episodeKey });
  }
  if (matches.length < 2) return null;
  const groups = matches.map(match => matches.filter(other =>
    Math.abs(other.start - match.start) <= 2 && Math.abs(other.end - match.end) <= 2));
  const winners = groups.filter(group => group.length >= 2);
  if (!winners.length || winners.some(group => Math.abs(group[0].start - winners[0][0].start) > 2
    || Math.abs(group[0].end - winners[0][0].end) > 2)) return null;
  const group = winners[0];
  const intro = { start: Math.max(...group.map(match => match.start)), end: Math.min(...group.map(match => match.end)),
    source: 'audio-fingerprint', confidence: round(Math.min(0.99, ...group.map(match => match.score))) };
  return intro.confidence >= 0.92 && intro.end - intro.start >= INTRO_LIMITS.audioMinimum && validIntro(intro, current.duration)
    ? intro : null;
}

function analyseSeason(records, seasonKey, sourceKey, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const worker = new Worker(new URL(import.meta.url), { workerData: { episodeIntroAnalysis: true, records, seasonKey, sourceKey },
      resourceLimits: { maxOldGenerationSizeMb: 48 }, name: 'episode-intro-match' });
    let settled = false;
    const finish = (error, result) => {
      if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      void worker.terminate(); error ? reject(error) : resolve(result);
    };
    const abort = () => finish(abortError());
    const timer = setTimeout(() => finish(new Error('Intro match timed out')), 30_000);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    worker.once('message', result => finish(null, result));
    worker.once('error', error => finish(error));
    worker.once('exit', code => { if (!settled) finish(new Error(`Intro worker exit ${code}`)); });
  });
}

if (!isMainThread && workerData?.episodeIntroAnalysis === true) {
  const records = workerData.records.filter(record => record.frames && record.seasonKey === workerData.seasonKey).slice(-24);
  // Keep CPU work bounded even for a large season. Include the just-observed
  // source first, plus the two early episodes that may now gain consensus.
  const pending = records.filter(record => !record.intro).sort((a, b) =>
    Number(b.sourceKey === workerData.sourceKey) - Number(a.sourceKey === workerData.sourceKey)).slice(0, 4);
  const results = pending.map(record => ({ sourceKey: record.sourceKey,
    intro: findFingerprintConsensus(record, records) })).filter(result => result.intro);
  parentPort.postMessage(results);
}

function runBinary(binary, args, { signal, timeoutMs = 6000, maximum = 32768, lowPriority = false } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = [], stderr = '', bytes = 0, settled = false;
    const stop = () => { child.kill(); };
    const finish = (error, value) => {
      if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      error ? reject(error) : resolve(value);
    };
    const cancel = () => { stop(); /* Wait for close before the next worker. */ };
    const timer = setTimeout(() => { child.introTimedOut = true; stop(); }, timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    if (lowPriority && child.pid) try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* Optional OS scheduling hint. */ }
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maximum) { child.introTooLarge = true; stop(); } else output.push(chunk);
    });
    child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-16384); });
    child.once('error', error => finish(error));
    child.once('close', code => {
      if (signal?.aborted) finish(abortError());
      else if (child.introTimedOut || child.introTooLarge || code !== 0) finish(new Error('Intro binary unavailable'));
      else finish(null, { output: Buffer.concat(output, bytes), stderr });
    });
  });
}

export async function findChromaprintBinary(candidates, { signal } = {}) {
  for (const binary of [...new Set(candidates.filter(value => typeof value === 'string' && value))]) {
    if (signal?.aborted) throw abortError();
    try {
      const result = await runBinary(binary, ['-hide_banner', '-h', 'muxer=chromaprint'], { signal });
      if (/Muxer chromaprint/.test(result.output.toString() + result.stderr)
        && /\braw\b/.test(result.output.toString() + result.stderr)) return binary;
    } catch (error) { if (error.name === 'AbortError') throw error; }
  }
  return null;
}

const driveTypes = new Map();
async function fixedDrive(file, signal) {
    const root = path.parse(file).root;
    if (!/^[a-z]:\\$/i.test(root)) return false;
    if (!driveTypes.has(root)) {
      // DriveInfo rejects mapped network drives too, not just the known Zurg Z:.
      const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const operation = runBinary(executable, ['-NoProfile', '-NonInteractive', '-Command',
        `[int]([System.IO.DriveInfo]::new('${root}').DriveType)`], { signal, maximum: 1024, lowPriority: true })
        .then(result => result.output.toString().trim() === '3').catch(() => false);
      driveTypes.set(root, operation);
    }
    return await driveTypes.get(root);
}

async function physicalPath(file, signal) {
  if (!isPotentialPhysicalPath(file)) return null;
  // Test the drive before realpath or stat: even metadata on an unavailable
  // mapped drive may block. All of this runs asynchronously outside status IPC.
  if (process.platform === 'win32' && !await fixedDrive(file, signal)) return null;
  const resolved = await fs.promises.realpath(file);
  if (!isPotentialPhysicalPath(resolved)) return null;
  if (process.platform === 'win32') {
    return await fixedDrive(resolved, signal) ? resolved : null;
  }
  const stat = await fs.promises.statfs(resolved);
  // Known local filesystem types only: no NFS, CIFS, SMB, FUSE or network mount.
  return new Set([0xef53, 0x58465342, 0x9123683e, 0x01021994, 0x794c7630, 0x2fc12fc1,
    0x4d44, 0x2011bab0, 0x52654973]).has(Number(stat.type)) ? resolved : null;
}

async function physicalFile(file, signal) { return Boolean(await physicalPath(file, signal)); }

export class IntroPhysicalSources {
  constructor({ verify = physicalPath } = {}) { this.verify = verify; this.sources = new Map(); }
  get(file) {
    if (!isPotentialPhysicalPath(file)) return { status: 'excluded' };
    let source = this.sources.get(file);
    if (source) return source;
    source = { status: 'pending' }; this.sources.set(file, source);
    while (this.sources.size > 128) this.sources.delete(this.sources.keys().next().value);
    // No sync realpath/stat on an unknown source. Reparse targets are rejected
    // on the request path; only a known canonical physical path may be stat'ed.
    void Promise.resolve().then(() => this.verify(file)).then(resolved => {
      const canonical = value => process.platform === 'win32' ? path.normalize(value).toLowerCase() : path.normalize(value);
      if (resolved && canonical(resolved) === canonical(file)) { source.file = resolved; source.status = 'eligible'; }
      else source.status = 'excluded';
    }).catch(() => { source.status = 'excluded'; });
    return source;
  }
}

export async function extractIntroFingerprint(file, { binary, fileVersion, signal, timeoutMs = INTRO_LIMITS.extractionMs,
  physicalCheck = physicalFile, maximum = INTRO_LIMITS.frames * 4 } = {}) {
  if (!binary || !isPotentialPhysicalPath(file) || !await physicalCheck(file, signal)
    || !sameIntroFileVersion(readIntroFileVersion(file), fileVersion)) return null;
  if (signal?.aborted) throw abortError();
  const result = await runBinary(binary, ['-nostdin', '-hide_banner', '-v', 'error', '-threads', '1',
    '-filter_threads', '1', '-filter_complex_threads', '1', '-protocol_whitelist', 'file',
    '-format_whitelist', 'matroska,webm,mov,avi,mpegts,mpeg,mpegvideo,flv,ogg,wav,flac,mp3',
    '-i', file, '-t', String(INTRO_LIMITS.opening), '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-threads', '1', '-ac', '1', '-ar', '11025', '-c:a', 'pcm_s16le', '-f', 'chromaprint',
    '-algorithm', '1', '-fp_format', 'raw', 'pipe:1'], { signal, timeoutMs, maximum, lowPriority: true });
  if (!sameIntroFileVersion(readIntroFileVersion(file), fileVersion) || result.output.length % 4 !== 0) return null;
  const frames = [];
  for (let index = 0; index < result.output.length; index += 4)
    frames.push(os.endianness() === 'LE' ? result.output.readUInt32LE(index) : result.output.readUInt32BE(index));
  return validFrames(frames) && diverse(frames) ? frames : null;
}

export class EpisodeIntroCache {
  constructor(filePath, { now = Date.now, maximumRecords = INTRO_LIMITS.records } = {}) {
    this.filePath = filePath; this.now = now; this.maximumRecords = Math.min(maximumRecords, INTRO_LIMITS.records);
    this.records = new Map(); this.dirty = false; this.writePromise = null;
    if (!filePath) return;
    try {
      if (fs.statSync(filePath).size > INTRO_LIMITS.bytes) return;
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.records)) return;
      for (const record of data.records.slice(-this.maximumRecords)) {
        if (typeof record.fingerprint === 'string' && record.fingerprint.length <= INTRO_LIMITS.frames * 6) {
          const bytes = Buffer.from(record.fingerprint, 'base64');
          if (bytes.length % 4 !== 0) continue;
          record.frames = [];
          for (let index = 0; index < bytes.length; index += 4) record.frames.push(bytes.readUInt32LE(index));
        }
        this.put(record, false);
      }
    } catch { /* Missing/malformed intro cache cannot affect playback. */ }
  }
  put(record, dirty = true) {
    if (!record || !hashKey(record.sourceKey) || !hashKey(record.episodeKey) || !hashKey(record.seasonKey)
      || !finite(record.duration) || record.duration <= 0 || !finite(record.updatedAt)
      || record.updatedAt > this.now() + 60_000 || record.updatedAt < this.now() - 90 * 86400_000
      || (record.frames !== undefined && !validFrames(record.frames))) return false;
    const clean = { sourceKey: record.sourceKey, episodeKey: record.episodeKey, seasonKey: record.seasonKey,
      duration: record.duration, updatedAt: record.updatedAt,
      ...(record.frames ? { frames: record.frames.slice() } : {}),
      ...(validIntro(record.intro, record.duration) ? { intro: { start: record.intro.start, end: record.intro.end,
        source: record.intro.source, confidence: record.intro.confidence } } : {}) };
    this.records.delete(clean.sourceKey); this.records.set(clean.sourceKey, clean);
    while (this.records.size > this.maximumRecords) this.records.delete(this.records.keys().next().value);
    if (dirty) this.dirty = true;
    return true;
  }
  async flush() {
    if (this.writePromise) { await this.writePromise; if (this.dirty) return this.flush(); return; }
    if (!this.dirty || !this.filePath) return;
    this.dirty = false;
    this.writePromise = (async () => {
      const records = [...this.records.values()].map(record => {
        const { frames, ...rest } = record;
        if (!frames) return rest;
        const bytes = Buffer.alloc(frames.length * 4);
        frames.forEach((frame, index) => bytes.writeUInt32LE(frame, index * 4));
        return { ...rest, fingerprint: bytes.toString('base64') };
      });
      const text = JSON.stringify({ version: 1, records });
      if (Buffer.byteLength(text) > INTRO_LIMITS.bytes) return;
      const temporary = `${this.filePath}.${randomUUID()}.tmp`;
      try {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
        await fs.promises.writeFile(temporary, text, { flag: 'wx', mode: 0o600 });
        await fs.promises.rename(temporary, this.filePath);
      } catch { /* Disposable analysis cache is optional. */ }
      finally { await fs.promises.unlink(temporary).catch(() => {}); }
    })();
    try { await this.writePromise; } finally { this.writePromise = null; }
    if (this.dirty) await this.flush();
  }
}

export class EpisodeIntroEngine {
  constructor({ filePath, binaries = [], now = Date.now, leaseMs = INTRO_LIMITS.leaseMs,
    extract = extractIntroFingerprint, capability = findChromaprintBinary } = {}) {
    this.now = now; this.leaseMs = leaseMs; this.cache = new EpisodeIntroCache(filePath, { now });
    this.binaries = binaries; this.extract = extract; this.capability = capability;
    this.queue = new Map(); this.failed = new Map(); this.timer = null; this.worker = null;
    this.idleAt = 0; this.activeRequests = 0; this.closed = false; this.binary = undefined;
  }
  touchPlayback() {
    this.idleAt = this.now() + this.leaseMs;
    this.worker?.controller.abort(); this.schedule();
  }
  holdPlayback() {
    this.activeRequests++; this.touchPlayback(); let released = false;
    return () => { if (!released) { released = true; this.activeRequests--; this.touchPlayback(); } };
  }
  observe(source, { playback = true } = {}) {
    if (playback) this.touchPlayback();
    const sessionId = source?.sessionId || '', sourceKey = source?.sourceKey || '';
    const response = (status, intro = null, reasonCode) => ({ status, sessionId, sourceKey, intro, ...(reasonCode ? { reasonCode } : {}) });
    const context = introEpisodeContext(source?.contextKey);
    if (!context) return response('unavailable', null, 'not-episode');
    if (!sourceKey) return response('pending', null, 'source-unverified');
    if (!source.valid?.()) return response('unavailable', null, 'source-changed');
    const cached = this.cache.records.get(sourceKey);
    const chapter = findChapterIntro(source.chapters, source.duration);
    if (chapter) {
      if (!cached?.intro || cached.intro.source !== 'chapter' || cached.intro.start !== chapter.start || cached.intro.end !== chapter.end) {
        this.cache.put({ ...cached, sourceKey, ...context, duration: source.duration, updatedAt: this.now(), intro: chapter });
        setImmediate(() => { void this.cache.flush(); });
      }
      return response('ready', chapter);
    }
    if (validIntro(cached?.intro, source.duration)) return response('ready', cached.intro);
    if (cached?.frames) return response('unavailable', null, 'insufficient-episode-evidence');
    if (!source.file || !source.fileVersion) return response('unavailable', null, 'local-audio-unavailable');
    if (!finite(source.duration) || source.duration < 90) return response('unavailable', null, 'duration-unavailable');
    const failure = this.failed.get(sourceKey);
    if (failure) return response('unavailable', null, failure);
    if (!this.queue.has(sourceKey)) {
      this.queue.set(sourceKey, { ...source, ...context });
      while (this.queue.size > 64) this.queue.delete(this.queue.keys().next().value);
      this.schedule();
    }
    return response('pending', null, 'awaiting-idle-analysis');
  }
  schedule() {
    if (this.closed || this.worker || !this.queue.size) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.run(); },
      Math.max(10, this.idleAt - this.now(), this.activeRequests ? this.leaseMs : 0));
    this.timer.unref?.();
  }
  async run() {
    if (this.closed || this.worker) return;
    if (this.activeRequests || this.now() < this.idleAt) { this.schedule(); return; }
    const entry = this.queue.entries().next().value;
    if (!entry) return;
    const [key, source] = entry, controller = new AbortController();
    this.worker = { controller, key };
    try {
      if (!source.valid()) { this.queue.delete(key); return; }
      if (this.binary === undefined) this.binary = await this.capability(this.binaries, { signal: controller.signal });
      if (controller.signal.aborted) throw abortError();
      if (!this.binary) { this.failed.set(key, 'chromaprint-unavailable'); this.queue.delete(key); return; }
      const frames = await this.extract(source.file, { binary: this.binary, fileVersion: source.fileVersion, signal: controller.signal });
      if (controller.signal.aborted || this.now() < this.idleAt || this.activeRequests) throw abortError();
      if (!source.valid()) { this.queue.delete(key); return; }
      if (frames) {
        this.cache.put({ sourceKey: key, episodeKey: source.episodeKey, seasonKey: source.seasonKey,
          frames, duration: source.duration, updatedAt: this.now() });
        const records = [...this.cache.records.values()];
        const results = await analyseSeason(records, source.seasonKey, key, controller.signal);
        if (controller.signal.aborted || !source.valid()) throw abortError();
        for (const { sourceKey, intro } of results) {
          const record = this.cache.records.get(sourceKey);
          if (record) this.cache.put({ ...record, intro, updatedAt: this.now() });
        }
        await this.cache.flush();
      } else this.failed.set(key, 'uninformative-audio');
      this.queue.delete(key);
    } catch (error) {
      if (error.name !== 'AbortError') { this.failed.set(key, 'audio-analysis-unavailable'); this.queue.delete(key); }
    } finally {
      this.worker = null;
      while (this.failed.size > 256) this.failed.delete(this.failed.keys().next().value);
      this.schedule();
    }
  }
  close() { this.closed = true; clearTimeout(this.timer); this.worker?.controller.abort(); }
}
