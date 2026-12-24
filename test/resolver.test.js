import test from 'node:test';
import assert from 'node:assert/strict';
import { FlipnoteResolver } from '../src/resolver.js';
import { ResolutionCache } from '../src/cache.js';
import { validateMappingDatabase } from '../src/mappings.js';
import { syntheticEntry, SYNTHETIC_FSID as FSID, SYNTHETIC_PPM as PPM, memoryStorage } from '../tools/fixtures.js';
const make = options => new FlipnoteResolver({ cache: new ResolutionCache(memoryStorage(), 'test'), ...options });
const resolve = (resolver, options) => resolver.resolveFlipnote(FSID, PPM, options);

test('Verified exact bundled mapping resolves to the complete watch URL', async () => {
  const entry = syntheticEntry();
  const result = await resolve(make({ bundled: [entry] }));
  assert.equal(result.status, 'resolved');
  assert.equal(result.kwzFilename, entry.kwzFilename);
  assert.equal(result.archiveUrl, entry.evidence.archiveUrl);
  assert.equal(result.confidence, 'verified');
});
test('Historical URLs are experimental or unresolved with an empty database', async () => {
  const resolver = make({});
  for (const [fsid, name] of [['9ADB9210A000714A', '00714A_09CEDA85F2B13_001'], ['5922B03031CDD5C8', 'CDD5C8_095D7C7D0E8C0_007']]) {
    const result = await resolver.resolveFlipnote(fsid, name);
    assert.equal(result.status, fsid.startsWith('9') ? 'candidate' : 'unresolved');
    assert.equal(result.confidence, fsid.startsWith('9') ? 'experimental' : 'none');
    if (!fsid.startsWith('9')) {
      assert.equal(result.kwzFilename, null);
      assert.match(result.archiveUrl, /\/user\//);
    }
  }
});
test('Profile-only matches, root/parent matches, unverified flags and forged destinations cannot resolve', async () => {
  for (const update of [
    { originalFilename: 'ABCDEF_123456789ABCD_043' }, { verificationStatus: 'needs-review' },
    { evidence: { ...syntheticEntry().evidence, role: 'root' } },
    { evidence: { ...syntheticEntry().evidence, role: 'parent' } },
    { evidence: { ...syntheticEntry().evidence, currentFilename: 'ABCDEF_123456789ABCD_043' } },
    { evidence: { ...syntheticEntry().evidence, archiveUrl: 'https://attacker.test' } },
    { evidence: { ...syntheticEntry().evidence, currentFsid: '9000000000000001' } },
    { created: '2000-01-02T00:00:00.000Z' },
  ]) assert.equal((await resolve(make({ bundled: [{ ...syntheticEntry(), ...update }] }))).status, 'unresolved');
});
test('Distinct verified movies cause an ambiguous result; duplicate evidence does not', async () => {
  assert.equal((await resolve(make({ bundled: [syntheticEntry(1), syntheticEntry(2)] }))).status, 'ambiguous');
  assert.equal((await resolve(make({ bundled: [syntheticEntry(1)], imported: [syntheticEntry(1)] }))).status, 'resolved');
});
test('Bundled/imported conflicts and new local conflicts override previously cached certainty', async () => {
  const storage = memoryStorage();
  const cache = new ResolutionCache(storage, 'test');
  await resolve(make({ cache, bundled: [syntheticEntry()] }));
  assert.equal((await resolve(make({ cache, bundled: [syntheticEntry(2)] }))).status, 'ambiguous');
});
test('Cache hit bypasses external lookup; negative cache expires and retry bypasses it', async () => {
  let time = 0, calls = 0;
  const cache = new ResolutionCache(memoryStorage(), 'test', { now: () => time });
  const resolver = make({ cache, lookup: async () => { calls++; return { entries: [] }; } });
  assert.equal((await resolve(resolver)).status, 'unresolved');
  assert.equal((await resolve(resolver)).source, 'negative-cache');
  assert.equal(calls, 1);
  await resolve(resolver, { retry: true });
  assert.equal(calls, 2);
  time += 5 * 60 * 1000 + 1;
  await resolve(resolver);
  assert.equal(calls, 3);
  const positive = make({ cache: new ResolutionCache(memoryStorage(), 'positive'),
    lookup: async () => ({ entries: [syntheticEntry()] }) });
  await resolve(positive);
  assert.equal((await resolve(positive)).source, 'cache');
});
test('Archive adapter failures are unavailable, never confirmed missing', async () => {
  const resolver = make({ lookup: async () => { throw new Error('HTTP 403'); } });
  const result = await resolve(resolver);
  assert.equal(result.status, 'unavailable');
  assert.equal(result.kwzFilename, null);
});
test('Supported lookup precedes creator metadata and both require exact current evidence', async () => {
  const calls = [];
  const resolver = make({ lookup: async () => { calls.push('lookup'); return { entries: [] }; },
    creatorMetadata: async () => { calls.push('creator'); return { entries: [syntheticEntry()] }; } });
  assert.equal((await resolve(resolver)).source, 'creator-metadata');
  assert.deepEqual(calls, ['lookup', 'creator']);
});
test('Only explicit authoritative absence for the exact original identifiers produces missing', async () => {
  const missing = { authoritative: true, originalFsid: FSID, originalFilename: PPM, evidenceSource: 'synthetic test adapter' };
  assert.equal((await resolve(make({ lookup: async () => ({ entries: [], missing }) }))).status, 'missing');
  assert.equal((await resolve(make({ lookup: async () => ({ entries: [], missing: { ...missing, originalFilename: 'wrong' } }) }))).status, 'unresolved');
});
test('Concurrent identical requests deduplicate; cancelling one caller leaves another running', async () => {
  let calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const resolver = make({ lookup: async () => { calls++; await gate; return { entries: [syntheticEntry()] }; } });
  const first = new AbortController();
  const a = resolve(resolver, { signal: first.signal });
  const b = resolve(resolver);
  first.abort();
  await assert.rejects(a, { name: 'AbortError' });
  release();
  assert.equal((await b).status, 'resolved');
  assert.equal(calls, 1);
});
test('Cancelled requests never populate the cache and invalid input never invokes lookup', async () => {
  const storage = memoryStorage();
  const controller = new AbortController();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const resolver = make({ cache: new ResolutionCache(storage, 'test'), lookup: async () => { await gate; return { entries: [syntheticEntry()] }; } });
  const task = resolve(resolver, { signal: controller.signal });
  controller.abort();
  await assert.rejects(task);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(storage.data, {});
  await assert.rejects(resolver.resolveFlipnote('invalid', PPM));
});
test('Invalid database evidence is rejected at import instead of silently trusted', () => {
  assert.throws(() => validateMappingDatabase({ schemaVersion: 1, revision: 'test', entries: [{ ...syntheticEntry(), evidence: {} }] }));
  assert.throws(() => validateMappingDatabase({ schemaVersion: 2, revision: 'test', entries: [] }));
});
