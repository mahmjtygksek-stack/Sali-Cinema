import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { getProviderEmbeddedTurkishSubtitle, subtitleContextKey, subtitleFileKey, subtitleSourceIdentity } from './source-subtitles.mjs';

const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_ADDONS = 32;
const MAX_STREAMS = 20;
const MAX_SUGGESTIONS = 60;
const MAX_CACHE_KEYS = 64;
const MAX_HANDLES = 1000;
const MAX_MEDIA_PREFIX = 4096;
const DIRECT_MEDIA_ERROR = 'Bu addon kaynağı desteklenen doğrudan bir medya dosyası değil.';
const safeError = (message, code = 'ADDON_ERROR') => Object.assign(new Error(message), { code });
const cancelled = () => Object.assign(new Error('Addon araması iptal edildi.'), { name: 'AbortError', code: 'ABORT_ERR' });
const checkAbort = (signal) => { if (signal?.aborted) throw signal.reason?.code === 'TIMEOUT' ? signal.reason : cancelled(); };
const plainObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const bounded = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

function publicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 168 || (b === 0 && c === 0) || (b === 0 && c === 2) || (b === 88 && c === 99)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (family === 6) {
    // Only global unicast is eligible. Exclude protocol assignments, documentation,
    // transition mechanisms and mapped IPv4 so they cannot route to private IPv4.
    const value = address.toLowerCase();
    const parts = value.split(':');
    const first = Number.parseInt(parts[0], 16), second = Number.parseInt(parts[1] || '0', 16);
    return first >= 0x2000 && first <= 0x3fff && !(first === 0x2001 && (second < 0x200 || second === 0xdb8))
      && !/^2002:/.test(value) && !/^3ffe:/.test(value) && !/^3fff:/.test(value);
  }
  return false;
}

function httpsUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw safeError('Geçerli bir HTTPS addon adresi gir.', 'INVALID_URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.href.length > 4096)
    throw safeError('Addon adresi HTTPS olmalı; kullanıcı adı, parola veya bağlantı parçası içeremez.', 'INVALID_URL');
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')
      || hostname.endsWith('.internal') || hostname.endsWith('.home') || (net.isIP(hostname) && !publicAddress(hostname)))
    throw safeError('Yerel veya özel ağ adresleri addon kaynağı olarak kullanılamaz.', 'UNSAFE_ADDRESS');
  return url;
}

function manifestUrl(input) {
  if (typeof input !== 'string') throw safeError('Addon manifest adresi gerekli.', 'INVALID_URL');
  const value = input.trim().replace(/^stremio:\/\//i, 'https://');
  const url = httpsUrl(value);
  url.pathname = url.pathname.replace(/\/$/, '');
  if (!url.pathname.endsWith('/manifest.json')) url.pathname = `${url.pathname}/manifest.json`;
  return url;
}

function safeLabel(value, fallback, secrets = []) {
  if (typeof value !== 'string') return fallback;
  let label = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/(?:https?|stremio|magnet):\S+/gi, '[bağlantı]');
  for (const secret of secrets) if (secret.length >= 4) label = label.split(secret).join('[gizli]');
  return label.trim().slice(0, 180) || fallback;
}

function secretParts(url) {
  const parsed = new URL(url);
  return [...parsed.pathname.split('/').filter(part => part && part !== 'manifest.json'), ...parsed.searchParams.values()]
    .flatMap(part => { try { return [part, decodeURIComponent(part)]; } catch { return [part]; } });
}

function validVersion(value) {
  if (typeof value !== 'string' || value.length > 100) return false;
  const match = value.match(/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*))?(?:\+[\da-zA-Z-]+(?:\.[\da-zA-Z-]+)*)?$/);
  return Boolean(match && (!match[1] || match[1].split('.').every(part => !/^\d+$/.test(part) || part.length === 1 || part[0] !== '0')));
}

