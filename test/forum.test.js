import test from 'node:test';
import assert from 'node:assert/strict';
import { EmbedProbe, blocksForumEmbedding } from '../src/embed-probe.js';
import { isNintendoLifeForum, archiveEmbedUrl, resolveForumEmbed } from '../src/forum.js';
import { decodeKwzFilename } from '../src/kwz.js';
import { FlipnoteResolver } from '../src/resolver.js';
import { ResolutionCache } from '../src/cache.js';
import { memoryStorage, syntheticEntry, SYNTHETIC_FSID, SYNTHETIC_PPM } from '../tools/fixtures.js';

const filename = 'mtiuelneick1fo3301gwsskq0nbn';
const url = archiveEmbedUrl(filename);
const make = options => new FlipnoteResolver({ cache: new ResolutionCache(memoryStorage(), 'forum'), ...options });

test('Explicit X-Frame-Options and CSP policies produce a new-tab fallback, including challenges', async () => {
  for (const [headers, blocked] of [
    [{ 'x-frame-options': 'SAMEORIGIN' }, true], [{ 'x-frame-options': 'DENY' }, true],
    [{ 'x-frame-options': 'ALLOWALL' }, false], [{ 'x-frame-options': 'ALLOW-FROM https://www.nintendolife.com' }, false],
    [{ 'content-security-policy': "frame-ancestors 'self'" }, true],
    [{ 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" }, true],
    [{ 'content-security-policy': 'frame-ancestors https://www.nintendolife.com' }, false],
    [{ 'content-security-policy': 'frame-ancestors https://*.nintendolife.com' }, false],
    [{ 'content-security-policy': 'frame-ancestors https://*.com' }, false],
    [{ 'content-security-policy': 'frame-ancestors https://www.nintendolife.com:*' }, false],
    [{ 'content-security-policy': 'frame-ancestors https://www.nintendolife.com/forums/' }, false],
    [{ 'content-security-policy': "frame-ancestors *; frame-ancestors 'none'" }, false],
    [{ 'content-security-policy': 'frame-ancestors https://other.example' }, true],
    [{ 'x-frame-options': 'SAMEORIGIN', 'content-security-policy': 'frame-ancestors *' }, false],
    [{ 'content-security-policy': "frame-ancestors *, frame-ancestors 'self'" }, true],
    [{ 'content-security-policy-report-only': "frame-ancestors 'none'" }, false], [{}, false],
  ]) assert.equal(blocksForumEmbedding(new Headers(headers)), blocked, JSON.stringify(headers));
  for (const status of [200, 403]) {
    const probe = new EmbedProbe({ intervalMs: 0, fetchImpl: async () =>
      ({ status, headers: new Headers({ 'x-frame-options': 'SAMEORIGIN' }) }) });
    assert.equal((await probe.check(url)).status, 'blocked');
  }
  for (const headers of [{ 'X-Frame-Options': 'ALLOWALL' }, { 'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': 'frame-ancestors https://www.nintendolife.com:*' }]) {
    const probe = new EmbedProbe({ intervalMs: 0, fetchImpl: async () => ({ status: 200, headers: new Headers(headers) }) });
    assert.equal((await probe.check(url)).status, 'available');
  }
});

test('Forum sender allowlist and embed URL construction reject host and route tricks', () => {
  assert.equal(isNintendoLifeForum('https://www.nintendolife.com/forums/ds/topic?start=80'), true);
  for (const input of ['http://www.nintendolife.com/forums/ds/topic', 'https://www.nintendolife.com/news/example',
    'https://www.nintendolife.com.evil.test/forums/ds', 'https://user@www.nintendolife.com/forums/ds', 'no'])
    assert.equal(isNintendoLifeForum(input), false);
  assert.equal(url, 'https://archive.sudomemo.net/watch/embed/' + filename);
  assert.throws(() => archiveEmbedUrl(filename + '?injected'));
});

test('Embed HEAD checks classify only 200 as available and exactly 404 as not-found', async () => {
  for (const [status, expected] of [[200, 'available'], [204, 'unavailable'], [403, 'unavailable'],
    [404, 'not-found'], [405, 'unavailable'], [429, 'unavailable'], [500, 'unavailable']]) {
    const probe = new EmbedProbe({ intervalMs: 0, fetchImpl: async (input, options) => {
      assert.equal(input, url);
      assert.equal(options.method, 'HEAD');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      return { status, get body() { throw new Error('Must not read player content'); } };
    } });
    assert.equal((await probe.check(url)).status, expected);
  }
  const failing = new EmbedProbe({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal((await failing.check(url)).status, 'unavailable');
});

test('Probes validate canonical destinations, deduplicate concurrent requests, and expire cache', async () => {
  let time = 0, calls = 0;
  const probe = new EmbedProbe({ intervalMs: 0, now: () => time, fetchImpl: async () => { calls++; return { status: 404 }; } });
  const results = await Promise.all([probe.check(url), probe.check(url), probe.check(url)]);
  assert.ok(results.every(result => result.status === 'not-found'));
  assert.equal(calls, 1);
  await probe.check(url);
  assert.equal(calls, 1);
  time = 300001;
  await probe.check(url);
  assert.equal(calls, 2);
  for (const input of [url + '?x', url.replace('archive.sudomemo.net', 'attacker.test'), url.replace('/embed/', '/')])
    await assert.rejects(probe.check(input));
  assert.equal(calls, 2);
});

test('Forum example produces an experimental American candidate without claiming identity verification', async () => {
  const probe = { check: async input => { assert.match(input, /\/watch\/embed\//); return { status: 'available' }; } };
  const result = await resolveForumEmbed(make(), probe, '53D621301E22CF87', '22CF87_09096162F6ECE_001');
  assert.equal(result.status, 'available');
  assert.equal(result.confidence, 'experimental');
  const decoded = decodeKwzFilename(result.kwzFilename);
  assert.equal(decoded.fsid, '1287CF221E3021D653');
  assert.equal(decoded.edited.getTime() - decoded.created.getTime(), 1000);
  assert.equal(result.creatorUrl, 'https://archive.sudomemo.net/user/53D621301E22CF87@DSi');
});

test('Exact mappings take precedence; a candidate 404 remains distinct from authoritative absence', async () => {
  let checked;
  const probe = { check: async input => { checked = input; return { status: 'not-found', httpStatus: 404 }; } };
  const result = await resolveForumEmbed(make({ bundled: [syntheticEntry()] }), probe, SYNTHETIC_FSID, SYNTHETIC_PPM);
  assert.equal(result.status, 'not-found');
  assert.equal(result.confidence, 'verified');
  assert.equal(checked, archiveEmbedUrl(syntheticEntry().kwzFilename));
  const candidate = await resolveForumEmbed(make(), probe, '97B11DC009B67471', 'D67471_0BE6BE67241BF_000');
  assert.equal(candidate.status, 'not-found');
  assert.equal(candidate.confidence, 'experimental');
  assert.equal(candidate.kwzFilename, filename);
});

test('Unsupported revisions, ambiguous evidence and authoritative missing results never probe guesses', async () => {
  const probe = { check: async () => assert.fail('Unexpected probe') };
  assert.equal((await resolveForumEmbed(make(), probe, SYNTHETIC_FSID, SYNTHETIC_PPM)).status, 'unresolved');
  assert.equal((await resolveForumEmbed(make({ bundled: [syntheticEntry(1), syntheticEntry(2)] }), probe,
    SYNTHETIC_FSID, SYNTHETIC_PPM)).status, 'ambiguous');
  const missing = make({ lookup: async () => ({ entries: [], missing: { authoritative: true,
    originalFsid: SYNTHETIC_FSID, originalFilename: SYNTHETIC_PPM, evidenceSource: 'test' } }) });
  assert.equal((await resolveForumEmbed(missing, probe, SYNTHETIC_FSID, SYNTHETIC_PPM)).status, 'missing');
  await assert.rejects(resolveForumEmbed(make(), probe, 'invalid', SYNTHETIC_PPM));
});
