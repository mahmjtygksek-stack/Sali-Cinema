const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const { collections } = require('../public/catalogs/film-series.json');
const first = require('./film-series-emblems/first.cjs');
const second = require('./film-series-emblems/second.cjs');

async function main() {
  const artwork = Object.entries(first).concat(Object.entries(second));
  const ids = collections.map(item => String(item.tmdbId)).sort();
  const directory = path.resolve(__dirname, '../public/film-series/emblems');
  assert.deepEqual(artwork.map(([id]) => id).sort(), ids, 'Each collection needs one drawing');
  assert.deepEqual((await fs.readdir(directory)).sort(), ids.map(id => id + '.webp').sort());
  const motifs = new Set();
  const images = new Set();
  for (const [id, art] of artwork) {
    assert.ok(art.motif && (art.plate || art.shape), 'Missing artwork for ' + id);
    motifs.add(art.motif);
    const bytes = await fs.readFile(path.join(directory, id + '.webp'));
    images.add(crypto.createHash('sha256').update(bytes).digest('hex'));
    const { width, height, hasAlpha, format } = await sharp(bytes).metadata();
    assert.deepEqual([width, height, hasAlpha, format], [720, 480, true, 'webp'], id);
    const alpha = await sharp(bytes).extractChannel('alpha').raw().toBuffer();
    const visible = alpha.reduce((n, a) => n + Number(a > 100), 0) / alpha.length;
    assert.ok(visible > .025 && visible < .8, 'Empty or opaque drawing for ' + id);
    for (let x = 0; x < width; x++) {
      assert.ok(alpha[x] < 64 && alpha[(height - 1) * width + x] < 64, 'Clipped drawing for ' + id);
    }
    for (let y = 0; y < height; y++) {
      assert.ok(alpha[y * width] < 64 && alpha[(y + 1) * width - 1] < 64, 'Clipped drawing for ' + id);
    }
  }
  assert.equal(motifs.size, ids.length, 'Each series needs a distinct motif');
  assert.equal(images.size, ids.length, 'Two collections share the same image');
  console.log(`Verified ${ids.length} catalogue emblems.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
