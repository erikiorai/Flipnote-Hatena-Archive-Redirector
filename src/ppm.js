const ORIGINAL = /^[\dA-F]{6}_[\dA-F]{13}_\d{3}$/i;
const LOCAL = /^[\dA-Z][\dA-F]{5}_[\dA-F]{13}_\d{3}$/i;

/** Original Hatena/metadata filename, without extension. @param {string} filename */
export function isPpmFilename(filename) {
  return typeof filename === 'string' && ORIGINAL.test(filename);
}

/** @param {string} filename @returns {{macSuffix:string,random1:string,random2:string,edits:number}} */
export function parsePpmFilename(filename) {
  if (!isPpmFilename(filename)) throw new TypeError('Invalid original PPM filename');
  const name = filename.toUpperCase();
  return { macSuffix: name.slice(0, 6), random1: name.slice(7, 12),
    random2: name.slice(12, 20), edits: Number(name.slice(21, 24)) };
}

/** @param {{macSuffix:string,random1:string,random2:string,edits:number}} fields */
export function serializePpmFilename({ macSuffix, random1, random2, edits }) {
  if (!/^[\dA-F]{6}$/i.test(macSuffix) || !/^[\dA-F]{5}$/i.test(random1)
      || !/^[\dA-F]{8}$/i.test(random2) || !Number.isInteger(edits) || edits < 0 || edits > 999)
    throw new TypeError('Invalid PPM filename fields');
  return `${macSuffix}_${random1}${random2}_${String(edits).padStart(3, '0')}`.toUpperCase();
}

/** Shape only: a hexadecimal checksum is indistinguishable from an original MAC nibble.
 * Never normalize a local name back to an original without metadata. @param {string} name */
export function isLocalPpmFilename(name) { return typeof name === 'string' && LOCAL.test(name); }

/** Observed DSi Library creation time: OS_TicksToSeconds on the full 13-hex field.
 * Accepts original and checksum-local names; their first character is irrelevant.
 * @param {string} filename @returns {number} Seconds since 2000-01-01 UTC.
 */
export function ppmFilenameToNintendoTimestamp(filename) {
  if (!isLocalPpmFilename(filename)) throw new TypeError('Invalid PPM filename');
  const seconds = BigInt('0x' + filename.slice(7, 20)) * 64n / 33514000n;
  if (seconds > 0xFFFFFFFFn) throw new RangeError('PPM filename time exceeds uint32');
  return Number(seconds);
}

/** @param {string} original @returns {string} Filesystem checksum overwrites the first character. */
export function toLocalPpmFilename(original) {
  parsePpmFilename(original);
  const name = original.toUpperCase();
  let sum = parseInt(name.slice(0, 2), 16);
  for (let i = 1; i < 16; i++) sum = (sum + name.charCodeAt(i)) & 255;
  return '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[sum % 36] + name.slice(1);
}
