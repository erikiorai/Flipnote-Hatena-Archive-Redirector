import { isValidPpmFsid } from './fsid.js';
import { isPpmFilename } from './ppm.js';
import { mappingKey, exactMatches, isMappingEntry, indexMappings } from './mappings.js';
import { creatorArchiveUrl, movieArchiveUrl } from './urls.js';
import { throwIfAborted } from './archive.js';
import { predictEuropeanDsiLibraryFilename } from './conversion.js';

/** @typedef {{status:string,originalFsid:string,originalFilename:string,kwzFilename:string|null,
 * archiveUrl:string|null,source:string,confidence:string,reason?:string,evidence?:object}} Resolution
 */

/** Browser-independent resolver. Lookup adapters must return {entries: MappingEntry[]}.
 * Calculated filenames are experimental candidates and never verified results.
 */
export class FlipnoteResolver {
  /** @param {{cache:object,bundled?:object[],imported?:object[],lookup?:Function,creatorMetadata?:Function}} options */
  constructor({ cache, bundled = [], imported = [], lookup, creatorMetadata }) {
    this.cache = cache;
    this.index = indexMappings([...bundled, ...imported]);
    this.lookup = lookup;
    this.creatorMetadata = creatorMetadata;
    this.inflight = new Map();
  }

  /** @param {string} fsid @param {string} ppmFilename
   * @param {{signal?:AbortSignal,retry?:boolean}} options @returns {Promise<Resolution>}
   */
  async resolveFlipnote(fsid, ppmFilename, { signal, retry = false } = {}) {
    if (!isValidPpmFsid(fsid) || !isPpmFilename(ppmFilename)) throw new TypeError('Invalid original Flipnote identifiers');
    throwIfAborted(signal);
    fsid = fsid.toUpperCase();
    ppmFilename = ppmFilename.toUpperCase();
    const key = mappingKey(fsid, ppmFilename);
    let task = this.inflight.get(key);
    if (!task) {
      const controller = new AbortController();
      task = { controller, consumers: 0 };
      task.promise = this.resolve(key, fsid, ppmFilename, controller.signal, retry)
        .finally(() => { if (this.inflight.get(key) === task) this.inflight.delete(key); });
      this.inflight.set(key, task);
    }
    task.consumers++;
    // Each consumer cancels independently; the shared request ends when everyone leaves.
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (callback, value) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', abort);
        if (--task.consumers === 0) {
          task.controller.abort();
          if (this.inflight.get(key) === task) this.inflight.delete(key);
        }
        callback(value);
      };
      const abort = () => finish(reject, signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      task.promise.then(value => finish(resolve, value), error => finish(reject, error));
    });
  }

  /** @private */
  async resolve(key, fsid, filename, signal, retry) {
    const generation = this.cache.generation;
    const base = { originalFsid: fsid, originalFilename: filename, kwzFilename: null,
      archiveUrl: creatorArchiveUrl(fsid), source: 'creator-fallback', confidence: 'none' };
    const resultFor = (entries, source) => {
      const matches = exactMatches(entries, fsid, filename);
      if (matches.length > 1) return { ...base, status: 'ambiguous', reason: 'Multiple independently verified movies have these original identifiers.' };
      if (matches.length === 0) return null;
      const entry = matches[0];
      return { ...base, status: 'resolved', kwzFilename: entry.kwzFilename,
        archiveUrl: movieArchiveUrl(entry.kwzFilename), source, confidence: 'verified', evidence: entry };
    };
    const cached = await this.cache.get(key).catch(() => null);
    throwIfAborted(signal);
    if (cached && (!retry || cached.status === 'resolved')) {
      if (cached.status === 'resolved' && isMappingEntry(cached.evidence)) {
        // Check a new database for conflicting mappings even when an old cache entry exists.
        const local = this.index.get(key) ?? [];
        const checked = resultFor([...local, cached.evidence], 'cache');
        if (checked) return checked;
      } else if (['unresolved', 'unavailable', 'ambiguous', 'missing'].includes(cached.status))
        return { ...base, status: cached.status, reason: cached.reason, source: 'negative-cache' };
    }
    let result = resultFor(this.index.get(key) ?? [], 'local-mapping');
    if (!result) {
      let unavailable = false;
      for (const [source, adapter] of [['archive-lookup', this.lookup], ['creator-metadata', this.creatorMetadata]]) {
        if (!adapter) continue;
        try {
          const response = await adapter(fsid, filename, { signal });
          throwIfAborted(signal);
          if (!Array.isArray(response?.entries)) throw new Error('Invalid archive metadata response');
          result = resultFor(response.entries, source);
          // Only an authoritative, exact-key assertion can establish confirmed absence.
          if (!result && response.missing?.authoritative === true
              && response.missing.originalFsid === fsid && response.missing.originalFilename === filename
              && typeof response.missing.evidenceSource === 'string' && response.missing.evidenceSource.trim())
            result = { ...base, status: 'missing', source, reason: 'The archive explicitly reports this exact Flipnote as unavailable.' };
          if (result) break;
        } catch (error) {
          throwIfAborted(signal);
          unavailable = true;
        }
      }
      const prediction = !result && !unavailable && predictEuropeanDsiLibraryFilename(fsid, filename);
      if (prediction) result = { ...base, status: 'candidate', source: 'filename-ticks', confidence: 'experimental',
        kwzFilename: prediction, archiveUrl: movieArchiveUrl(prediction),
        reason: 'A possible archive filename was calculated from the original link. Open it to check the match; archive availability and the conversion are not verified for this note.' };
      result ??= { ...base, status: unavailable ? 'unavailable' : 'unresolved',
        reason: unavailable ? 'Archive metadata could not be reached. This does not mean the Flipnote is missing.'
          : 'An exact match could not be verified from the original link. The Flipnote may still be in the creator archive.' };
    }
    throwIfAborted(signal);
    if (result.status !== 'candidate') await this.cache.set(key, result, generation).catch(() => {});
    return result;
  }
}
