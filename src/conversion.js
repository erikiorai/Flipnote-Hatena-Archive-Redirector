import { ppmFsidToKwzCandidates, isValidPpmFsid } from './fsid.js';
import { ppmFilenameToNintendoTimestamp } from './ppm.js';
import { encodeKwzFilename, nintendoTimestampToDate } from './kwz.js';

/** Experimental filename reconstruction, not evidence that an archive entry exists.
 * Three creator-supplied pairs agree with created=floor(ticks*64/33514000),
 * edited=created+revision. Only revisions 000 and 001 have been checked.
 * Prefix must be supplied explicitly; Europe->14 is not universally established.
 * @param {string} fsid @param {string} filename @param {string} prefix
 */
export function predictDsiLibraryFilename(fsid, filename, prefix) {
  if (!['00', '10', '12', '14'].includes(prefix)) throw new TypeError('Explicit DSi Library prefix required');
  const candidates = ppmFsidToKwzCandidates(fsid);
  const kwzFsid = candidates.find(candidate => candidate.startsWith(prefix));
  const created = ppmFilenameToNintendoTimestamp(filename);
  const edited = created + Number(filename.slice(-3));
  return encodeKwzFilename(kwzFsid, nintendoTimestampToDate(created), nintendoTimestampToDate(edited));
}

/** Candidate only: observed prefix 14 on three notes from one European creator.
 * Higher revisions are withheld pending an independent pair.
 * @param {string} fsid @param {string} filename @returns {string|null}
 */
export function predictEuropeanDsiLibraryFilename(fsid, filename) {
  if (!isValidPpmFsid(fsid) || !fsid.startsWith('9') || !/_00[01]$/.test(filename)) return null;
  try { return predictDsiLibraryFilename(fsid, filename, '14'); } catch { return null; }
}
