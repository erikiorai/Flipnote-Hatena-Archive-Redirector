import test from 'node:test';
import assert from 'node:assert/strict';
import { ppmFilenameToNintendoTimestamp } from '../src/ppm.js';
import { predictDsiLibraryFilename, predictEuropeanDsiLibraryFilename } from '../src/conversion.js';
import { decodeKwzFilename, dateToNintendoTimestamp } from '../src/kwz.js';
import { FlipnoteResolver } from '../src/resolver.js';
import { ResolutionCache } from '../src/cache.js';
import { memoryStorage } from '../tools/fixtures.js';

// Creator-supplied observations, not a production mapping table.
const FSID = '97B11DC009B67471';
const pairs = [
  ['D67471_0BE6BE67241BF_000', 'mtiuelneick1fo3301gwsskq0nbn', 399824573, 399824573],
  ['A67471_0C1953B05C6C7_000', 'mtiuelneick1fo2kjc3wtftcdvac', 406462606, 406462606],
  ['S67471_0BFD506701959_001', 'mtiuelneick1fo3kwcwwtbivcvac', 402786478, 402786479],
];

test('Tick conversion independently reproduces all three creator-supplied KWZ names', () => {
  for (const [ppm, kwz, created, edited] of pairs) {
    assert.equal(ppmFilenameToNintendoTimestamp(ppm), created);
    assert.equal(predictDsiLibraryFilename(FSID, ppm, '14'), kwz);
    assert.equal(predictEuropeanDsiLibraryFilename(FSID, ppm), kwz);
    const observed = decodeKwzFilename(kwz);
    assert.equal(observed.fsid, '147174B609C01DB197');
    assert.equal(dateToNintendoTimestamp(observed.created), created);
    assert.equal(dateToNintendoTimestamp(observed.edited), edited);
  }
});

test('Uses integer SDK tick rounding and the full 13-hex field, independent of checksum', () => {
  assert.equal(ppmFilenameToNintendoTimestamp('000000_0000000000001_000'), 0);
  assert.equal(ppmFilenameToNintendoTimestamp('000000_000000007FD88_000'), 0);
  assert.equal(ppmFilenameToNintendoTimestamp('000000_000000007FD89_000'), 1);
  assert.equal(ppmFilenameToNintendoTimestamp(pairs[0][0].toLowerCase()), pairs[0][2]);
  assert.equal(ppmFilenameToNintendoTimestamp('067471_0BFD506701959_001'), pairs[2][2]);
  assert.notEqual(Number(BigInt('0x0BE6BE67241BF') * 64n / 33513982n), pairs[0][2]);
});

test('Malformed and overflowing inputs fail, prefix is explicit, higher revisions are withheld', () => {
  for (const name of ['', null, 'S67471_0BFD506701959_001.ppm', '000000_FFFFFFFFFFFFF_000'])
    assert.throws(() => ppmFilenameToNintendoTimestamp(name));
  assert.throws(() => predictDsiLibraryFilename(FSID, pairs[0][0]));
  assert.throws(() => predictDsiLibraryFilename(FSID, pairs[0][0], '15'));
  assert.throws(() => predictDsiLibraryFilename('bad', pairs[0][0], '14'));
  assert.equal(predictEuropeanDsiLibraryFilename('5000000000000001', pairs[0][0]), null);
  assert.equal(predictEuropeanDsiLibraryFilename(FSID, 'S67471_0BFD506701959_002'), null);
});

test('Calculated links use an empty database, remain experimental, and are not cached as evidence', async () => {
  const storage = memoryStorage();
  const resolver = new FlipnoteResolver({ cache: new ResolutionCache(storage, 'ticks') });
  for (const [ppm, kwz] of pairs.slice(0, 2)) {
    const result = await resolver.resolveFlipnote(FSID, ppm);
    assert.equal(result.status, 'candidate');
    assert.equal(result.confidence, 'experimental');
    assert.equal(result.kwzFilename, kwz);
    assert.equal(result.archiveUrl, 'https://archive.sudomemo.net/watch/' + kwz);
    assert.equal(result.evidence, undefined);
  }
  // S is a checksum-local name, not a valid original Hatena URL filename.
  await assert.rejects(resolver.resolveFlipnote(FSID, pairs[2][0]));
  const revision = await resolver.resolveFlipnote(FSID, '067471_0BFD506701959_001');
  assert.equal(revision.kwzFilename, pairs[2][1]);
  assert.equal(revision.status, 'candidate');
  assert.deepEqual(storage.data, {});
});
