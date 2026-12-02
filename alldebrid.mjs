import dns from 'node:dns/promises';
import net from 'node:net';

// API contract: https://docs.alldebrid.com/ (v4.1 status, v4 files/unlock).
// No key, remote error body, or expiring media URL is persisted by this client.
const API_ORIGIN = 'https://api.alldebrid.com';
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const fail = (code, status = 502) => {
  const messages = {
    AUTH: 'AllDebrid API anahtarı geçersiz veya bu bağlantıya izin verilmiyor.',
    MISSING_TOKEN: 'AllDebrid token gerekli. AllDebrid alanına API anahtarını ekle.',
    PREMIUM: 'Bu kaynak için etkin AllDebrid Premium hesabı gerekli.',
    RATE_LIMIT: 'AllDebrid istek sınırına ulaşıldı. Biraz sonra yeniden dene.',
    LINK: 'AllDebrid bu bağlantıyı çözemedi. Bağlantıyı, parolayı ve sağlayıcı durumunu kontrol et.',
    MAGNET: 'AllDebrid bu magneti hazırlayamadı. Başka bir kaynak dene.',
    PENDING: 'AllDebrid kaynağı henüz hazır değil. Biraz sonra yeniden dene; mevcut magnet hesabında korunuyor.',
    INVALID_URL: 'AllDebrid kaynağı geçerli bir genel HTTP veya HTTPS adresi olmalı.',
    UNSAFE_ADDRESS: 'AllDebrid yerel veya özel ağ adreslerini medya kaynağı olarak kullanamaz.',
    INVALID_RESPONSE: 'AllDebrid geçerli bir yanıt döndürmedi.',
    TIMEOUT: 'AllDebrid yanıt süresi doldu. Yeniden dene.',
    CANCELLED: 'AllDebrid işlemi iptal edildi.',
    NETWORK: 'AllDebrid bağlantısı tamamlanamadı. Yeniden dene.'
  };
  return Object.assign(new Error(messages[code] || messages.NETWORK), {
    code: `ALLDEBRID_${code}`, status, ...(code === 'CANCELLED' ? { name: 'AbortError' } : {})
  });
};
const checkAbort = signal => { if (signal?.aborted) throw fail('CANCELLED', 499); };
const remoteError = (code, httpStatus) => {
  if (/^AUTH_/.test(code)) return fail('AUTH', 401);
  if (/PREMIUM|FREE_TRIAL_LIMIT/.test(code)) return fail('PREMIUM', 403);
  if (httpStatus === 429 || /TOO_MANY|LIMIT_REACHED/.test(code)) return fail('RATE_LIMIT', 429);
  if (/^MAGNET_/.test(code)) return fail('MAGNET', 422);
  if (/^(?:LINK_|DELAYED_|STREAM_)/.test(code)) return fail('LINK', 422);
  return fail('NETWORK');
};

function publicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
      || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  if (family === 6) {
    const [first, second] = address.toLowerCase().split(':').map(value => Number.parseInt(value || '0', 16));
    return first >= 0x2000 && first <= 0x3fff && !(first === 0x2001 && (second < 0x200 || second === 0xdb8))
      && ![0x2002, 0x3ffe, 0x3fff].includes(first);
  }
  return false;
}

function httpUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw fail('INVALID_URL', 422); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash
    || url.port || url.href.length > 8192) throw fail('INVALID_URL', 422);
  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname || !hostname.includes('.') && !net.isIP(hostname)
    || /(?:^|\.)(?:localhost|local|internal|home|test|invalid)$/.test(hostname)
    || net.isIP(hostname) && !publicAddress(hostname)) throw fail('UNSAFE_ADDRESS', 422);
  return url;
}

