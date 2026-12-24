import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeNintendoBase32, decodeNintendoBase32, NINTENDO_ALPHABET } from '../src/base32.js';
import { isValidPpmFsid, ppmFsidToKwzCandidates, kwzFsidToPpmFsid, SPECIAL_PPM_FSIDS } from '../src/fsid.js';
import { parsePpmFilename, serializePpmFilename, isPpmFilename, isLocalPpmFilename, toLocalPpmFilename } from '../src/ppm.js';
import { encodeKwzFilename, decodeKwzFilename, dateToNintendoTimestamp, nintendoTimestampToDate } from '../src/kwz.js';

test('Base32 uses the exact 32-character Nintendo alphabet', () => {
  assert.equal(NINTENDO_ALPHABET, 'cwmfjordvegbalksnthpyxquiz012345');
  assert.equal(new Set(NINTENDO_ALPHABET).size, 32);
});
test('Base32 byte round trips across all remainder lengths and long inputs', () => {
  for (let length = 0; length <= 512; length++) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 197 + length * 37) & 255);
    const encoded = encodeNintendoBase32(bytes);
    assert.equal(encoded.length, Math.ceil(length * 8 / 5));
    assert.deepEqual(decodeNintendoBase32(encoded), bytes);
  }
});
test('Base32 rejects malformed lengths, alphabet, equal signs and unused bits', () => {
  for (const input of ['c', 'ccc', 'cccccc', 'cc=', 'CC', '66', 'cw', 'cccccwccw'])
    assert.throws(() => decodeNintendoBase32(input), undefined, input);
  assert.throws(() => encodeNintendoBase32([0]));
  assert.throws(() => decodeNintendoBase32(null));
});
test('PPM FSIDs include all documented regions and eight special identifiers', () => {
  for (const fsid of ['0000000000000000', '1000000000000001', '5000000000000001', '9000000000000001', ...SPECIAL_PPM_FSIDS])
    assert.equal(isValidPpmFsid(fsid), true, fsid);
  for (const fsid of ['', 'A000000000000001', '5000000100000001', '500000000000000', '500000000000000G', null])
    assert.equal(isValidPpmFsid(fsid), false);
});
test('FSID reverses all eight bytes, preserves zeros, supports all prefix candidates', () => {
  assert.deepEqual(ppmFsidToKwzCandidates('59ADAD5031D1C0DF'), [
    '00DFC0D13150ADAD59', '10DFC0D13150ADAD59', '12DFC0D13150ADAD59', '14DFC0D13150ADAD59',
  ]);
  for (const fsid of ['0000000000000000', ...SPECIAL_PPM_FSIDS])
    for (const candidate of ppmFsidToKwzCandidates(fsid)) assert.equal(kwzFsidToPpmFsid(candidate), fsid);
  assert.equal(kwzFsidToPpmFsid('12df-c0d1-3150-adad59'), '59ADAD5031D1C0DF');
  assert.equal(kwzFsidToPpmFsid('15DFC0D13150ADAD59'), null);
  assert.equal(kwzFsidToPpmFsid('12DFC0D13151ADAD59'), null);
  assert.equal(kwzFsidToPpmFsid('12-DFC0D13150ADAD59'), null);
  assert.throws(() => ppmFsidToKwzCandidates('invalid'));
});
test('PPM field boundaries match both historical URLs and the documented example', () => {
  const fixtures = [
    ['00714A_09CEDA85F2B13_001', '00714A', '09CED', 'A85F2B13', 1],
    ['CDD5C8_095D7C7D0E8C0_007', 'CDD5C8', '095D7', 'C7D0E8C0', 7],
    ['F78DA8_14768882B56B8_030', 'F78DA8', '14768', '882B56B8', 30],
  ];
  for (const [name, macSuffix, random1, random2, edits] of fixtures) {
    const expected = { macSuffix, random1, random2, edits };
    assert.deepEqual(parsePpmFilename(name), expected);
    assert.equal(serializePpmFilename(expected), name);
    assert.equal(serializePpmFilename(parsePpmFilename(name.toLowerCase())), name);
  }
});
test('PPM rejects wrong boundaries, extension, oversized edits and non-hex characters', () => {
  for (const name of ['', 'X0714A_09CEDA85F2B13_001', '00714A_09CEDA85F2B1_001', '00714A_09CEDA85F2B13_1000', '00714A_09CEDA85F2B13_001.ppm'])
    assert.equal(isPpmFilename(name), false);
  const fields = parsePpmFilename('00714A_09CEDA85F2B13_001');
  for (const edits of [-1, 1000, 1.1, '1']) assert.throws(() => serializePpmFilename({ ...fields, edits }));
});
test('Filesystem checksum variant is separate and never restores a lost MAC nibble', () => {
  const original = 'F78DA8_14768882B56B8_030';
  const local = toLocalPpmFilename(original);
  assert.equal(local, '478DA8_14768882B56B8_030');
  assert.equal(isLocalPpmFilename(local), true);
  // A hexadecimal checksum has the same shape as an original MAC nibble.
  assert.equal(isPpmFilename(local), true);
  assert.equal(isLocalPpmFilename('X78DA8_14768882B56B8_030'), true);
  assert.throws(() => parsePpmFilename('X78DA8_14768882B56B8_030'));
  assert.equal(local.slice(1), original.slice(1));
});
test('KWZ supplied real-world test vector exactly decodes and re-encodes all 17 bytes', () => {
  const filename = 'mbs2wyetgmq00qbern4ta0eydybc';
  const decoded = decodeKwzFilename(filename);
  assert.deepEqual([...decoded.bytes], [0x12,0xDF,0xC0,0xD1,0x31,0x50,0xAD,0xAD,0x59,0x69,0x34,0x3D,0x16,0x69,0x34,0x3D,0x16]);
  assert.equal(decoded.fsid, '12DFC0D13150ADAD59');
  assert.equal(kwzFsidToPpmFsid(decoded.fsid), '59ADAD5031D1C0DF');
  assert.equal(decoded.created.toISOString(), '2011-10-28T09:37:45.000Z');
  assert.equal(decoded.edited.toISOString(), '2011-10-28T09:37:45.000Z');
  assert.equal(encodeKwzFilename(decoded.fsid, decoded.created, decoded.edited), filename);
});
test('Nintendo uint32 timestamp boundaries are lossless, distinct timestamps stay distinct', () => {
  for (const timestamp of [0, 1, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF])
    assert.equal(dateToNintendoTimestamp(nintendoTimestampToDate(timestamp)), timestamp);
  const created = nintendoTimestampToDate(1), edited = nintendoTimestampToDate(0xFFFFFFFF);
  const filename = encodeKwzFilename('000000000000000000', created, edited);
  assert.equal(filename.length, 28);
  assert.deepEqual(decodeKwzFilename(filename).created, created);
  assert.deepEqual(decodeKwzFilename(filename).edited, edited);
  for (const timestamp of [-1, 0x100000000, NaN, 0.5]) assert.throws(() => nintendoTimestampToDate(timestamp));
  for (const date of [new Date('1999-12-31T23:59:59Z'), new Date(NaN), new Date('2000-01-01T00:00:00.001Z'), '2000-01-01'])
    assert.throws(() => dateToNintendoTimestamp(date));
  assert.throws(() => decodeKwzFilename('c'.repeat(27)));
  assert.throws(() => decodeKwzFilename('c'.repeat(27) + 'w'));
});
