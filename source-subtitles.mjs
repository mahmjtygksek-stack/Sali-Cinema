import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';

// Evidence is deliberately small: provider claims never become our own probe proof.
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const smallCaps = { 'ᴀ': 'a', 'ʙ': 'b', 'ᴄ': 'c', 'ᴅ': 'd', 'ᴇ': 'e', 'ꜰ': 'f', 'ɢ': 'g', 'ʜ': 'h',
  'ɪ': 'i', 'ᴊ': 'j', 'ᴋ': 'k', 'ʟ': 'l', 'ᴍ': 'm', 'ɴ': 'n', 'ᴏ': 'o', 'ᴘ': 'p', 'ʀ': 'r',
  'ꜱ': 's', 'ᴛ': 't', 'ᴜ': 'u', 'ᴠ': 'v', 'ᴡ': 'w', 'ʏ': 'y', 'ᴢ': 'z' };
const normalizedText = value => typeof value === 'string' && value.length <= 4096
  ? value.normalize('NFKC').replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ]/g, char => smallCaps[char])
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g, 'i').trim()
  : '';
const isTurkish = value => /^(?:tr|tur|turkish|turkce|🇹🇷)(?:[-_]tr)?$/u.test(normalizedText(value));
const languageLabels = new Set(('tr tur turkish turkce en eng english fr fra fre french de deu ger german es spa spanish '
  + 'it ita italian pt por nl nld dut ar ara ja jpn ko kor zh zho chi ru rus uk ukr pl pol cs ces cze el ell gre '
  + 'he heb hi hin fa fas per sv swe da dan no nor fi fin hu hun ro ron rum bg bul hr hrv sr srp bs bos sk slk slo '
  + 'sl slv id ind th tha vi vie ms msa may az aze ka kat geo am amh bn ben ta tam te tel').split(' '));
const isLanguageLabel = language => languageLabels.has(language)
  || /^[a-z]{2,3}[-_][a-z]{2}$/u.test(language) && languageLabels.has(language.split(/[-_]/u)[0])
  || /^[\u{1f1e6}-\u{1f1ff}]{2}$/u.test(language);
const forcedEvidence = tracks => tracks.every(track => track.forced === true) ? { forcedOnly: true }
  : tracks.some(track => track.forced === false) ? { forcedOnly: false } : {};

export function normalizeEmbeddedTurkishSubtitle(value, { allowVerified = false } = {}) {
  if (!object(value)) return undefined;
  const valid = value.status === 'reported' && ['provider-metadata', 'provider-label', 'playback-history'].includes(value.evidence)
    || allowVerified && value.status === 'verified' && ['media-info', 'native-track'].includes(value.evidence);
  if (!valid) return undefined;
  return { status: value.status, evidence: value.evidence,
    ...(typeof value.forcedOnly === 'boolean' ? { forcedOnly: value.forcedOnly } : {}) };
}

export function getVerifiedEmbeddedTurkishSubtitle(mediaInfo) {
  const tracks = Array.isArray(mediaInfo?.subtitles) ? mediaInfo.subtitles.filter(track => object(track)
    && Number.isInteger(track.streamIndex) && track.streamIndex >= 0 && isTurkish(track.language)) : [];
  return tracks.length ? { status: 'verified', evidence: 'media-info', ...forcedEvidence(tracks) } : undefined;
}

export function getProviderEmbeddedTurkishSubtitle(stream) {
  const labels = [stream?.title, stream?.description].filter(value => typeof value === 'string');
  if (labels.some(value => value.length > 4096)) return undefined;
  const label = labels.map(normalizedText).join('\n');
  if (/\b(?:external|harici|hard[ _-]?coded|hard[ _-]?subs?|burn(?:ed)?[ -]?in|subtitleless|nosubs?)\b|\b(?:no|without|not|non)[ _-]*(?:(?:embedded|turkish|turkce|tr|tur)\s+){0,2}(?:subs?|subtitles?)\b|\baltyazi\s+yok\b|\bgomulu\s+degil\b/u.test(label)) return undefined;
  const parsed = object(stream?.streamData?.parsedFile) ? stream.streamData.parsedFile : null;
  const tracks = Array.isArray(parsed?.subtitleTracks) ? parsed.subtitleTracks.slice(0, 64)
    .filter(track => object(track) && !track.url && !track.externalUrl && isTurkish(track.lang)) : [];
  if (tracks.length) return { status: 'reported', evidence: 'provider-metadata', ...forcedEvidence(tracks) };
  if (Array.isArray(parsed?.subtitles) && parsed.subtitles.slice(0, 64).some(isTurkish))
    return { status: 'reported', evidence: 'provider-metadata' };

  // Standard Stremio stream.subtitles are external subtitle URLs, not container tracks.
  // An isolated SUB(language list) label is accepted; release filenames are not.
  for (const match of label.matchAll(/(?:^|[^\p{L}\p{N}_.])sub\s*\(([^)\r\n]{1,160})\)(?![\p{L}\p{N}_.])/gu)) {
    const languages = match[1].split(/\s*[,|/;·•+]\s*|\s+/u).filter(Boolean);
    if (languages.length && languages.every(isLanguageLabel)
      && languages.some(isTurkish)) return { status: 'reported', evidence: 'provider-label' };
  }
  return undefined;
}