function playlistAddress(input) {
  const url = new URL(input);
  let pathname = url.pathname;
  try { pathname = decodeURIComponent(pathname); } catch {}
  return /\.(?:m3u8?|mpd|sdp|pls|ffconcat)(?:$|[?#])/i.test(pathname);
}

function providerSlateError(url) {
  if (url.protocol !== 'https:' || url.hostname !== 'slate.elfhosted.com' || url.port
      || !['/slate.m3u8', '/slate.mp4'].includes(url.pathname)) return null;
  // This provider endpoint renders errors as playable media. Never fetch it or
  // reflect its free-form query text (which can contain credentials).
  const authRequired = url.searchParams.get('title') === 'Connection expired'
    && /(?:^|\r?\n)Ref: permission_denied(?:\r?\n|$)/.test(url.searchParams.get('body') || '');
  return Object.assign(safeError(authRequired
    ? 'Addon sağlayıcısı debrid hesabına erişim iznini reddetti. Eklenti ayarlarını açıp Real-Debrid hesabını yeniden bağla.'
    : 'Addon sağlayıcısı bu medya kaynağını şu anda sunamıyor.',
  authRequired ? 'ADDON_AUTH_REQUIRED' : 'ADDON_PROVIDER_ERROR'), { status: 422 });
}

function binaryMediaPrefix(bytes) {
  if (bytes.length < 16) return { needs: 16 };
  const start = bytes.subarray(0, 4).toString('latin1');
  const box = bytes.subarray(4, 8).toString('latin1');
  const size = bytes.readUInt32BE(0);
  if (['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].includes(box) && (size === 0 || size === 1 || size >= 8)) return { valid: true };
  if (bytes.readUInt32BE(0) === 0x1a45dfa3) return { valid: true }; // EBML (Matroska/WebM)
  if (start === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'AVI ') return { valid: true };
  if (start === 'OggS' && bytes[4] === 0) return { valid: true };
  if (bytes.subarray(0, 3).toString('latin1') === 'FLV' && bytes[3] === 1 && (bytes[4] & ~5) === 0 && bytes.readUInt32BE(5) === 9) return { valid: true };
  if (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && [0xba, 0xb3].includes(bytes[3])) return { valid: true }; // MPEG pack/video
  if (bytes[0] === 0x47) return bytes.length < 377 ? { needs: 377 } : { valid: bytes[188] === 0x47 && bytes[376] === 0x47 };
  if (bytes[4] === 0x47) return bytes.length < 389 ? { needs: 389 } : { valid: bytes[196] === 0x47 && bytes[388] === 0x47 };
  return { valid: false };
}

async function sniffDirectMedia(response, { signal, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0, required = 16, settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      response.removeListener('readable', inspect);
      response.removeListener('end', onEnd);
      response.removeListener('close', onClose);
      response.removeListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      if (error) { response.destroy(); reject(error); return; }
      // No data listener/pipe has been attached yet; put every consumed byte back
      // before root sees the IncomingMessage, including a server that ignores Range.
      response.unshift(Buffer.concat(chunks, bytes));
      resolve();
    };
    const onAbort = () => finish(cancelled());
    const onError = () => finish(safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA'));
    const onClose = () => { if (!settled) onError(); };
    const onEnd = () => { if (!settled) onError(); };
    const inspect = () => {
      if (settled) return;
      try {
        checkAbort(signal);
        while (bytes < required) {
          const available = response.readableLength;
          if (!available) {
            response.read(0); // Also releases EOF for a short or empty prefix.
            if (response.readableEnded || response.readableAborted || response.destroyed) onError();
            return;
          }
          const chunk = response.read(Math.min(available, required - bytes, MAX_MEDIA_PREFIX - bytes));
          if (!chunk) return;
          if (!Buffer.isBuffer(chunk) || chunk.length > MAX_MEDIA_PREFIX - bytes) return onError();
          chunks.push(chunk); bytes += chunk.length;
        }
        const detected = binaryMediaPrefix(Buffer.concat(chunks, bytes));
        if (detected.valid) return finish();
        if (!detected.needs || detected.needs > MAX_MEDIA_PREFIX) return onError();
        required = detected.needs;
        if (response.readableLength) inspect();
      } catch (error) { finish(error.name === 'AbortError' ? error : safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA')); }
    };
    const timer = setTimeout(() => finish(safeError('Doğrudan medya dosyası doğrulama süresi aşıldı.', 'TIMEOUT')), timeoutMs);
    response.on('readable', inspect);
    response.once('end', onEnd);
    response.once('close', onClose);
    response.once('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    inspect();
  });
}

function manifestData(value, secrets = []) {
  if (!plainObject(value) || typeof value.id !== 'string' || !value.id.trim() || value.id.length > 200
      || typeof value.name !== 'string' || !value.name.trim() || value.name.length > 300
      || !validVersion(value.version)
      || !Array.isArray(value.types) || value.types.length > 32 || !value.types.every(type => typeof type === 'string')
      || !Array.isArray(value.resources) || value.resources.length > 100)
    throw safeError('Addon manifest kimliği, adı, sürümü, türleri veya kaynakları geçersiz.', 'INVALID_MANIFEST');
  if (value.idPrefixes !== undefined && (!Array.isArray(value.idPrefixes) || value.idPrefixes.length > 100
      || !value.idPrefixes.every(prefix => typeof prefix === 'string' && prefix.length > 0 && prefix.length <= 100)))
    throw safeError('Addon kimlik önekleri geçersiz.', 'INVALID_MANIFEST');
  const types = [...new Set(value.types.filter(type => type === 'movie' || type === 'series'))];
  const resources = value.resources.filter(resource => resource === 'stream' || (plainObject(resource) && resource.name === 'stream'))
    .map(resource => {
      if (resource === 'stream') return { name: 'stream', types, ...(value.idPrefixes ? { idPrefixes: value.idPrefixes.slice(0, 100) } : {}) };
      if ((resource.types !== undefined && (!Array.isArray(resource.types) || resource.types.length > 32 || !resource.types.every(type => typeof type === 'string')))
          || (resource.idPrefixes !== undefined && (!Array.isArray(resource.idPrefixes) || resource.idPrefixes.length > 100 || !resource.idPrefixes.every(prefix => typeof prefix === 'string' && prefix.length > 0 && prefix.length <= 100))))
        throw safeError('Addon stream kaynak tanımı geçersiz.', 'INVALID_MANIFEST');
      return { name: 'stream', types: types.filter(type => !resource.types || resource.types.includes(type)), ...(resource.idPrefixes ? { idPrefixes: resource.idPrefixes.slice(0, 100) } : {}) };
    }).filter(resource => resource.types.length);
  if (!types.length || !resources.length) throw safeError('Bu addon film veya dizi için stream kaynağı sunmuyor.', 'UNSUPPORTED_MANIFEST');
  return { manifestId: value.id, name: safeLabel(value.name, 'Addon', secrets), version: value.version, types, resources };
}

function mediaContext(query) {
  if (!plainObject(query) || !['movie', 'show'].includes(query.type)) throw safeError('Film veya dizi türü geçersiz.', 'INVALID_CONTEXT');
  if (typeof query.imdbId !== 'string' || !/^tt\d{5,12}$/.test(query.imdbId))
    throw safeError('Bu içerik için geçerli bir IMDb kimliği bulunamadı. Addon araması başlığa göre tahmin yapmaz.', 'MISSING_IMDB');
  const show = query.type === 'show';
  const season = Number(query.seasonNumber), episode = Number(query.episodeNumber);
  if (show && (query.seasonNumber === null || query.seasonNumber === undefined || String(query.seasonNumber).trim() === ''
      || !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0))
    throw safeError('Addon araması için dizinin sezonunu ve bölümünü seç.', 'MISSING_EPISODE');
  if (query.mediaKey !== undefined && (typeof query.mediaKey !== 'string' || query.mediaKey.length > 512))
    throw safeError('İçeriğin kaynak kimliği geçersiz.', 'INVALID_CONTEXT');
  const mediaKey = typeof query.mediaKey === 'string' ? query.mediaKey.trim() : '';
  const tmdbId = query.tmdbId === undefined || query.tmdbId === null || query.tmdbId === '' ? '' : String(query.tmdbId);
  if (tmdbId && (!/^\d{1,12}$/.test(tmdbId) || Number(tmdbId) <= 0)) throw safeError('İçeriğin TMDB kimliği geçersiz.', 'INVALID_CONTEXT');
  const context = { type: query.type, imdbId: query.imdbId, mediaKey, tmdbId, ...(show ? { seasonNumber: season, episodeNumber: episode } : {}) };
  return { ...context, resourceType: show ? 'series' : 'movie', resourceId: show ? `${query.imdbId}:${season}:${episode}` : query.imdbId,
    key: createHash('sha256').update(JSON.stringify(context)).digest('hex') };
}

function abortable(promise, signal) {
  checkAbort(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason?.code === 'TIMEOUT' ? signal.reason : cancelled());
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal?.removeEventListener('abort', onAbort));
  });
}

export class AddonRegistry {
  constructor({ filePath, dnsLookup = dns.lookup, request = https.request, now = Date.now, timeoutMs = 6000, mediaTimeoutMs = 30000,
    cacheTtlMs = 60000, handleTtlMs = 15 * 60000 } = {}) {
    if (typeof filePath !== 'string' || !filePath) throw safeError('Addon kayıt dosyası gerekli.', 'INVALID_CONFIG');
    this.filePath = filePath;
    this.dnsLookup = dnsLookup;
    this.request = request;
    this.now = now;
    this.timeoutMs = bounded(timeoutMs, 6000, 10, 6000);
    this.mediaTimeoutMs = bounded(mediaTimeoutMs, 30000, 10, 30000);
    this.cacheTtlMs = bounded(cacheTtlMs, 60000, 1, 60000);
    this.handleTtlMs = bounded(handleTtlMs, 900000, 1, 900000);
    this.entries = [];
    this.cache = new Map();
    this.handles = new Map();
    this.pending = Promise.resolve();
    this.networkActive = 0;
    this.networkQueue = [];
    this.revision = 0;
    if (fs.existsSync(filePath)) {
      try {
        if (fs.statSync(filePath).size > MAX_JSON_BYTES) throw new Error();
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (data.version !== 1 || !Array.isArray(data.addons) || data.addons.length > MAX_ADDONS) throw new Error();
        this.entries = data.addons.map(entry => {
          const url = manifestUrl(entry.manifestUrl).href;
          if (!/^[a-f0-9]{32}$/.test(entry.id) || typeof entry.enabled !== 'boolean') throw new Error();
          const manifest = manifestData({ id: entry.manifestId, name: entry.name, version: entry.version, types: entry.types, resources: entry.resources }, secretParts(url));
          return { ...manifest, id: entry.id, manifestUrl: url, enabled: entry.enabled };
        });
        if (new Set(this.entries.map(entry => entry.id)).size !== this.entries.length) throw new Error();
      } catch { throw safeError('Addon kayıt dosyası okunamadı; mevcut kayıtlar korunuyor.', 'REGISTRY_READ_FAILED'); }
    }
  }

  safeRecord(entry) {
    return { id: entry.id, name: entry.name, version: entry.version, enabled: entry.enabled,
      host: new URL(entry.manifestUrl).hostname, types: [...entry.types] };
  }

  list() { return this.entries.map(entry => this.safeRecord(entry)); }

  async persist(entries) {
    const temporary = `${this.filePath}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
      await fs.promises.writeFile(temporary, JSON.stringify({ version: 1, addons: entries }), { mode: 0o600, flag: 'wx' });
      await fs.promises.rename(temporary, this.filePath);
      await fs.promises.chmod(this.filePath, 0o600);
    } catch {
      await fs.promises.unlink(temporary).catch(() => {});
      throw safeError('Addon kayıtları diske kaydedilemedi.', 'REGISTRY_WRITE_FAILED');
    }
  }

  mutate(operation) {
    const work = this.pending.then(async () => {
      const { entries, result } = operation();
      await this.persist(entries);
      this.entries = entries;
      this.revision++;
      this.cache.clear();
      for (const [handle, source] of this.handles) if (!entries.some(entry => entry.id === source.addonId && entry.enabled)) this.handles.delete(handle);
      return result;
    });
    this.pending = work.catch(() => {});
    return work;
  }

  async add(input, { signal } = {}) {
    const normalized = manifestUrl(input);
    const { value, url } = await this.json(normalized, signal);
    const manifest = manifestData(value, [...secretParts(normalized.href), ...secretParts(url.href)]);
    checkAbort(signal);
    return this.mutate(() => {
      checkAbort(signal);
      const existing = this.entries.find(entry => entry.manifestUrl === normalized.href);
      if (!existing && this.entries.length >= MAX_ADDONS) throw safeError('En fazla 32 addon kaydedilebilir.', 'REGISTRY_FULL');
      const entry = { ...manifest, id: existing?.id || randomBytes(16).toString('hex'), manifestUrl: normalized.href, enabled: existing?.enabled ?? true };
      return { entries: existing ? this.entries.map(item => item.id === existing.id ? entry : item) : [...this.entries, entry], result: this.safeRecord(entry) };
    });
  }

  update(id, patch) {
    if (!plainObject(patch) || typeof patch.enabled !== 'boolean' || Object.keys(patch).some(key => key !== 'enabled'))
      return Promise.reject(safeError('Yalnız addon etkinliği güncellenebilir.', 'INVALID_UPDATE'));
    return this.mutate(() => {
      const current = this.entries.find(entry => entry.id === id);
      if (!current) throw safeError('Addon kaydı bulunamadı.', 'ADDON_NOT_FOUND');
      const updated = { ...current, enabled: patch.enabled };
      return { entries: this.entries.map(entry => entry.id === id ? updated : entry), result: this.safeRecord(updated) };
    });
  }

  remove(id) {
    return this.mutate(() => {
      if (!this.entries.some(entry => entry.id === id)) throw safeError('Addon kaydı bulunamadı.', 'ADDON_NOT_FOUND');
      return { entries: this.entries.filter(entry => entry.id !== id), result: { removed: true, id } };
    });
  }

  async addresses(url, signal) {
    checkAbort(signal);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const literal = net.isIP(hostname);
    let addresses;
    try { addresses = literal ? [{ address: hostname, family: literal }] : await abortable(this.dnsLookup(hostname, { all: true, verbatim: true }), signal); }
    catch (error) {
      if (error.name === 'AbortError' || error.code === 'TIMEOUT') throw error;
      throw safeError('Addon alan adı çözümlenemedi.', 'DNS_FAILED');
    }
    if (!Array.isArray(addresses) || !addresses.length || addresses.length > 100
        || addresses.some(item => !publicAddress(item.address) || item.family !== net.isIP(item.address)))
      throw safeError('Addon alan adı yerel, özel veya ayrılmış bir ağ adresine yönleniyor.', 'UNSAFE_ADDRESS');
    checkAbort(signal);
    return addresses;
  }

  async json(input, externalSignal) {
    checkAbort(externalSignal);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(safeError('Addon yanıt süresi aşıldı.', 'TIMEOUT')), this.timeoutMs);
    const onAbort = () => controller.abort(cancelled());
    externalSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await this.networkSlot(async () => {
      let url = httpsUrl(input);
      for (let redirects = 0; ; redirects++) {
        const addresses = await this.addresses(url, controller.signal);
        const result = await this.requestOnce(url, addresses[0], controller.signal);
        if (result.location) {
          if (redirects >= 3) throw safeError('Addon çok fazla yönlendirme yaptı.', 'REDIRECT_LIMIT');
          try { url = httpsUrl(new URL(result.location, url)); } catch { throw safeError('Addon güvenli olmayan bir adrese yönlendirdi.', 'UNSAFE_REDIRECT'); }
          continue;
        }
        let value;
        try { value = JSON.parse(result.body); } catch { throw safeError('Addon geçerli JSON yanıtı vermedi.', 'INVALID_JSON'); }
        return { value, url };
      }
      }, controller.signal);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    }
  }

  async networkSlot(operation, signal) {
    checkAbort(signal);
    if (this.networkActive >= 3) {
      if (this.networkQueue.length >= 96) throw safeError('Addon istemcisi meşgul. Biraz sonra tekrar dene.', 'BUSY');
      await new Promise((resolve, reject) => {
        const queued = { resolve: () => { signal.removeEventListener('abort', onAbort); resolve(); } };
        const onAbort = () => {
          const index = this.networkQueue.indexOf(queued);
          if (index >= 0) this.networkQueue.splice(index, 1);
          reject(signal.reason?.code === 'TIMEOUT' ? signal.reason : cancelled());
        };
        signal.addEventListener('abort', onAbort, { once: true });
        this.networkQueue.push(queued);
      });
    } else this.networkActive++;
    try { checkAbort(signal); return await operation(); }
    finally {
      const queued = this.networkQueue.shift();
      if (queued) queued.resolve(); else this.networkActive--;
    }
  }

  requestOnce(url, pinned, signal, { media = false, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      let request, response, settled = false;
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        if (error) { request?.destroy(); response?.destroy(); reject(error); } else resolve(result);
      };
      const onAbort = () => finish(signal.reason?.code === 'TIMEOUT' ? signal.reason : cancelled());
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        checkAbort(signal);
        request = this.request(url, {
          method: 'GET', agent: false, maxHeaderSize: 16384,
          headers: { Accept: media ? '*/*' : 'application/json', 'Accept-Encoding': 'identity', 'User-Agent': 'SaliCinema-Addon/1', ...headers },
          lookup: (_hostname, options, callback) => {
            if (typeof options === 'function') { callback = options; options = {}; }
            callback(null, options?.all ? [pinned] : pinned.address, options?.all ? undefined : pinned.family);
          },
        }, incoming => {
          response = incoming;
          if (settled) { response.destroy(); return; }
          response.on('error', () => finish(safeError('Addon yanıtı okunamadı.', 'NETWORK_ERROR')));
          const status = response.statusCode;
          if ([301, 302, 303, 307, 308].includes(status)) {
            const location = response.headers.location;
            const result = finish(typeof location !== 'string' || location.length > 4096 ? safeError('Addon yönlendirmesi geçersiz.', 'INVALID_REDIRECT') : null, { location });
            response.destroy(); request?.destroy();
            return result;
          }
          if (media ? ![200, 206, 416].includes(status) : status !== 200) { response.resume(); return finish(safeError(`Addon HTTP ${Number.isInteger(status) ? status : 'hata'} yanıtı verdi.`, 'HTTP_ERROR')); }
          if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity')
            return finish(safeError('Addon sıkıştırılmış yanıt biçimi desteklenmiyor.', 'UNSUPPORTED_ENCODING'));
          if (media) return finish(null, { response });
          const contentLength = Number(response.headers['content-length']);
          if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) return finish(safeError('Addon yanıtı 2 MB sınırını aşıyor.', 'RESPONSE_TOO_LARGE'));
          let bytes = 0;
          const chunks = [];
          response.on('data', chunk => {
            bytes += chunk.length;
            if (bytes > MAX_JSON_BYTES) return finish(safeError('Addon yanıtı 2 MB sınırını aşıyor.', 'RESPONSE_TOO_LARGE'));
            chunks.push(chunk);
          });
          response.on('end', () => finish(null, { body: Buffer.concat(chunks).toString('utf8') }));
          response.on('aborted', () => finish(safeError('Addon yanıtı yarıda kesildi.', 'NETWORK_ERROR')));
        });
        request.on('error', () => finish(signal.aborted ? signal.reason?.code === 'TIMEOUT' ? signal.reason : cancelled() : safeError('Addon bağlantısı kurulamadı.', 'NETWORK_ERROR')));
        request.end();
      } catch (error) {
        finish(error.name === 'AbortError' || error.code === 'TIMEOUT' ? error : safeError('Addon bağlantısı kurulamadı.', 'NETWORK_ERROR'));
      }
    });
  }

  async openMedia(input, { headers = {}, signal } = {}) {
    checkAbort(signal);
    const safeHeaders = {};
    if (!plainObject(headers)) throw safeError('Medya istek başlıkları geçersiz.', 'INVALID_HEADERS');
    for (const [key, value] of Object.entries(headers)) {
      const normalized = key.toLowerCase();
      if (!['range', 'if-range', 'user-agent'].includes(normalized)) continue;
      if (typeof value !== 'string' || value.length > 512 || /[\r\n\u0000]/.test(value)
          || (normalized === 'range' && !/^bytes=\d*-\d*$/.test(value)))
        throw safeError('Medya istek başlıkları geçersiz.', 'INVALID_HEADERS');
      safeHeaders[normalized === 'range' ? 'Range' : normalized === 'if-range' ? 'If-Range' : 'User-Agent'] = value;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(safeError('Medya bağlantısı yanıt süresi aşıldı.', 'TIMEOUT')), this.mediaTimeoutMs);
    const onAbort = () => controller.abort(cancelled());
    signal?.addEventListener('abort', onAbort, { once: true });
    let response;
    try {
      response = await this.networkSlot(async () => {
        let url = httpsUrl(input);
        for (let redirects = 0; ; redirects++) {
          const providerError = providerSlateError(url);
          if (providerError) throw providerError;
          if (playlistAddress(url)) throw safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA');
          const addresses = await this.addresses(url, controller.signal);
          const result = await this.requestOnce(url, addresses[0], controller.signal, { media: true, headers: safeHeaders });
          if (result.location) {
            if (redirects >= 3) throw safeError('Medya bağlantısı çok fazla yönlendirme yaptı.', 'REDIRECT_LIMIT');
            try { url = httpsUrl(new URL(result.location, url)); } catch { throw safeError('Medya bağlantısı güvenli olmayan bir adrese yönlendirdi.', 'UNSAFE_REDIRECT'); }
            continue;
          }
          return result.response;
        }
      }, controller.signal);
      if (signal) {
        const closeBody = () => response.destroy();
        signal.addEventListener('abort', closeBody, { once: true });
        response.once('close', () => signal.removeEventListener('abort', closeBody));
      }
      checkAbort(controller.signal);
      checkAbort(signal);
      return response;
    } catch (error) {
      response?.destroy();
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async openDirectMedia(input, { headers = {}, signal } = {}) {
    const response = await this.openMedia(input, { headers, signal });
    try {
      checkAbort(signal);
      const mime = String(response.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (/^text\//.test(mime) || /(?:xml|json|mpegurl|sdp|xspf|html|manifest|playlist)/i.test(mime))
        throw safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA');
      if (response.statusCode === 416) return response;
      const range = Object.entries(headers).find(([name]) => name.toLowerCase() === 'range')?.[1];
      const rangeStart = typeof range === 'string' ? range.match(/^bytes=(\d+)-/)?.[1] : undefined;
      let actualStart = 0;
      if (response.statusCode === 206) {
        const contentRange = String(response.headers['content-range'] || '').match(/^bytes (\d+)-(\d+)\/(\d+|\*)$/i);
        const start = Number(contentRange?.[1]), end = Number(contentRange?.[2]);
        const total = contentRange?.[3] === '*' ? undefined : Number(contentRange?.[3]);
        const suffix = typeof range === 'string' ? range.match(/^bytes=-(\d+)$/)?.[1] : undefined;
        const expectedStart = rangeStart !== undefined ? Number(rangeStart) : suffix !== undefined && Number.isSafeInteger(total) ? Math.max(0, total - Number(suffix)) : 0;
        if (!contentRange || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start
            || (total !== undefined && (!Number.isSafeInteger(total) || total <= end)) || start !== expectedStart)
          throw safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA');
        actualStart = start;
      }
      // A server may ignore a continuation Range and return the full file (200).
      // Such responses still begin at zero and must pass the initial magic check.
      if (actualStart === 0) {
        const length = Number(response.headers['content-length']);
        if (Number.isFinite(length) && response.headers['content-length'] !== undefined && length < 16)
          throw safeError(DIRECT_MEDIA_ERROR, 'UNSUPPORTED_MEDIA');
        await sniffDirectMedia(response, { signal, timeoutMs: this.mediaTimeoutMs });
      }
      checkAbort(signal);
      return response;
    } catch (error) {
      response.destroy();
      throw error;
    }
  }

  prune() {
    const time = this.now();
    for (const [key, cached] of this.cache) if (cached.expires <= time) this.cache.delete(key);
    for (const [handle, source] of this.handles) if (source.expires <= time) this.handles.delete(handle);
  }

  async search(query, { signal, timeoutMs = 6500 } = {}) {
    checkAbort(signal);
    let context;
    try { context = mediaContext(query); } catch (error) {
      return { suggestions: [], providers: [{ id: 'catalog', name: 'İçerik kimliği', status: 'unavailable', count: 0, error: error.message }] };
    }
    this.prune();
    const cached = this.cache.get(context.key);
    if (cached && cached.value.suggestions.every(item => this.handles.has(item.sourceLink))) {
      this.cache.delete(context.key); this.cache.set(context.key, cached);
      return structuredClone(cached.value);
    }
    const entries = this.entries.filter(entry => entry.enabled);
    const revision = this.revision;
    const results = new Array(entries.length);
    const budget = new AbortController();
    const budgetTimer = setTimeout(() => budget.abort(safeError('Addon arama bütçesi doldu.', 'TIMEOUT')),
      bounded(timeoutMs, 6500, 10, 6500));
    const searchSignal = signal ? AbortSignal.any([signal, budget.signal]) : budget.signal;
    let cursor = 0;
    const worker = async () => {
      while (cursor < entries.length) {
        checkAbort(signal);
        if (budget.signal.aborted) break;
        const index = cursor++;
        const entry = entries[index];
        const provider = { id: entry.id, name: entry.name, status: 'ready', count: 0 };
        if (!entry.resources.some(resource => resource.types.includes(context.resourceType)
            && (!resource.idPrefixes || resource.idPrefixes.some(prefix => context.resourceId.startsWith(prefix))))) {
          results[index] = { provider: { ...provider, status: 'unsupported', error: 'Addon bu içerik türünü veya IMDb kimliğini desteklemiyor.' }, sources: [] };
          continue;
        }
        try {
          const url = new URL(entry.manifestUrl);
          url.pathname = `${url.pathname.slice(0, -'manifest.json'.length)}stream/${context.resourceType}/${context.resourceId}.json`;
          const { value } = await this.json(url, searchSignal);
          if (!plainObject(value) || !Array.isArray(value.streams)) throw safeError('Addon stream listesi geçersiz.', 'INVALID_STREAMS');
          const sources = [], providerSeen = new Set(), unsupported = { externalUrl: 0, ytId: 0, nzb: 0, proxyHeaders: 0, playlists: 0, invalid: 0 };
          // Bound iteration independently of accepted streams, even for hostile JSON.
          for (const stream of value.streams.slice(0, 200)) {
            if (sources.length >= MAX_STREAMS) break;
            const source = this.normalizeStream(stream, entry, unsupported);
            if (source) {
              const identity = source.kind === 'url' ? `url:${source.url}` : `torrent:${source.infoHash}:${source.fileIdx ?? ''}`;
              if (!providerSeen.has(identity)) { providerSeen.add(identity); sources.push(source); }
            }
          }
          const skipped = Object.values(unsupported).reduce((sum, count) => sum + count, 0);
          provider.status = sources.length ? 'ready' : skipped ? 'unsupported' : 'empty';
          if (skipped) {
            provider.unsupported = unsupported;
            provider.error = `Desteklenmeyen veya güvenli olmayan ${skipped} kaynak atlandı (externalUrl/ytId/NZB/playlist/özel proxy başlığı/geçersiz kaynak).`;
          }
          if (value.streams.length > 200 || sources.length >= MAX_STREAMS) provider.truncated = true;
          results[index] = { provider, sources };
        } catch (error) {
          if (signal?.aborted || (error.name === 'AbortError' && !budget.signal.aborted)) throw error;
          const timedOut = budget.signal.aborted || error.code === 'TIMEOUT';
          results[index] = { provider: { ...provider, status: timedOut ? 'timeout' : 'error',
            error: timedOut ? 'Addon arama süresi doldu; diğer kaynakları kullanabilirsin.' : error.code ? error.message : 'Addon kaynağı alınamadı.' }, sources: [] };
        }
      }
    };
    try { await Promise.all(Array.from({ length: Math.min(3, entries.length) }, worker)); }
    finally { clearTimeout(budgetTimer); }
    checkAbort(signal);
    // A slow batch must not discard sources already returned by healthy addons.
    for (let index = 0; index < entries.length; index++) {
      if (!results[index]) results[index] = { sources: [], provider: { id: entries[index].id, name: entries[index].name,
        status: 'timeout', count: 0, error: 'Addon arama süresi doldu; diğer kaynakları kullanabilirsin.' } };
    }
    if (revision !== this.revision) return { suggestions: [], providers: [{ id: 'registry', name: 'Addon kayıtları', status: 'changed', count: 0, error: 'Addon kayıtları değişti. Aramayı tekrar aç.' }] };
    const suggestions = [], seen = new Set();
    for (const { provider, sources } of results) {
      for (const source of sources) {
        if (suggestions.length >= MAX_SUGGESTIONS) { provider.truncated = true; break; }
        const identity = source.kind === 'url' ? `url:${source.url}` : `torrent:${source.infoHash}:${source.fileIdx ?? ''}`;
        if (seen.has(identity)) continue;
        seen.add(identity);
        const handle = `addon:${randomBytes(16).toString('hex')}`;
        const canonical = subtitleContextKey(query);
        const subtitleIdentity = subtitleSourceIdentity({ providerId: provider.id, contextKey: canonical, fileKey: source.subtitleFileKey,
          exactSource: source.kind === 'url' ? `url:${source.url}` : source.fileIdx !== undefined ? identity : undefined });
        this.handles.set(handle, { ...source, addonId: provider.id, providerName: provider.name, contextKey: context.key,
          subtitleCanonicalContext: canonical, subtitleIdentity, expires: this.now() + this.handleTtlMs });
        while (this.handles.size > MAX_HANDLES) this.handles.delete(this.handles.keys().next().value);
        suggestions.push({ sourceLink: handle, filename: source.filename, host: provider.name, matchSource: 'addon',
          filesize: source.filesize, ...(source.sourceProfile ? { sourceProfile: source.sourceProfile } : {}),
          ...(source.embeddedTurkishSubtitle ? { embeddedTurkishSubtitle: source.embeddedTurkishSubtitle } : {}) });
        provider.count++;
      }
    }
    const result = { suggestions, providers: results.map(item => item.provider) };
    if (results.every(item => !['error', 'timeout'].includes(item.provider.status))) {
      this.cache.set(context.key, { value: structuredClone(result), expires: this.now() + Math.min(this.cacheTtlMs, this.handleTtlMs) });
      while (this.cache.size > MAX_CACHE_KEYS) this.cache.delete(this.cache.keys().next().value);
    }
    return result;
  }

  normalizeStream(stream, entry, unsupported) {
    if (!plainObject(stream)) { unsupported.invalid++; return null; }
    if (stream.externalUrl) { unsupported.externalUrl++; return null; }
    if (stream.ytId) { unsupported.ytId++; return null; }
    if (stream.nzb || stream.nzbUrl || stream.type === 'nzb'
        || (typeof stream.url === 'string' && /\.nzb(?:$|[?#])/i.test(stream.url))) { unsupported.nzb++; return null; }
    if (stream.behaviorHints?.proxyHeaders || stream.proxyHeaders) { unsupported.proxyHeaders++; return null; }
    if (typeof stream.url === 'string') {
      try { if (playlistAddress(stream.url)) { unsupported.playlists++; return null; } } catch {}
    }
    const secrets = secretParts(entry.manifestUrl);
    const filename = safeLabel(stream.behaviorHints?.filename || stream.name || stream.title, `${entry.name} kaynağı`, secrets);
    const size = stream.behaviorHints?.videoSize ?? stream.videoSize;
    const filesize = Number.isSafeInteger(size) && size >= 0 ? size : 0;
    const fileKey = subtitleFileKey(stream.behaviorHints?.filename, filesize);
    const evidence = getProviderEmbeddedTurkishSubtitle(stream);
    const subtitleMetadata = { ...(evidence ? { embeddedTurkishSubtitle: evidence } : {}), ...(fileKey ? { subtitleFileKey: fileKey } : {}) };
    if (stream.url !== undefined) {
      try { return { kind: 'url', url: httpsUrl(stream.url).href, filename, filesize, ...subtitleMetadata }; }
      catch { unsupported.invalid++; return null; }
    }
    if (typeof stream.infoHash === 'string' && /^[a-f0-9]{40}$/i.test(stream.infoHash)
        && (stream.fileIdx === undefined || (Number.isSafeInteger(stream.fileIdx) && stream.fileIdx >= 0)))
      return { kind: 'torrent', infoHash: stream.infoHash.toLowerCase(), ...(stream.fileIdx !== undefined ? { fileIdx: stream.fileIdx } : {}), filename, filesize, ...subtitleMetadata };
    unsupported.invalid++;
    return null;
  }

  async resolve(handle, query) {
    this.prune();
    const source = typeof handle === 'string' && /^addon:[a-f0-9]{32}$/.test(handle) ? this.handles.get(handle) : null;
    if (!source) throw safeError('Addon kaynağı eskidi. Kaynak listesini tekrar aç.', 'STALE_HANDLE');
    const context = mediaContext(query);
    if (context.key !== source.contextKey) throw safeError('Addon kaynağı bu film veya bölüme ait değil.', 'CONTEXT_MISMATCH');
    if (!this.entries.some(entry => entry.id === source.addonId && entry.enabled)) throw safeError('Addon artık etkin değil.', 'ADDON_DISABLED');
    if (source.kind === 'url') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(safeError('Kaynak adresi doğrulama süresi aşıldı.', 'TIMEOUT')), this.timeoutMs);
      try { await this.addresses(httpsUrl(source.url), controller.signal); } finally { clearTimeout(timer); }
      // Root must keep its existing playback URL validation and redirect policy.
    }
    const { contextKey: ignoredContext, expires: ignoredExpires, sourceProfile: ignoredProfile,
      subtitleCanonicalContext: ignoredCanonical, subtitleFileKey: ignoredFileKey, ...resolved } = source;
    return resolved;
  }

  subtitleIdentity(handle, query) {
    this.prune();
    const source = typeof handle === 'string' && /^addon:[a-f0-9]{32}$/.test(handle) ? this.handles.get(handle) : null;
    const canonical = subtitleContextKey(query);
    if (!source || !canonical || source.subtitleCanonicalContext !== canonical
      || !this.entries.some(entry => entry.id === source.addonId && entry.enabled)) return undefined;
    return { ...source.subtitleIdentity };
  }

  metadataSource(handle, query) {
    this.prune();
    const source = typeof handle === 'string' && /^addon:[a-f0-9]{32}$/.test(handle) ? this.handles.get(handle) : null;
    const canonical = subtitleContextKey(query);
    if (!source || !canonical || source.subtitleCanonicalContext !== canonical
      || !this.entries.some(entry => entry.id === source.addonId && entry.enabled)) return undefined;
    const { contextKey, expires, subtitleCanonicalContext, subtitleFileKey, ...resolved } = source;
    return { ...resolved, subtitleIdentity: { ...resolved.subtitleIdentity } };
  }
}
