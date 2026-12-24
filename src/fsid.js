// Developer/event accounts documented by flipnote.js; see THIRD_PARTY_NOTICES.md.
export const SPECIAL_PPM_FSIDS = Object.freeze([
  '01FACA7A4367FC5F', '03D6E959E2F9A42D', '03F80445160587FA',
  '04068426E1008915', '092A3EC8199FD5D5', '0B8D56BA1BD441B8',
  '0E61C75C9B5AD90B', '14E494E35A443235',
]);
export const KWZ_PREFIXES = Object.freeze([0x00, 0x10, 0x12, 0x14]);

/** @param {string} fsid @returns {boolean} */
export function isValidPpmFsid(fsid) {
  return typeof fsid === 'string' && (/^[0159][0-9A-F]{6}0[0-9A-F]{8}$/i.test(fsid)
    || SPECIAL_PPM_FSIDS.includes(fsid.toUpperCase()));
}

/** Nine visible bytes, optionally formatted xxxx-xxxx-xxxx-xxxxxx.
 * @param {string} fsid @returns {string}
 */
export function normalizeKwzFsid(fsid) {
  if (typeof fsid !== 'string' || !/^(?:[\da-f]{18}|[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{6})$/i.test(fsid))
    throw new TypeError('Invalid KWZ FSID');
  return fsid.replaceAll('-', '').toUpperCase();
}

/** @param {string} fsid @returns {string[]} Unformatted, uppercase nine-byte identifiers. */
export function ppmFsidToKwzCandidates(fsid) {
  if (!isValidPpmFsid(fsid)) throw new TypeError('Invalid PPM FSID');
  const reversed = fsid.toUpperCase().match(/../g).reverse().join('');
  return KWZ_PREFIXES.map(prefix => prefix.toString(16).padStart(2, '0').toUpperCase() + reversed);
}

/** @param {string} fsid @returns {string|null} Only documented DSi Library IDs are accepted. */
export function kwzFsidToPpmFsid(fsid) {
  let hex;
  try { hex = normalizeKwzFsid(fsid); } catch { return null; }
  if (!KWZ_PREFIXES.includes(parseInt(hex.slice(0, 2), 16))) return null;
  const ppm = hex.slice(2).match(/../g).reverse().join('');
  return isValidPpmFsid(ppm) ? ppm : null;
}