export function subtitleContextKey(context = {}) {
  if (!object(context) || (context.tmdbId !== undefined && (!['number', 'string'].includes(typeof context.tmdbId)
    || String(context.tmdbId).trim() === ''))) return '';
  const match = typeof context.mediaKey === 'string' ? /^tmdb-(movie|tv|show)-(\d+)(?:$|-)/.exec(context.mediaKey) : null;
  const type = context.type === 'movie' ? 'movie' : ['show', 'tv'].includes(context.type) ? 'show'
    : context.type === undefined && match ? match[1] === 'movie' ? 'movie' : 'show' : '';
  const id = Number(context.tmdbId ?? match?.[2]);
  if (!type || !Number.isSafeInteger(id) || id <= 0 || (match && (Number(match[2]) !== id || (match[1] === 'movie') !== (type === 'movie')))) return '';
  if (type === 'movie') return `movie:${id}`;
  if (!['number', 'string'].includes(typeof context.seasonNumber) || String(context.seasonNumber).trim() === ''
    || !['number', 'string'].includes(typeof context.episodeNumber) || String(context.episodeNumber).trim() === '') return '';
  const season = Number(context.seasonNumber), episode = Number(context.episodeNumber);
  const episodeKey = typeof context.mediaKey === 'string' ? /-S(\d+)E(\d+)$/i.exec(context.mediaKey) : null;
  if (episodeKey && (Number(episodeKey[1]) !== season || Number(episodeKey[2]) !== episode)) return '';
  return Number.isSafeInteger(season) && season >= 0 && Number.isSafeInteger(episode) && episode > 0
    ? `show:${id}:${season}:${episode}` : '';
}

export function getNativeSourceSubtitleState(snapshot, { now = Date.now() } = {}) {
  if (!object(snapshot) || snapshot.active !== true || snapshot.tracksLoaded !== true || snapshot.pathStable !== true
    || typeof snapshot.mediaPath !== 'string' || !snapshot.mediaPath || snapshot.mediaPath.length > 8192
    || !Number.isFinite(snapshot.observedAt) || snapshot.observedAt < now - 5000 || snapshot.observedAt > now + 1000
    || !Array.isArray(snapshot.tracks) || snapshot.tracks.length > 256) return { inspected: false };
  const internal = track => object(track) && Number.isSafeInteger(track.id) && track.id >= 0
    && track.external === false && !track.externalFilename && !track['external-filename'];
  if (!snapshot.tracks.some(track => internal(track) && track.type === 'video')) return { inspected: false };
  const tracks = snapshot.tracks.filter(track => internal(track) && track.type === 'sub' && isTurkish(track.lang));
  const ambiguous = snapshot.tracks.some(track => object(track) && track.type === 'sub' && track.external !== true
    && !track.externalFilename && !track['external-filename'] && (!internal(track) || !isLanguageLabel(normalizedText(track.lang))));
  if (!tracks.length && ambiguous) return { inspected: false };
  const forced = forcedEvidence(tracks);
  if (ambiguous && forced.forcedOnly === true) delete forced.forcedOnly;
  return { inspected: true, ...(tracks.length ? { evidence: { status: 'verified', evidence: 'native-track', ...forced } } : {}) };
}

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function subtitleFileKey(filename, filesize) {
  return typeof filename === 'string' && filename.trim() && filename.length <= 4096
    && Number.isSafeInteger(filesize) && filesize > 0 ? hash([filename, filesize]) : undefined;
}

export function subtitleSourceIdentity({ providerId, contextKey, fileKey, exactSource } = {}) {
  if (typeof providerId !== 'string' || !providerId || providerId.length > 200
    || typeof contextKey !== 'string' || !/^(?:movie:\d+|show:\d+:\d+:\d+)$/.test(contextKey)) return {};
  return {
    ...(typeof fileKey === 'string' && /^[a-f0-9]{64}$/.test(fileKey) ? { historyKey: hash([providerId, contextKey, fileKey]) } : {}),
    ...(typeof exactSource === 'string' && exactSource && exactSource.length <= 8192
      ? { exactKey: hash([providerId, contextKey, exactSource]) } : {})
  };
}

