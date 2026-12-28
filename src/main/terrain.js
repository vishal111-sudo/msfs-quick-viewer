'use strict';

// Ground heights for the scenery map, as picture tiles whose colours are
// metres. From the Terrain Tiles open data set (Mapzen, on AWS): no key, no
// account. A request says which square of the world, and nothing else. Each
// tile is kept, so an area looked at once works offline from then on.

const fsp = require('node:fs/promises');
const path = require('node:path');

const SOURCE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const DEEPEST = 10;
const LARGEST = 1024 * 1024;
const TIMEOUT_MS = 15000;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

class TerrainCache {
  /** @param {{fetch?: Function, limit?: number}} [options] limit: bytes kept on disk */
  constructor(dir, { fetch = globalThis.fetch, limit = 200 * 1024 * 1024 } = {}) {
    this.dir = dir;
    this.fetch = fetch;
    this.limit = limit;
    this.pending = new Map();
  }

  /** One tile as PNG bytes, or null when there is none to give. */
  async get(z, x, y, { online = true } = {}) {
    const real = [z, x, y].every((n) => Number.isInteger(n) && n >= 0) && z <= DEEPEST && x < 2 ** z && y < 2 ** z;
    if (!real) return null;
    const file = path.join(this.dir, `${z}-${x}-${y}.png`);
    const saved = await fsp.readFile(file).catch(() => null);
    if (saved || !online) return saved;
    if (!this.pending.has(file)) {
      this.pending.set(file, this.download(`${SOURCE}/${z}/${x}/${y}.png`, file).finally(() => this.pending.delete(file)));
    }
    return this.pending.get(file);
  }

  async download(url, file) {
    try {
      const response = await this.fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) return null;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > LARGEST || !bytes.subarray(0, PNG.length).equals(PNG)) return null;
      // Not being able to save it is no reason not to show it.
      await this.save(file, bytes).catch((err) => console.error('terrain tile not saved:', err.message));
      return bytes;
    } catch {
      return null;
    }
  }

  async save(file, bytes) {
    await fsp.mkdir(this.dir, { recursive: true });
    await fsp.writeFile(`${file}.tmp`, bytes);
    await fsp.rename(`${file}.tmp`, file);
  }

  async list() {
    const names = await fsp.readdir(this.dir).catch(() => []);
    const files = await Promise.all(
      names.map(async (name) => {
        const file = path.join(this.dir, name);
        const stat = await fsp.stat(file).catch(() => null);
        return stat && stat.isFile() ? { file, bytes: stat.size, time: stat.mtimeMs } : null;
      }),
    );
    return files.filter(Boolean);
  }

  async size() {
    const files = await this.list();
    return { files: files.length, bytes: files.reduce((sum, { bytes }) => sum + bytes, 0) };
  }

  /** Delete the oldest tiles until what is left fits the limit. */
  async prune() {
    const files = (await this.list()).sort((a, b) => b.time - a.time);
    let total = 0;
    for (const { file, bytes } of files) {
      total += bytes;
      if (total > this.limit) await fsp.rm(file, { force: true });
    }
  }

  async clear() {
    for (const { file } of await this.list()) await fsp.rm(file, { force: true });
  }
}

module.exports = { TerrainCache };
