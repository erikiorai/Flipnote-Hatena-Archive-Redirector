import { parsePpmFilename, serializePpmFilename } from '../src/ppm.js';
import { decodeKwzFilename, nintendoTimestampToDate } from '../src/kwz.js';
import { kwzFsidToPpmFsid } from '../src/fsid.js';

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
const ascii = bytes => String.fromCharCode(...bytes);

/** Read the 18-byte packed PPM name; do not infer a name from FSID/MAC similarity.
 * @param {Uint8Array} bytes @param {number} offset
 */
export function readPackedPpmFilename(bytes, offset) {
  if (offset + 18 > bytes.length) throw new RangeError('Truncated packed PPM filename');
  const random = ascii(bytes.subarray(offset + 3, offset + 16));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return serializePpmFilename({ macSuffix: hex(bytes.subarray(offset, offset + 3)),
    random1: random.slice(0, 5), random2: random.slice(5), edits: view.getUint16(offset + 16, true) });
}

/** Metadata only; does not decode animation, sound or signatures.
 * @param {Uint8Array} bytes
 */
export function readPpmMetadata(bytes) {
  if (bytes.length < 0x9E || ascii(bytes.subarray(0, 4)) !== 'PARA') throw new TypeError('Invalid or truncated PPM header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { current: { fsid: hex(bytes.slice(0x4E, 0x56).reverse()), filename: readPackedPpmFilename(bytes, 0x6A) },
    parent: { fsid: hex(bytes.slice(0x46, 0x4E).reverse()), filename: readPackedPpmFilename(bytes, 0x56) },
    edited: nintendoTimestampToDate(view.getInt32(0x9A, true)).toISOString() };
}

/** @param {Uint8Array} bytes @param {number} offset */
function readKfhFilename(bytes, offset) {
  const raw = ascii(bytes.subarray(offset, offset + 28));
  try { decodeKwzFilename(raw); return raw; } catch { /* DSi Library packed-name quirk */ }
  const packed = readPackedPpmFilename(bytes, offset);
  parsePpmFilename(packed);
  return packed;
}

/** Metadata-only KFH parser. Root and parent are retained for review, never used as exact matches.
 * @param {Uint8Array} bytes
 */
export function readKwzMetadata(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  for (let section = 0; section < 16 && offset + 8 <= bytes.length; section++) {
    const type = ascii(bytes.subarray(offset, offset + 3));
    if (!/^K[A-Z]{2}$/.test(type)) break;
    const size = view.getUint32(offset + 4, true);
    const payload = offset + 8;
    if (size > bytes.length - payload) throw new RangeError('Truncated KWZ section');
    if (type === 'KFH') {
      if (size < 0xCC) throw new RangeError('Truncated KFH metadata');
      const author = (idOffset, filenameOffset) => {
        if (bytes[payload + idOffset + 9] !== 0) throw new TypeError('Unexpected KWZ author padding');
        const kwzFsid = hex(bytes.subarray(payload + idOffset, payload + idOffset + 9));
        return { kwzFsid, fsid: kwzFsidToPpmFsid(kwzFsid), filename: readKfhFilename(bytes, payload + filenameOffset) };
      };
      return { created: nintendoTimestampToDate(view.getUint32(payload + 4, true)).toISOString(),
        edited: nintendoTimestampToDate(view.getUint32(payload + 8, true)).toISOString(),
        root: author(0x10, 0x70), parent: author(0x1A, 0x8C), current: author(0x24, 0xA8) };
    }
    offset = payload + size;
  }
  throw new TypeError('KWZ KFH metadata not found');
}
