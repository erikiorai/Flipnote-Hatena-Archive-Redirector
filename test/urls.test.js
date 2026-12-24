import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHatenaUrl, isTrustedArchiveUrl, creatorArchiveUrl } from '../src/urls.js';
import { staticRedirectRules, redirectDestination, navigationDestination } from '../src/redirect.js';
import { SPECIAL_PPM_FSIDS } from '../src/fsid.js';
const FIRST = 'http://flipnote.hatena.com/9ADB9210A000714A@DSi/movie/00714A_09CEDA85F2B13_001?in=user';
const SECOND = 'http://flipnote.hatena.com/5922B03031CDD5C8@DSi/movie/CDD5C8_095D7C7D0E8C0_007';
const extension = 'chrome-extension://test/';
const rules = staticRedirectRules();
const matches = url => rules.filter(rule => rule.condition.requestDomains.includes(new URL(url).hostname)
  && new RegExp(rule.condition.regexFilter, 'i').test(url));
const encodePath = text => [...text].map(c => '%' + c.charCodeAt(0).toString(16)).join('');

test('Historical fixtures parse without inventing their KWZ matches', () => {
  assert.equal(parseHatenaUrl(FIRST).ppmFilename, '00714A_09CEDA85F2B13_001');
  assert.equal(parseHatenaUrl(SECOND).fsid, '5922B03031CDD5C8');
  assert.equal(redirectDestination(FIRST, extension), extension + 'resolver.html#' + FIRST);
});
test('Both hosts, both schemes, profiles, movies, queries and trailing slashes are supported', () => {
  for (const protocol of ['http', 'https']) for (const host of ['flipnote.hatena.com', 'ugomemo.hatena.ne.jp'])
    for (const suffix of ['', '/', '?in=channel', '/?in=user']) for (const type of ['profile', 'movie']) {
      const path = '/9ADB9210A000714A@DSi' + (type === 'movie' ? '/movie/00714A_09CEDA85F2B13_001' : '');
      const url = `${protocol}://${host}${path}${suffix}`;
      assert.equal(parseHatenaUrl(url).type, type);
      assert.ok(matches(url).length || navigationDestination({ url, frameId: 0 }, extension), url);
    }
});
test('Every path character may be percent-encoded including special FSIDs', () => {
  for (const fsid of ['9ADB9210A000714A', ...SPECIAL_PPM_FSIDS]) {
    for (const text of [`${fsid}@DSi`, `${fsid}@DSi/movie/00714A_09CEDA85F2B13_001/`]) {
      for (const path of [text, text.toLowerCase(), encodePath(text), encodePath(text.toLowerCase())]) {
        const url = 'https://ugomemo.hatena.ne.jp/' + path + '?in=user';
        assert.ok(parseHatenaUrl(url), url);
        assert.ok(matches(url).length || navigationDestination({ url, frameId: 0 }, extension), url);
      }
    }
  }
});
test('All malformed and unrelated routes stay unchanged and never match navigation rules', () => {
  const urls = [
    FIRST.replace('9ADB9210', 'AADB9210'), FIRST.replace('9ADB9210', '9ADB9211'),
    FIRST.replace('00714A_', 'X0714A_'), FIRST.replace('001?', '0001?'),
    FIRST.replace('flipnote.hatena.com', 'flipnote.hatena.com.attacker.test'),
    FIRST.replace('http:', 'ftp:'), FIRST.replace('http://', 'http://attacker@'),
    FIRST.replace('.com/', '.com:8080/'), FIRST.replace('/movie/', '/channel/'),
    FIRST.replace('_001?', '_001/extra?'), FIRST.replace('00714A', '%ZZ714A'),
    FIRST.replace('@DSi', '%2540DSi'), FIRST.replace('movie', 'mov%00ie'),
    'https://archive.sudomemo.net/watch/mbs2wyetgmq00qbern4ta0eydybc',
    extension + 'resolver.html#' + FIRST, 'https://flipnote.hatena.com/thankyou',
  ];
  for (const url of urls) {
    assert.equal(parseHatenaUrl(url), null, url);
    assert.equal(matches(url).length, 0, url);
    assert.equal(redirectDestination(url, extension), null);
  }
});
test('Static rules redirect profiles only, and all navigation rules are main-frame only', () => {
  const rule = staticRedirectRules()[0];
  const profile = 'https://flipnote.hatena.com/9ADB9210A000714A@DSi/?in=user';
  assert.equal(profile.replace(new RegExp(rule.condition.regexFilter, 'i'),
    rule.action.redirect.regexSubstitution.replace(/\\(\d)/g, '$$$1')), creatorArchiveUrl('9ADB9210A000714A'));
  assert.equal(new RegExp(rule.condition.regexFilter, 'i').test(FIRST), false);
  for (const entry of rules) assert.deepEqual(entry.condition.resourceTypes, ['main_frame']);
  const encoded = FIRST.replace('@', '%40').replace('9ADB', '%39ADB');
  assert.ok(navigationDestination({ url: encoded, frameId: 0 }, extension));
  assert.equal(navigationDestination({ url: encoded, frameId: 1 }, extension), null);
  assert.equal(navigationDestination({ url: FIRST, frameId: 1 }, extension), null);
  assert.equal(navigationDestination({ url: 'https://archive.sudomemo.net/', frameId: 0 }, extension), null);
});
test('Destination allowlist rejects host tricks, credentials, query injection and invalid filenames', () => {
  assert.ok(isTrustedArchiveUrl('https://archive.sudomemo.net/watch/mbs2wyetgmq00qbern4ta0eydybc'));
  assert.ok(isTrustedArchiveUrl(creatorArchiveUrl('9ADB9210A000714A')));
  for (const url of ['http://archive.sudomemo.net/user/9ADB9210A000714A@DSi',
    'https://archive.sudomemo.net.attacker.test/watch/mbs2wyetgmq00qbern4ta0eydybc',
    'https://attacker@archive.sudomemo.net/watch/mbs2wyetgmq00qbern4ta0eydybc',
    'https://archive.sudomemo.net/watch/' + 'c'.repeat(27) + 'w',
    creatorArchiveUrl('9ADB9210A000714A') + '?next=https://attacker.test', 'javascript:alert(1)'])
    assert.equal(isTrustedArchiveUrl(url), false);
});
