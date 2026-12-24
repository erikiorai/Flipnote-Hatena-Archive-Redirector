/** Nintendo's unpadded Base32 alphabet, in index order. */
export const NINTENDO_ALPHABET = 'cwmfjordvegbalksnthpyxquiz012345';

/** @param {Uint8Array} bytes @returns {string} */
export function encodeNintendoBase32(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected Uint8Array');
  let value = 0, bits = 0, result = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += NINTENDO_ALPHABET[(value >>> bits) & 31];
    }
    value &= (1 << bits) - 1;
  }
  if (bits) result += NINTENDO_ALPHABET[(value << (5 - bits)) & 31];
  return result;
}

/** Rejects impossible lengths, non-alphabet characters and nonzero unused bits.
 * @param {string} encoded @returns {Uint8Array}
 */
export function decodeNintendoBase32(encoded) {
  if (typeof encoded !== 'string' || ![0, 2, 4, 5, 7].includes(encoded.length % 8))
    throw new TypeError('Invalid unpadded Base32 length');
  const bytes = new Uint8Array(Math.floor(encoded.length * 5 / 8));
  let value = 0, bits = 0, offset = 0;
  for (const char of encoded) {
    const digit = NINTENDO_ALPHABET.indexOf(char);
    if (digit < 0) throw new TypeError('Invalid Nintendo Base32 character');
    value = (value << 5) | digit;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[offset++] = (value >>> bits) & 255;
    }
    value &= (1 << bits) - 1;
  }
  if (value !== 0) throw new TypeError('Noncanonical Base32 padding bits');
  return bytes;
}
