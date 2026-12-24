import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { buildMapping } from '../tools/build-mapping.js';
import { readKwzMetadata, readPpmMetadata } from '../tools/metadata.js';
import { makeZip } from '../tools/zip.js';
import { browserManifest } from '../tools/build.js';
import { syntheticEntry, SYNTHETIC_FSID, SYNTHETIC_PPM } from '../tools/fixtures.js';

function packedName(bytes, offset, filename = SYNTHETIC_PPM) {
  bytes.set(Buffer.from(filename.slice(0, 6), 'hex'), offset);
  bytes.set(Buffer.from(filename.slice(7, 20)), offset + 3);
  new DataView(bytes.buffer).setUint16(offset + 16, Number(filename.slice(-3)), true);
}
function syntheticKwz() {
  const bytes = new Uint8Array(8 + 0xCC);
  bytes.set(Buffer.from('KFH\x00'));
  const view = new DataView(bytes.buffer);
  view.setUint32(4, 0xCC, true);
  view.setUint32(12, 1, true);
  view.setUint32(16, 1, true);
  for (const offset of [0x10, 0x1A, 0x24]) bytes.set(Buffer.from('12010000000000005000', 'hex'), 8 + offset);
  for (const offset of [0x70, 0x8C, 0xA8]) packedName(bytes, 8 + offset);
  return bytes;
}
function syntheticPpm() {
  const bytes = new Uint8Array(0x9E);
  bytes.set(Buffer.from('PARA'));
  bytes.set(Buffer.from('0200000000000050', 'hex'), 0x56);
  bytes.set(Buffer.from('0100000000000050', 'hex'), 0x5E);
  packedName(bytes, 0x66, 'ABCDEF_123456789ABCD_041');
  packedName(bytes, 0x78);
  new DataView(bytes.buffer).setInt32(0x9A, 1, true);
  return bytes;
}
test('Metadata-only KFH parser separates root, parent and current, and detects truncation', () => {
  const bytes = syntheticKwz();
  packedName(bytes, 8 + 0x70, 'ABCDEF_123456789ABCD_040');
  packedName(bytes, 8 + 0x8C, 'ABCDEF_123456789ABCD_041');
  const metadata = readKwzMetadata(bytes);
  assert.equal(metadata.root.filename, 'ABCDEF_123456789ABCD_040');
  assert.equal(metadata.parent.filename, 'ABCDEF_123456789ABCD_041');
  assert.equal(metadata.current.filename, SYNTHETIC_PPM);
  assert.equal(metadata.current.fsid, SYNTHETIC_FSID);
  assert.equal(metadata.edited, '2000-01-01T00:00:01.000Z');
  assert.throws(() => readKwzMetadata(bytes.subarray(0, 100)));
});
test('Metadata-only PPM parser reads the embedded timestamp independently of the filename', () => {
  const bytes = syntheticPpm();
  new DataView(bytes.buffer).setInt32(0x9A, 42, true);
  const metadata = readPpmMetadata(bytes);
  assert.equal(metadata.current.fsid, SYNTHETIC_FSID);
  assert.equal(metadata.current.filename, SYNTHETIC_PPM);
  assert.equal(metadata.parent.fsid, '5000000000000002');
  assert.equal(metadata.parent.filename, 'ABCDEF_123456789ABCD_041');
  assert.equal(metadata.edited, '2000-01-01T00:00:42.000Z');
  assert.throws(() => readPpmMetadata(bytes.subarray(0, 20)));
});
test('Offline builder merges evidence, reports collisions, and never promotes extracted candidates', async () => {
  const temporary = await mkdtemp(path.join(tmpdir(), 'flipnote-mapping-test-'));
  try {
    const input = path.join(temporary, 'input'), output = path.join(temporary, 'output');
    await mkdir(input);
    await writeFile(path.join(input, syntheticEntry().kwzFilename + '.kwz'), syntheticKwz());
    await writeFile(path.join(input, 'local-original.ppm'), syntheticPpm());
    await writeFile(path.join(input, 'evidence.json'), JSON.stringify({ schemaVersion: 1, revision: 'synthetic', entries: [syntheticEntry(1), syntheticEntry(2)] }));
    const report = await buildMapping({ input, output });
    assert.equal(report.verified, 2);
    assert.equal(report.records, 3);
    assert.equal(report.collisions.length, 1);
    assert.equal(report.warnings.length, 0);
    assert.equal(report.pairedComparisons.length, 1);
    assert.equal(report.pairedComparisons[0].ppmEditedEqualsKwzCreated, true);
    assert.equal(report.pairedComparisons[0].ppmEditedEqualsKwzEdited, true);
    const database = JSON.parse(await readFile(path.join(output, 'mappings.json'), 'utf8'));
    assert.equal(database.entries.filter(entry => entry.verificationStatus === 'needs-review').length, 1);
    const second = await buildMapping({ input, output, merge: path.join(output, 'mappings.json') });
    assert.equal(second.records, 3);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
test('Browser distributions use separate MV3 background implementations and minimal permissions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url), 'utf8'));
  const firefox = browserManifest('firefox', manifest), chromium = browserManifest('chromium', manifest);
  assert.equal(firefox.manifest_version, 3);
  assert.deepEqual(firefox.background, { scripts: ['background.js'], type: 'module' });
  assert.equal(chromium.background.service_worker, 'background.js');
  assert.ok(!firefox.permissions.includes('webRequestBlocking'));
  assert.ok(!chromium.permissions.includes('tabs'));
  assert.deepEqual(chromium.host_permissions, ['http://*/*', 'https://*/*']);
  assert.deepEqual(chromium.content_scripts[0].matches, ['http://*/*', 'https://*/*']);
  assert.deepEqual(chromium.content_scripts[0].exclude_matches, ['*://archive.sudomemo.net/*']);
  assert.equal(chromium.content_scripts[0].all_frames, true);
  assert.deepEqual(chromium.content_scripts[0].js, ['ui/forum.js']);
  assert.deepEqual(chromium.content_scripts[0].css, ['ui/forum.css']);
  assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions.required, ['none']);
});
test('ZIP writer emits valid deterministic deflated records and central-directory offsets', () => {
  const original = Buffer.from('synthetic package test');
  const zip = makeZip([{ name: 'manifest.json', data: original }]);
  assert.deepEqual(zip, makeZip([{ name: 'manifest.json', data: original }]));
  assert.equal(zip.readUInt32LE(0), 0x04034B50);
  const nameLength = zip.readUInt16LE(26), compressedLength = zip.readUInt32LE(18);
  assert.deepEqual(inflateRawSync(zip.subarray(30 + nameLength, 30 + nameLength + compressedLength)), original);
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054B50);
  const central = zip.readUInt32LE(end + 16);
  assert.equal(zip.readUInt32LE(central), 0x02014B50);
  assert.equal(zip.readUInt32LE(central + 42), 0);
});
