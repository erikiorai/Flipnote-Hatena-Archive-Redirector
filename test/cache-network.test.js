import test from 'node:test';
import assert from 'node:assert/strict';
import { ResolutionCache } from '../src/cache.js';
import { ArchiveClient } from '../src/archive.js';
import { memoryStorage } from '../tools/fixtures.js';

test('Cache invalidation, bounds, expiration, and clear preserve unrelated storage', async () => {
  const storage = memoryStorage();
  await storage.set({ importedMappings: { keep: true } });
  let now = 0;
  const cache = new ResolutionCache(storage, 'one', { now: () => now, maxEntries: 2 });
  await cache.set('a', { status: 'resolved' });
  await cache.set('b', { status: 'unresolved' });
  await cache.set('c', { status: 'unresolved' });
  assert.equal(Object.keys(storage.data).filter(k => k.startsWith('resolution-')).length, 2);
  assert.equal(await cache.get('missing'), null);
  const changed = new ResolutionCache(storage, 'two');
  assert.equal(await changed.get('a'), null);
  now += 5 * 60 * 1000 + 1;
  assert.equal(await cache.get('c'), null);
  const generation = cache.generation;
  await cache.clear();
  await cache.set('stale', { status: 'resolved' }, generation);
  assert.deepEqual(storage.data, { importedMappings: { keep: true } });
});
test('Archive JSON client omits credentials/referrer, rejects redirects and foreign hosts', async () => {
  let request;
  const client = new ArchiveClient({ intervalMs: 0, fetchImpl: async (url, options) => {
    request = { url, options };
    return Response.json({ entries: [] });
  } });
  assert.deepEqual(await client.getJson('https://archive.sudomemo.net/documented-test-only'), { entries: [] });
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.referrerPolicy, 'no-referrer');
  await assert.rejects(client.getJson('https://attacker.test/api'));
  await assert.rejects(client.getJson('https://attacker@archive.sudomemo.net/api'));
});
test('Clearing waits for a pending storage write and cannot be undone by that write', async () => {
  const storage = memoryStorage();
  const originalSet = storage.set;
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const begun = new Promise(resolve => { started = resolve; });
  storage.set = async values => { started(); await gate; await originalSet(values); };
  const cache = new ResolutionCache(storage, 'test');
  const pendingWrite = cache.set('old', { status: 'resolved' });
  await begun;
  const clearing = cache.clear();
  release();
  await Promise.all([pendingWrite, clearing]);
  assert.equal(await cache.get('old'), null);
  assert.deepEqual(storage.data, {});
});
test('Archive JSON client treats HTTP, wrong content types and malformed JSON as failures', async () => {
  for (const response of [new Response('', { status: 404 }), new Response('<html>blocked</html>'),
    new Response('bad', { headers: { 'content-type': 'application/json' } })]) {
    const client = new ArchiveClient({ intervalMs: 0, fetchImpl: async () => response });
    await assert.rejects(client.getJson('https://archive.sudomemo.net/test-only'));
  }
});
test('Archive requests time out and can be cancelled even if a mock ignores abort', async () => {
  // Keep the event loop alive while AbortSignal.timeout uses its unref timer.
  const keepAlive = setInterval(() => {}, 1000);
  try {
    const client = new ArchiveClient({ intervalMs: 0, timeoutMs: 15, fetchImpl: () => new Promise(() => {}) });
    await assert.rejects(client.getJson('https://archive.sudomemo.net/test-only'), { name: 'TimeoutError' });
    const controller = new AbortController();
    const request = client.getJson('https://archive.sudomemo.net/test-only', { signal: controller.signal });
    controller.abort();
    await assert.rejects(request, { name: 'AbortError' });
  } finally { clearInterval(keepAlive); }
});
test('Archive requests are serialized and rate-limited without retry storms', async () => {
  const times = [];
  let active = 0, peak = 0;
  const client = new ArchiveClient({ intervalMs: 20, fetchImpl: async () => {
    times.push(Date.now());
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return Response.json({});
  } });
  await Promise.all([client.getJson('https://archive.sudomemo.net/test-only'), client.getJson('https://archive.sudomemo.net/test-only')]);
  assert.equal(peak, 1);
  assert.ok(times[1] - times[0] >= 18);
});
