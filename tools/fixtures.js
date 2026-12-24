import { encodeKwzFilename } from '../src/kwz.js';
import { movieArchiveUrl } from '../src/urls.js';
export const SYNTHETIC_FSID = '5000000000000001';
export const SYNTHETIC_PPM = 'ABCDEF_123456789ABCD_042';

/** Fabricated identifier metadata for tests only; never bundled or claimed as an archive match. */
export function syntheticEntry(seconds = 1) {
  const date = new Date(Date.UTC(2000, 0, 1) + seconds * 1000);
  const kwzFilename = encodeKwzFilename('120100000000000050', date, date);
  return { originalFsid: SYNTHETIC_FSID, originalFilename: SYNTHETIC_PPM, kwzFilename,
    created: date.toISOString(), edited: date.toISOString(), verificationStatus: 'verified',
    evidence: { role: 'current', currentFsid: SYNTHETIC_FSID, currentFilename: SYNTHETIC_PPM,
      source: 'Synthetic unit-test metadata; not an observed archive match', archiveUrl: movieArchiveUrl(kwzFilename) } };
}
export function memoryStorage() {
  const data = {};
  return {
    data,
    async get(key) {
      if (key === null) return structuredClone(data);
      return Object.fromEntries((Array.isArray(key) ? key : [key]).filter(id => id in data).map(id => [id, structuredClone(data[id])]));
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; },
  };
}
