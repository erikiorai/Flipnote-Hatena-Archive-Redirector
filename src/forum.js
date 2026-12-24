import { isValidPpmFsid } from './fsid.js';
import { isPpmFilename } from './ppm.js';
import { predictDsiLibraryFilename } from './conversion.js';
import { creatorArchiveUrl, movieArchiveUrl, ARCHIVE_ORIGIN } from './urls.js';

/** @param {string} input */
export function isNintendoLifeForum(input) {
  try {
    const url = new URL(input);
    return url.origin === 'https://www.nintendolife.com' && url.pathname.startsWith('/forums/')
      && !url.username && !url.password;
  } catch { return false; }
}

/** Do not accept an arbitrary URL from a web page. @param {string} filename */
export function archiveEmbedUrl(filename) {
  movieArchiveUrl(filename); // Canonical filename validation.
  return `${ARCHIVE_ORIGIN}/watch/embed/${filename}`;
}

/** Exact mappings precede experimental candidates. HTTP availability is not identity evidence.
 * @param {object} resolver @param {object} probe @param {string} fsid @param {string} filename
 */
export async function resolveForumEmbed(resolver, probe, fsid, filename, { parentUrl } = {}) {
  if (!isValidPpmFsid(fsid) || !isPpmFilename(filename)) throw new TypeError('Invalid forum identifiers');
  fsid = fsid.toUpperCase();
  filename = filename.toUpperCase();
  const resolved = await resolver.resolveFlipnote(fsid, filename);
  let kwzFilename = resolved.kwzFilename;
  let confidence = resolved.confidence;
  const base = { creatorUrl: creatorArchiveUrl(fsid), fsid, filename };
  if (!['resolved', 'candidate'].includes(resolved.status)) {
    // Keep ambiguity and authoritative absence; neither can be bypassed by guessing.
    if (['ambiguous', 'missing', 'unavailable'].includes(resolved.status))
      return { ...base, status: resolved.status, reason: resolved.reason };
    // American prefix 12 is experimental here, based on the earlier American KWZ vector.
    // Higher revisions and Japanese/special IDs require reviewed mappings.
    if (!fsid.startsWith('5') || !/_00[01]$/.test(filename))
      return { ...base, status: 'unresolved', reason: 'No supported filename calculation or verified mapping is available.' };
    try { kwzFilename = predictDsiLibraryFilename(fsid, filename, '12'); }
    catch { return { ...base, status: 'unresolved', reason: 'The filename could not be calculated.' }; }
    confidence = 'experimental';
  }
  const embedUrl = archiveEmbedUrl(kwzFilename);
  const checked = await probe.check(embedUrl, { parentUrl });
  return { ...base, ...checked, kwzFilename, embedUrl, watchUrl: movieArchiveUrl(kwzFilename), confidence };
}
