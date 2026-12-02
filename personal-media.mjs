import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const extensions = new Set(['.mkv', '.mp4', '.m4v', '.mov', '.avi', '.webm', '.ts', '.m2ts']);
const number = (value) => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);

export const personalSourceKey = (context = {}) => {
  const raw = String(context.mediaKey || '').trim();
  const suppliedId = Number(context.tmdbId);
  const id = Number.isSafeInteger(suppliedId) && suppliedId > 0
    ? suppliedId
    : Number(raw.match(/^(?:tmdb-)?(?:movie|tv|show|part)-(\d+)(?=$|[-:])/i)?.[1] || 0);
  const type = String(context.type || '').trim().toLowerCase();
  const show = type ? /^(show|tv)$/.test(type) : /(?:tv|show)-/.test(raw);
  const season = Number(context.seasonNumber), episode = Number(context.episodeNumber);
  const hasSeason = String(context.seasonNumber ?? '').trim() !== '';
  if (type && !['movie', 'show', 'tv'].includes(type)) throw new Error('Film veya dizi türü geçersiz.');
  if (show && (!hasSeason || !Number.isSafeInteger(season) || season < 0 || !Number.isSafeInteger(episode) || episode <= 0)) throw new Error('Önce dosyanın ait olduğu bölümü seç.');
  const mediaType = show ? 'tv' : 'movie';
  // Keep existing TMDB bindings; catalog-only media use their stable ID and type.
  const mediaKey = show ? raw.replace(/:S\d+E\d+$/i, '') : raw;
  const identity = Number.isSafeInteger(id) && id > 0
    ? `tmdb-${mediaType}-${id}`
    : mediaKey && type
      ? `media-${mediaType}-${createHash('sha256').update(mediaKey).digest('hex')}`
      : '';
  if (!identity) throw new Error('İçeriğin kimliği bulunamadı. Detayından tekrar dene.');
  return `${identity}${show ? `-s${season}-e${episode}` : ''}`;
};

// Paths enter this registry only through the trusted desktop file picker.
// HTTP clients receive opaque IDs and can never register arbitrary host paths.
export class PersonalMediaLibrary {
  constructor(file) {
    this.file = file;
    this.state = { entries: [], roots: [] };
    if (fs.existsSync(file)) this.state = JSON.parse(fs.readFileSync(file, 'utf8'));
    this.pending = Promise.resolve();
  }
  persist() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.state));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  async register(selected, folder = false) {
    const work = this.pending.then(async () => {
      const root = await fs.promises.realpath(selected);
      const stat = await fs.promises.stat(root);
      if (folder ? !stat.isDirectory() : !stat.isFile()) throw new Error('Dosya veya klasör artık erişilebilir değil.');
      const queue = [root];
      let visited = 0;
      let added = 0;
      const ids = [];
      while (queue.length && visited++ < 20000) {
        const candidate = queue.shift();
        const info = await fs.promises.lstat(candidate).catch(() => null);
        if (!info || info.isSymbolicLink()) continue;
        if (info.isDirectory()) {
          const children = await fs.promises.readdir(candidate, { withFileTypes: true }).catch(() => []);
          for (const child of children) {
            if (!child.isSymbolicLink() && (child.isDirectory() || extensions.has(path.extname(child.name).toLowerCase()))) queue.push(path.join(candidate, child.name));
          }
          continue;
        }
        if (!info.isFile() || !extensions.has(path.extname(candidate).toLowerCase())) continue;
        const canonical = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
        const id = createHash('sha256').update(canonical).digest('hex').slice(0, 32);
        ids.push(id);
        const existing = this.state.entries.find((entry) => entry.id === id);
        const entry = { id, path: candidate, title: path.basename(path.dirname(candidate)).toUpperCase() === "STREAM" && path.basename(path.dirname(path.dirname(candidate))).toUpperCase() === "BDMV" ? path.basename(path.dirname(path.dirname(path.dirname(candidate)))).replace(/_/g, " ") : path.basename(candidate, path.extname(candidate)), filename: path.basename(candidate), bytes: info.size, modifiedAt: info.mtimeMs };
        if (existing) {
          if (existing.bytes !== entry.bytes || existing.modifiedAt !== entry.modifiedAt) Object.assign(existing, { positionMs: 0, durationMs: 0 });
          Object.assign(existing, entry);
        } else {
          this.state.entries.push({ ...entry, positionMs: 0, durationMs: 0, playedAt: 0 });
          added++;
        }
      }
      if (folder && !this.state.roots.includes(root)) this.state.roots.push(root);
      this.persist();
      return { added, ids, truncated: queue.length > 0 };
    });
    this.pending = work.catch(() => {});
    return work;
  }
  list() {
    return this.state.entries.map(({ path: ignored, ...entry }) => entry).sort((a, b) => b.playedAt - a.playedAt || a.title.localeCompare(b.title, 'tr'));
  }
  async bind(id, context) {
    const entry = await this.resolve(id);
    const key = personalSourceKey(context);
    const previous = entry.sources;
    entry.sources = [...new Set([...(entry.sources || []), key])];
    try { this.persist(); }
    catch {
      entry.sources = previous;
      throw new Error('Dosya kaynağı kaydedilemedi. Diskin erişimini ve boş alanını kontrol edip tekrar dene.');
    }
    return entry;
  }
  sources(context) {
    let key;
    try { key = personalSourceKey(context); } catch { return []; }
    return this.state.entries.filter(entry => entry.sources?.includes(key));
  }
  async resolve(id) {
    const entry = this.state.entries.find((entry) => entry.id === id);
    if (!entry) throw new Error('Film kütüphanede bulunamadı.');
    const stat = await fs.promises.stat(entry.path).catch(() => null);
    const real = await fs.promises.realpath(entry.path).catch(() => '');
    if (!stat?.isFile() || real !== entry.path) throw new Error('Dosya taşınmış veya disk bağlı değil. Dosyayı yeniden ekle.');
    return entry;
  }
  progress(id, positionMs, durationMs) {
    const entry = this.state.entries.find((entry) => entry.id === id);
    if (!entry) return false;
    const duration = number(durationMs);
    if (!duration) return false;
    entry.durationMs = duration;
    entry.positionMs = Math.min(number(positionMs), duration);
    entry.playedAt = Date.now();
    this.persist();
    return true;
  }
}
