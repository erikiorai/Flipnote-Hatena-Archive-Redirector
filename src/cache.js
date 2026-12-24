const PREFIX = 'resolution-v1:';
const POSITIVE_TTL = 30 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL = 5 * 60 * 1000;

/** Storage-area interface is compatible with browser.storage.local and current Chrome.
 * Cache stores identifiers/evidence only, never full visited URLs.
 */
export class ResolutionCache {
  /** @param {{get:Function,set:Function,remove:Function}} storage @param {string} revision
   * @param {{now?:Function,maxEntries?:number}} options */
  constructor(storage, revision, { now = Date.now, maxEntries = 512 } = {}) {
    this.storage = storage;
    this.revision = revision;
    this.now = now;
    this.maxEntries = maxEntries;
    this.generation = 0;
    this.writes = Promise.resolve();
  }

  /** @param {string} key */
  async get(key) {
    const id = PREFIX + key;
    const entry = (await this.storage.get(id))[id];
    if (!entry) return null;
    if (entry.revision !== this.revision || !Number.isFinite(entry.expires) || entry.expires <= this.now()) {
      await this.storage.remove(id);
      return null;
    }
    return entry.value;
  }

  /** @param {string} key @param {object} value @param {number} generation */
  async set(key, value, generation = this.generation) {
    const operation = this.writes.then(() => this.write(key, value, generation));
    this.writes = operation.catch(() => {});
    return operation;
  }

  /** @private */
  async write(key, value, generation) {
    if (generation !== this.generation || value.status === 'cancelled') return;
    const all = await this.storage.get(null);
    if (generation !== this.generation) return;
    const keys = Object.keys(all).filter(id => id.startsWith(PREFIX));
    if (keys.length >= this.maxEntries) {
      keys.sort((a, b) => all[a].expires - all[b].expires);
      await this.storage.remove(keys.slice(0, keys.length - this.maxEntries + 1));
    }
    const ttl = value.status === 'resolved' ? POSITIVE_TTL
      : value.status === 'unavailable' ? 30000 : NEGATIVE_TTL;
    if (generation !== this.generation) return;
    await this.storage.set({ [PREFIX + key]: { revision: this.revision, expires: this.now() + ttl, value } });
  }

  async clear() {
    this.generation++;
    const operation = this.writes.then(async () => {
      const all = await this.storage.get(null);
      await this.storage.remove(Object.keys(all).filter(id => id.startsWith(PREFIX)));
    });
    this.writes = operation.catch(() => {});
    return operation;
  }
}