async function withDeadline(work, { signal, timeoutMs }) {
  checkAbort(signal);
  const controller = new AbortController();
  let timer, onAbort;
  const stopped = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(fail('TIMEOUT', 504)); }, timeoutMs);
    onAbort = () => { controller.abort(); reject(fail('CANCELLED', 499)); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  try { return await Promise.race([work(controller.signal), stopped]); }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
  checkAbort(signal);
  const onAbort = () => { clearTimeout(timer); reject(fail('CANCELLED', 499)); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
  signal?.addEventListener('abort', onAbort, { once: true });
});

export function flattenAllDebridFiles(nodes) {
  const files = [];
  let count = 0;
  const visit = (entries, parent = '', depth = 0) => {
    if (!Array.isArray(entries) || depth > 32) throw fail('INVALID_RESPONSE');
    for (const node of entries) {
      if (++count > 20000 || !node || typeof node.n !== 'string' || !node.n || node.n.length > 2048)
        throw fail('INVALID_RESPONSE');
      const filename = parent ? `${parent}/${node.n}` : node.n;
      if (Array.isArray(node.e)) visit(node.e, filename, depth + 1);
      else {
        if (typeof node.l !== 'string' || !Number.isSafeInteger(node.s) || node.s < 0) throw fail('INVALID_RESPONSE');
        // This is a traversal id, NOT an original torrent file index. The API
        // does not expose original indexes, so selection must use file evidence.
        files.push({ id: files.length + 1, path: filename, filename: node.n, bytes: node.s, link: node.l });
      }
    }
  };
  visit(nodes);
  return files;
}

export class AllDebridClient {
  constructor({ fetchImpl = globalThis.fetch, lookup = dns.lookup, requestTimeoutMs = 8000,
    resolveTimeoutMs = 45000, pollIntervalMs = 2000, sleep = pause } = {}) {
    this.fetch = fetchImpl;
    this.lookup = lookup;
    this.requestTimeoutMs = requestTimeoutMs;
    this.resolveTimeoutMs = resolveTimeoutMs;
    this.pollIntervalMs = pollIntervalMs;
    this.sleep = sleep;
  }

  async publicUrl(input, { signal } = {}) {
    const url = httpUrl(input);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (!net.isIP(hostname)) {
      let addresses;
      try {
        addresses = await withDeadline(() => this.lookup(hostname, { all: true, verbatim: true }),
          { signal, timeoutMs: this.requestTimeoutMs });
      } catch (error) { throw error.code?.startsWith('ALLDEBRID_') ? error : fail('NETWORK'); }
      if (!Array.isArray(addresses) || !addresses.length || addresses.some(entry => !publicAddress(entry.address)))
        throw fail('UNSAFE_ADDRESS', 422);
    }
    checkAbort(signal);
    return url.href;
  }