export class SubtitlePlaybackHistory {
  constructor({ filePath, now = Date.now, debounceMs = 500 } = {}) {
    this.filePath = filePath;
    this.now = now;
    this.debounceMs = Number.isFinite(debounceMs) ? Math.max(10, Math.min(1000, debounceMs)) : 500;
    this.entries = new Map();
    this.available = typeof filePath === 'string' && Boolean(filePath);
    this.dirty = false;
    this.pending = Promise.resolve(false);
    this.timer = null;
    if (!this.available || !fs.existsSync(filePath)) return;
    try {
      if (fs.statSync(filePath).size > 256 * 1024) throw new Error();
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (data.version !== 1 || !Array.isArray(data.entries) || data.entries.length > 512) throw new Error();
      const seen = new Set();
      for (const entry of data.entries) {
        if (!object(entry) || typeof entry.key !== 'string' || !/^[a-f0-9]{64}$/.test(entry.key) || !Number.isFinite(entry.updatedAt)
          || entry.updatedAt > this.now() + 60_000 || (entry.forcedOnly !== undefined && typeof entry.forcedOnly !== 'boolean')
          || Object.keys(entry).some(key => !['key', 'updatedAt', 'forcedOnly'].includes(key)) || seen.has(entry.key)) throw new Error();
        seen.add(entry.key);
        if (entry.updatedAt > this.now() - 90 * 86400_000) this.entries.set(entry.key, entry);
      }
    } catch { this.entries.clear(); this.available = false; }
  }

  get(key) {
    const entry = this.available && this.entries.get(key);
    if (!entry || entry.updatedAt <= this.now() - 90 * 86400_000) return undefined;
    return { status: 'reported', evidence: 'playback-history',
      ...(typeof entry.forcedOnly === 'boolean' ? { forcedOnly: entry.forcedOnly } : {}) };
  }

  record(key, evidence) {
    const proof = normalizeEmbeddedTurkishSubtitle(evidence, { allowVerified: true });
    if (!this.available || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) || proof?.status !== 'verified') return false;
    const existing = this.entries.get(key);
    if (existing && this.get(key) && existing.forcedOnly === proof.forcedOnly) return false;
    this.entries.delete(key);
    this.entries.set(key, { key, updatedAt: this.now(), ...(typeof proof.forcedOnly === 'boolean' ? { forcedOnly: proof.forcedOnly } : {}) });
    while (this.entries.size > 512) this.entries.delete(this.entries.keys().next().value);
    this.dirty = true;
    if (!this.timer) {
      this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, this.debounceMs);
      this.timer.unref?.();
    }
    return true;
  }

  flush() {
    clearTimeout(this.timer); this.timer = null;
    this.pending = this.pending.then(async () => {
      if (!this.available || !this.dirty) return false;
      this.dirty = false;
      const temporary = `${this.filePath}.${randomBytes(8).toString('hex')}.tmp`;
      try {
        await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
        await fs.promises.writeFile(temporary, JSON.stringify({ version: 1, entries: [...this.entries.values()] }), { mode: 0o600, flag: 'wx' });
        await fs.promises.rename(temporary, this.filePath);
        await fs.promises.chmod(this.filePath, 0o600);
        return true;
      } catch {
        this.dirty = true;
        await fs.promises.unlink(temporary).catch(() => {});
        return false;
      }
    });
    return this.pending;
  }
}

const sourceCheckResult = value => {
  const evidence = normalizeEmbeddedTurkishSubtitle(value?.embeddedTurkishSubtitle, { allowVerified: true });
  return { status: evidence?.status === 'verified' ? 'verified' : 'unknown',
    ...(evidence ? { embeddedTurkishSubtitle: evidence } : {}) };
};
const sourceCheckAbort = () => Object.assign(new Error('Source subtitle check aborted'), { name: 'AbortError' });
const validSourceCheck = validate => {
  try { return typeof validate !== 'function' || validate() !== false; } catch { return false; }
};

// Each caller owns a lease; only the last canceled lease aborts shared metadata work.
export class SourceSubtitleChecks {
  constructor({ now = Date.now, concurrency = 2, maxEntries = 128,
    positiveTtlMs = 300_000, unknownTtlMs = 30_000 } = {}) {
    this.now = typeof now === 'function' ? now : Date.now;
    this.concurrency = Number.isFinite(concurrency) ? Math.max(1, Math.min(2, Math.floor(concurrency))) : 2;
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(1, Math.min(128, Math.floor(maxEntries))) : 128;
    this.positiveTtlMs = Number.isFinite(positiveTtlMs) ? Math.max(0, positiveTtlMs) : 300_000;
    this.unknownTtlMs = Number.isFinite(unknownTtlMs) ? Math.max(0, unknownTtlMs) : 30_000;
    this.entries = new Map();
    this.queue = [];
    this.active = 0;
  }

