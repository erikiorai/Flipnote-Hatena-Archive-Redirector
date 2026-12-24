import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLegacyPlayer, isLegacyEmbedPage, parseLegacyUfoScript } from '../src/legacy-player.js';
import { EmbedProbe, blocksForumEmbedding } from '../src/embed-probe.js';

const source = 'https://flipnote.hatena.com/js/flipplayer_s.swf';
const vars = 'did=5A4B20B059A63958&file=A63958_0962E3EC9F98B_004';
const page = 'https://blog.example/posts/old-flipnotes';
const expected = { fsid: '5A4B20B059A63958', filename: 'A63958_0962E3EC9F98B_004' };
const parse = (sources = [source], flashvars = [vars]) => parseLegacyPlayer({ sources, flashvars }, page);
const ufoScript = `var FO = { movie:"${source}",width:"279",height:"240",majorversion:"7",build:"0",autoplay:"false",allowscriptaccess:"always",allowfullscreen:"true",wmode:"transparent",bgcolor:"#FFFFFF",flashvars:"${vars}" }; UFO.create(FO, "flvplayer1");`;

test('Reads the exact literal UFO configuration without executing JavaScript', () => {
  const [parsed] = parseLegacyUfoScript(ufoScript,page);
  assert.deepEqual({fsid:parsed.fsid,filename:parsed.filename},expected);
  assert.equal(parsed.targetId,'flvplayer1');
  assert.deepEqual(parsed.player,{sources:[source],flashvars:[vars]});
  assert.equal(parseLegacyUfoScript(ufoScript.replaceAll('"',"'"),page).length,1);
  assert.equal(parseLegacyUfoScript(ufoScript.replace(/\bFO\b/g,'playerConfig'),page).length,1);
  for(const script of [ufoScript.replace('flashvars:"'+vars+'"','flashvars:getVariables()'),
    ufoScript.replace('UFO.create(FO','UFO.create(otherConfig'),
    ufoScript.replace(source,'https://attacker.example/player.swf'),
    '/* '+ufoScript+' */','// '+ufoScript,JSON.stringify(ufoScript),
    'var example='+JSON.stringify(ufoScript)+';', 'x'.repeat(65537)])
    assert.deepEqual(parseLegacyUfoScript(script,page),[]);
});

test('Parses the supplied Flash/Ruffle parameters without fetching the SWF', () => {
  assert.deepEqual(parse(), expected);
  assert.deepEqual(parse([source, source.replace('https:', 'http:')], [vars, vars]), expected);
  assert.deepEqual(parse([source + '?' + vars], []), expected);
  assert.deepEqual(parse(['//ugomemo.hatena.ne.jp/js/flipplayer.swf'], [vars.replace('&', '&amp;')]), expected);
  assert.deepEqual(parse([source], [vars.toLowerCase()]), expected);
  assert.deepEqual(parse([source], [vars.replace('did=', 'DID=').replace('file=', 'FILE=')]), expected);
});

test('Rejects unknown SWFs, missing/conflicting fields, malformed values and oversized input', () => {
  for (const sources of [[], [source.replace('flipnote.hatena.com', 'attacker.test')],
    [source.replace('flipnote.hatena.com', 'flipnote.hatena.com.evil.test')],
    [source.replace('/js/flipplayer_s.swf', '/other.swf')], [source.replace('https://', 'https://user@')],
    [source.replace('flipnote.hatena.com', 'flipnote.hatena.com:123')], [source, 'https://other.example/movie.swf']])
    assert.equal(parse(sources), null);
  for (const flashvars of [[], ['did=5A4B20B059A63958'], [vars + '&did=5000000000000001'],
    [vars + '&file=A63958_0962E3EC9F98B_003'], [vars.replace('004', '004.ppm')],
    [vars.replace('5A4B20B059A63958', 'invalid')], ['x'.repeat(4097)], Array(9).fill(vars)])
    assert.equal(parse([source], flashvars), null);
  assert.equal(parseLegacyPlayer({sources:[source],flashvars:[vars]}, 'file:///local.html'), null);
});

test('Legacy handlers run on web pages and frames, excluding archive and browser pages', () => {
  assert.equal(isLegacyEmbedPage(page), true);
  assert.equal(isLegacyEmbedPage('http://www.nintendolife.com/news/2009/example'), true);
  for (const input of ['https://archive.sudomemo.net/watch/example', 'http://archive.sudomemo.net:123/',
    'file:///local.html', 'about:blank', 'chrome://extensions', 'https://user:pass@blog.example/'])
    assert.equal(isLegacyEmbedPage(input), false);
});

test('Framing permissions and cached availability are evaluated for the actual containing site', async () => {
  const headers = new Headers({'Content-Security-Policy':'frame-ancestors https://blog.example'});
  assert.equal(blocksForumEmbedding(headers, page), false);
  assert.equal(blocksForumEmbedding(headers, 'https://www.nintendolife.com/forums/ds'), true);
  assert.equal(blocksForumEmbedding(headers, 'http://blog.example/'), true);
  let calls = 0;
  const probe = new EmbedProbe({intervalMs:0,fetchImpl:async()=> {calls++;return {status:200,headers};}});
  const embed = 'https://archive.sudomemo.net/watch/embed/mtiuelneick1fo3301gwsskq0nbn';
  assert.equal((await probe.check(embed,{parentUrl:page})).status, 'available');
  assert.equal((await probe.check(embed,{parentUrl:'https://www.nintendolife.com/forums/ds'})).status, 'blocked');
  assert.equal((await probe.check(embed,{parentUrl:page + '/next'})).status, 'available');
  assert.equal(calls, 2);
});