  async request(endpoint, token, params = {}, { signal } = {}) {
    if (typeof token !== 'string' || !token.trim()) throw fail('MISSING_TOKEN', 401);
    if (token.length > 4096 || /[\r\n]/.test(token)) throw fail('AUTH', 401);
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') body.append(key, String(value));
    try {
      return await withDeadline(async childSignal => {
        const response = await this.fetch(`${API_ORIGIN}${endpoint}`, { method: 'POST', redirect: 'error',
          headers: { Authorization: `Bearer ${token.trim()}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body, signal: childSignal });
        if (response.status === 429) { await response.body?.cancel?.(); throw fail('RATE_LIMIT', 429); }
        if (response.status >= 500) { await response.body?.cancel?.(); throw fail('NETWORK'); }
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body || []) {
          size += chunk.length;
          if (size > MAX_JSON_BYTES) throw fail('INVALID_RESPONSE');
          chunks.push(Buffer.from(chunk));
        }
        let payload;
        try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw fail('INVALID_RESPONSE'); }
        if (payload?.status !== 'success' || !response.ok) {
          if (payload?.status === 'error') throw remoteError(String(payload.error?.code || ''), response.status);
          throw fail('INVALID_RESPONSE');
        }
        if (!payload.data || typeof payload.data !== 'object') throw fail('INVALID_RESPONSE');
        return payload.data;
      }, { signal, timeoutMs: this.requestTimeoutMs });
    } catch (error) {
      if (error.code?.startsWith('ALLDEBRID_')) throw error;
      checkAbort(signal);
      throw fail('NETWORK');
    }
  }

  async unlock({ link, password, token, signal }) {
    await this.publicUrl(link, { signal });
    let result = await this.request('/v4/link/unlock', token, { link, password }, { signal });
    const initial = result;
    if (!result.link && result.delayed) {
      for (let attempt = 0; attempt < 8; attempt++) {
        await this.sleep(Math.max(5000, this.pollIntervalMs), signal);
        result = await this.request('/v4/link/delayed', token, { id: initial.delayed }, { signal });
        if (Number(result.status) === 3) throw fail('LINK', 422);
        if (result.link && Number(result.status) === 2) break;
      }
    }
    if (!result.link) throw fail(result.delayed || initial.delayed ? 'PENDING' : 'LINK', 422);
    return { download: await this.publicUrl(result.link, { signal }),
      filename: typeof initial.filename === 'string' ? initial.filename.slice(0, 2048) : '',
      filesize: Number.isSafeInteger(initial.filesize) && initial.filesize >= 0 ? initial.filesize : 0,
      host: 'AllDebrid' };
  }

  async resolve({ link, password, token, signal, torrentId, filePath, selectFile }) {
    // One total deadline covers upload, polling, file discovery and unlocking.
    return withDeadline(async childSignal => {
      if (!/^magnet:\?/i.test(link)) return this.unlock({ link, password, token, signal: childSignal });
      if (!/(?:\?|&)xt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})(?:&|$)/i.test(link) || link.length > 8192)
        throw fail('MAGNET', 422);
      let id = torrentId;
      if (!id) {
        const upload = await this.request('/v4/magnet/upload', token, { 'magnets[]': link }, { signal: childSignal });
        const added = Array.isArray(upload.magnets) && upload.magnets.length === 1 ? upload.magnets[0] : null;
        if (added?.error) throw remoteError(String(added.error.code || ''), 422);
        id = added?.id;
      }
      if (!/^\d{1,20}$/.test(String(id))) throw fail('MAGNET', 422);
      let ready = false;
      for (let attempt = 0; attempt < 20; attempt++) {
        const data = await this.request('/v4.1/magnet/status', token, { id }, { signal: childSignal });
        const entries = Array.isArray(data.magnets) ? data.magnets : [data.magnets];
        const info = entries.find(entry => String(entry?.id) === String(id));
        if (!info || !Number.isInteger(info.statusCode)) throw fail('INVALID_RESPONSE');
        if (info.statusCode > 4 || info.statusCode < 0) throw fail('MAGNET', 422);
        if (info.statusCode === 4) { ready = true; break; }
        await this.sleep(this.pollIntervalMs, childSignal);
      }
      if (!ready) throw fail('PENDING', 409);
      const data = await this.request('/v4/magnet/files', token, { 'id[]': id }, { signal: childSignal });
      const magnet = Array.isArray(data.magnets) ? data.magnets.find(entry => String(entry?.id) === String(id)) : null;
      if (magnet?.error) throw remoteError(String(magnet.error.code || ''), 422);
      if (!magnet) throw fail('INVALID_RESPONSE');
      const files = flattenAllDebridFiles(magnet.files);
      const file = filePath ? files.find(candidate => candidate.path === filePath) : selectFile?.(files);
      if (!file || !files.includes(file)) throw fail('MAGNET', 422);
      const result = await this.unlock({ link: file.link, token, signal: childSignal });
      return { ...result, filename: file.path, filesize: file.bytes || result.filesize,
        torrentId: String(id), filePath: file.path };
    }, { signal, timeoutMs: this.resolveTimeoutMs });
  }
}
