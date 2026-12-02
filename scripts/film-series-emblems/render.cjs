// Rebuild the shipped cutouts from the local catalogue and the original emblem drawings.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { collections } = require('../../public/catalogs/film-series.json');
const first = require('./first.cjs');
const second = require('./second.cjs');

const publicDir = path.resolve(__dirname, '../../public');
const destination = path.join(publicDir, 'film-series/emblems');
const width = 720;
const height = 480;

function svg(content) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 240 160">${content}</svg>`);
}

async function render(collection, art) {
  const filename = path.join(destination, `${collection.tmdbId}.webp`);
  assert.ok(art.motif, collection.title);
  if (art.plate) {
    // Keep the six featured illustrations from the approved gallery artwork.
    const source = path.join(__dirname, 'plates', `${collection.tmdbId}.png`);
    const background = {r: 0, g: 0, b: 0, alpha: 0};
    await sharp(source).resize(width - 32, height - 32, { fit: 'contain', background })
      .extend({ top: 16, bottom: 16, left: 16, right: 16, background })
      .webp({ quality: 90, alphaQuality: 100, effort: 5 }).toFile(filename);
    return;
  }
  assert.match(art.accent, /^#[\da-f]{6}$/i);
  assert.ok(art.shape, collection.title);
  // A still from the film gives the shape texture without the lettering on a poster.
  const localArt = [collection.backdropUrl, ...collection.mediaItems.map(movie => movie.backdropUrl)]
    .filter(url => url?.startsWith('/film-series/'))
    .map(url => path.join(publicDir, url))
    .find(filename => fs.existsSync(filename));
  assert.ok(localArt, `Missing local scene for ${collection.title}`);
  const mask = await sharp(svg(`<g fill="white">${art.shape}</g>`)).png().toBuffer();
  const finish = svg(`<defs><linearGradient id="light" x1=".1" y1="0" x2=".8" y2="1" gradientUnits="objectBoundingBox">
    <stop stop-color="${art.accent}" stop-opacity=".32"/><stop offset=".45" stop-color="${art.accent}" stop-opacity=".08"/>
    <stop offset="1" stop-color="#101318" stop-opacity=".34"/></linearGradient></defs>
    <rect width="240" height="160" fill="url(#light)"/>${art.detail || ''}`);
  const picture = await sharp(localArt).resize(width, height, { fit: 'cover' }).normalise({lower: 2, upper: 98})
    .modulate({ brightness: 1.08, saturation: 1.03 }).ensureAlpha().png().toBuffer();
  // A fine bevel catches light around the silhouette, even on a dark film still.
  const alpha = await sharp(mask).extractChannel('alpha').raw().toBuffer();
  const bevel = Buffer.alloc(width * height * 4);
  const metal = [1, 3, 5].map(start => parseInt(art.accent.slice(start, start + 2), 16));
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      const p = y * width + x;
      if (!alpha[p]) continue;
      const highlight = Math.max(0, alpha[p] - alpha[p - 2 * width - 1]);
      const rim = Math.max(0, alpha[p] - alpha[p + 2 * width + 1]);
      const i = p * 4;
      for (let c = 0; c < 3; c++) bevel[i + c] = highlight ? 120 + metal[c] * .5 : metal[c] * .6;
      bevel[i + 3] = Math.max(highlight * .86, rim * .78);
    }
  }
  const output = await sharp(picture).composite([
    {input: finish}, {input: bevel, raw: {width, height, channels: 4}}, {input: mask, blend: 'dest-in'}
  ]).webp({ quality: 87, alphaQuality: 100, effort: 5 }).toBuffer();
  fs.writeFileSync(filename, output);
}

async function main() {
  const drawings = { ...first, ...second };
  const ids = collections.map(collection => String(collection.tmdbId));
  assert.equal(new Set(ids).size, ids.length, 'Duplicate collection ID');
  assert.equal(Object.keys(first).length + Object.keys(second).length, ids.length);
  assert.deepEqual(Object.keys(drawings).sort(), [...ids].sort(), 'Every series needs a curated emblem');
  fs.mkdirSync(destination, { recursive: true });
  for (const collection of collections) await render(collection, drawings[collection.tmdbId]);
  console.log(`${collections.length} catalogue emblems rendered.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