  run(key, loader, { signal, validate } = {}) {
    if (signal?.aborted) return Promise.reject(sourceCheckAbort());
    if (typeof key !== 'string' || !key || typeof loader !== 'function' || !validSourceCheck(validate))
      return Promise.resolve({ status: 'unknown' });
    if (signal?.aborted) return Promise.reject(sourceCheckAbort());
    let entry = this.entries.get(key);
    if (entry?.state === 'cached' && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      entry = undefined;
    }
    if (entry?.state === 'cached') {
      this._touch(key, entry);
      return Promise.resolve(sourceCheckResult(entry.result));
    }
    if (!entry) {
      // Completed results are expendable. Pending callers must never lose their shared job.
      for (const [cachedKey, cached] of this.entries) {
        if (cached.state === 'cached' && cached.expiresAt <= this.now()) this.entries.delete(cachedKey);
      }
      for (const [cachedKey, cached] of this.entries) {
        if (this.entries.size < this.maxEntries) break;
        if (cached.state === 'cached') this.entries.delete(cachedKey);
      }
      if (this.entries.size >= this.maxEntries) return Promise.resolve({ status: 'unknown' });
      entry = { key, state: 'queued', loader, controller: new AbortController(), consumers: new Set() };
      this.entries.set(key, entry);
      this.queue.push(entry);
    } else this._touch(key, entry);
    const pending = new Promise((resolve, reject) => {
      const consumer = { resolve, reject, signal, validate, active: true };
      consumer.onAbort = () => {
        this._settleConsumer(entry, consumer, undefined, sourceCheckAbort());
        if (entry.consumers.size) return;
        if (this.entries.get(key) === entry) this.entries.delete(key);
        const queuedIndex = this.queue.indexOf(entry);
        if (queuedIndex >= 0) this.queue.splice(queuedIndex, 1);
        entry.controller.abort();
        this._drain();
      };
      entry.consumers.add(consumer);
      signal?.addEventListener('abort', consumer.onAbort, { once: true });
      if (signal?.aborted) consumer.onAbort();
    });
    this._drain();
    return pending;
  }

  _touch(key, entry) {
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  _settleConsumer(entry, consumer, result, error) {
    if (!consumer.active) return;
    consumer.active = false;
    consumer.signal?.removeEventListener('abort', consumer.onAbort);
    entry.consumers.delete(consumer);
    if (error) consumer.reject(error);
    else consumer.resolve(sourceCheckResult(result));
  }

  _drain() {
    while (this.active < this.concurrency && this.queue.length) {
      const entry = this.queue.shift();
      if (this.entries.get(entry.key) !== entry || !entry.consumers.size || entry.controller.signal.aborted) continue;
      entry.state = 'running';
      this.active++;
      Promise.resolve().then(() => {
        if (entry.controller.signal.aborted) throw sourceCheckAbort();
        return entry.loader(entry.controller.signal);
      }).then(result => this._finish(entry, result), error => this._finish(entry, undefined, error)).finally(() => {
        // A loader ignoring abort still occupies a slot until it actually settles.
        this.active--;
        this._drain();
      });
    }
  }

  _finish(entry, value, error) {
    if (this.entries.get(entry.key) !== entry || entry.controller.signal.aborted || !entry.consumers.size) return;
    if (error?.name === 'AbortError') {
      this.entries.delete(entry.key);
      for (const consumer of [...entry.consumers]) this._settleConsumer(entry, consumer, undefined, sourceCheckAbort());
      return;
    }
    const result = sourceCheckResult(error ? undefined : value);
    const validConsumers = new Set();
    for (const consumer of [...entry.consumers]) {
      if (validSourceCheck(consumer.validate) && consumer.active && !consumer.signal?.aborted) validConsumers.add(consumer);
    }
    if (this.entries.get(entry.key) !== entry || entry.controller.signal.aborted) return;
    this.entries.delete(entry.key);
    if (validConsumers.size) this.entries.set(entry.key, { state: 'cached', result,
      expiresAt: this.now() + (result.status === 'verified' ? this.positiveTtlMs : this.unknownTtlMs) });
    for (const consumer of [...entry.consumers])
      this._settleConsumer(entry, consumer, validConsumers.has(consumer) ? result : undefined);
  }
}
