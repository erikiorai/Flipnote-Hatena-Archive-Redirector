import { isValidPpmFsid } from './fsid.js';
import { isPpmFilename } from './ppm.js';
import { decodeKwzFilename } from './kwz.js';
export const ARCHIVE_ORIGIN = 'https://archive.sudomemo.net';
export const HATENA_HOSTS = Object.freeze(['flipnote.hatena.com', 'ugomemo.hatena.ne.jp']);

/** @param {string} input @returns {{type:string,fsid:string,ppmFilename:string|null,originalUrl:string}|null} */
export function parseHatenaUrl(input) {
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol) || !HATENA_HOSTS.includes(url.hostname)
        || url.username || url.password || url.port) return null;
    const path = decodeURIComponent(url.pathname);
    const match = /^\/([\dA-F]{16})@DSi(?:\/movie\/([^/]+))?\/?$/i.exec(path);
    if (!match || !isValidPpmFsid(match[1]) || (match[2] && !isPpmFilename(match[2]))) return null;
    return { type: match[2] ? 'movie' : 'profile', fsid: match[1].toUpperCase(),
      ppmFilename: match[2]?.toUpperCase() ?? null, originalUrl: input };
  } catch { return null; }
}

/** @param {string} fsid */
export function creatorArchiveUrl(fsid) {
  if (!isValidPpmFsid(fsid)) throw new TypeError('Invalid PPM FSID');
  return `${ARCHIVE_ORIGIN}/user/${fsid.toUpperCase()}@DSi`;
}

/** @param {string} filename */
export function movieArchiveUrl(filename) {
  decodeKwzFilename(filename);
  return `${ARCHIVE_ORIGIN}/watch/${filename}`;
}

/** Only canonical application routes; never follow destinations supplied by metadata.
 * @param {string} input @returns {boolean}
 */
export function isTrustedArchiveUrl(input) {
  try {
    const url = new URL(input);
    if (url.origin !== ARCHIVE_ORIGIN || url.username || url.password || url.search || url.hash) return false;
    const movie = /^\/watch\/([^/]+)$/.exec(url.pathname);
    if (movie) return movieArchiveUrl(movie[1]) === input;
    const profile = /^\/user\/([\dA-F]{16})@DSi$/.exec(url.pathname);
    return !!profile && creatorArchiveUrl(profile[1]) === input;
  } catch { return false; }
}
