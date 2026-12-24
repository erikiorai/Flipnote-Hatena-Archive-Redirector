import { isValidPpmFsid, kwzFsidToPpmFsid } from './fsid.js';
import { isPpmFilename } from './ppm.js';
import { decodeKwzFilename } from './kwz.js';
import { movieArchiveUrl } from './urls.js';

/** @param {string} fsid @param {string} filename */
export const mappingKey = (fsid, filename) => `${fsid.toUpperCase()}:${filename.toUpperCase()}`;

/** Curated metadata is a trust input. A verified flag alone is insufficient:
 * require an exact CURRENT filename + creator observation and archive evidence.
 * This validates consistency, not authenticity of user-supplied evidence.
 * @param {object} entry @param {{verifiedOnly?:boolean}} options
 * @returns {boolean}
 */
export function isMappingEntry(entry, { verifiedOnly = true } = {}) {
  try {
    if (!entry || !isValidPpmFsid(entry.originalFsid) || !isPpmFilename(entry.originalFilename)) return false;
    const decoded = decodeKwzFilename(entry.kwzFilename);
    if (kwzFsidToPpmFsid(decoded.fsid) !== entry.originalFsid.toUpperCase()) return false;
    if (entry.created != null && new Date(entry.created).getTime() !== decoded.created.getTime()) return false;
    if (entry.edited != null && new Date(entry.edited).getTime() !== decoded.edited.getTime()) return false;
    if (!['verified', 'needs-review'].includes(entry.verificationStatus)) return false;
    if (!verifiedOnly) return true;
    return entry.verificationStatus === 'verified'
      && entry.evidence?.role === 'current'
      && entry.evidence.currentFsid?.toUpperCase() === entry.originalFsid.toUpperCase()
      && entry.evidence.currentFilename?.toUpperCase() === entry.originalFilename.toUpperCase()
      && typeof entry.evidence.source === 'string' && entry.evidence.source.trim().length > 0
      && entry.evidence.archiveUrl === movieArchiveUrl(entry.kwzFilename);
  } catch { return false; }
}

/** @param {object} database @returns {object} Throws on malformed records, retains unverified records for review. */
export function validateMappingDatabase(database) {
  if (database?.schemaVersion !== 1 || typeof database.revision !== 'string' || !database.revision
      || !Array.isArray(database.entries) || database.entries.length > 100000)
    throw new TypeError('Invalid mapping database header or size');
  if (database.entries.some(entry => !isMappingEntry(entry, { verifiedOnly: false })
      || (entry.verificationStatus === 'verified' && !isMappingEntry(entry))))
    throw new TypeError('Invalid mapping record or incomplete verification evidence');
  return database;
}

/** @param {object[]} entries @returns {Map<string,object[]>} */
export function indexMappings(entries) {
  const index = new Map();
  for (const entry of entries) {
    if (!isMappingEntry(entry)) continue;
    const key = mappingKey(entry.originalFsid, entry.originalFilename);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(entry);
  }
  return index;
}

/** Uniqueness is based on the full KWZ filename, including revision timestamps.
 * @param {object[]} entries @param {string} fsid @param {string} filename
 */
export function exactMatches(entries, fsid, filename) {
  return [...new Map(entries.filter(entry => isMappingEntry(entry)
    && mappingKey(entry.originalFsid, entry.originalFilename) === mappingKey(fsid, filename))
    .map(entry => [entry.kwzFilename, entry])).values()];
}
