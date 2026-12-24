// Optional real Chromium integration check. Run with an explicit browser executable.
// Uses a fresh profile and blocks DNS so tests never download archive content.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { staticRedirectRules } from '../src/redirect.js';
import { syntheticEntry, SYNTHETIC_FSID, SYNTHETIC_PPM } from './fixtures.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const executable = process.argv[2];
if (!executable) throw new Error('Usage: node tools/browser-smoke.js <Chromium browser executable>');
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 0;
    this.pending = new Map();
    this.errors = [];
    this.requests = [];
    this.interceptors = new Map();
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown' || message.method === 'Runtime.consoleAPICalled') this.errors.push(message.params);
      if (message.method === 'Network.requestWillBeSent') this.requests.push(message.params.request.url);
      if (message.method === 'Fetch.requestPaused') {
        const handler = this.interceptors.get(message.sessionId);
        if (handler) handler(message.params).catch(error => this.errors.push({ interceptionError: error.message }));
      }
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
      }
    });
  }
  async send(method, params = {}, sessionId) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  async evaluate(expression, sessionId) {
    const response = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
}
const profile = await mkdtemp(path.join(tmpdir(), 'flipnote-browser-test-'));
const extensionPath = path.join(root, 'dist/chromium');
let browser, socket;
try {
  browser = spawn(executable, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--enable-unsafe-extension-debugging', 'about:blank'],
  { windowsHide: true, stdio: 'ignore' });
  browser.on('error', error => console.error(error.message));
  let endpoint;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { endpoint = (await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/); break; }
    catch { await wait(100); }
  }
  if (!endpoint) throw new Error('Browser did not start a debugging endpoint');
  socket = new WebSocket(`ws://127.0.0.1:${endpoint[0]}${endpoint[1]}`);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  const cdp = new Cdp(socket);
  const { id: extensionId } = await cdp.send('Extensions.loadUnpacked', { path: extensionPath });
  let worker;
  for (let attempt = 0; attempt < 50; attempt++) {
    const targets = await cdp.send('Target.getTargets');
    worker = targets.targetInfos.find(info => info.type === 'service_worker' && info.url === `chrome-extension://${extensionId}/background.js`);
    if (worker) break;
    await wait(100);
  }
  if (!worker) throw new Error('Unpacked extension service worker did not load');
  const { sessionId: workerSession } = await cdp.send('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
  await cdp.send('Runtime.enable', {}, workerSession);
  await cdp.send('Runtime.runIfWaitingForDebugger', {}, workerSession);
  await wait(300);
  const supported = await cdp.evaluate(`Promise.all(${JSON.stringify(staticRedirectRules())}.map(rule => chrome.declarativeNetRequest.isRegexSupported({regex:rule.condition.regexFilter,isCaseSensitive:true,requireCapturing:true})))`, workerSession);
  assert.ok(supported.every(result => result.isSupported), JSON.stringify(supported));
  assert.deepEqual(await cdp.evaluate('chrome.declarativeNetRequest.getEnabledRulesets()', workerSession), ['profiles']);
  const base = worker.url.slice(0, -'background.js'.length);
  const version = await cdp.send('Browser.getVersion');
  const historical = 'http://flipnote.hatena.com/9ADB9210A000714A@DSi/movie/00714A_09CEDA85F2B13_001?in=user';
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Page.navigate', { url: historical }, sessionId);
  let page;
  for (let attempt = 0; attempt < 80; attempt++) {
    page = await cdp.evaluate('({url:location.href,heading:document.querySelector("h1")?.textContent,filename:document.getElementById("filename")?.textContent})', sessionId);
    if (page.heading === 'Calculated archive link available') break;
    await wait(100);
  }
  // Browsers may upgrade HTTP to HTTPS before the navigation observer sees it.
  assert.ok([historical, historical.replace(/^http:/, 'https:')]
    .some(original => page.url === base + 'resolver.html#' + original), page.url);
  assert.equal(page.heading, 'Calculated archive link available');
  assert.equal(page.filename, '00714A_09CEDA85F2B13_001');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, sessionId);
  const light = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  await writeFile(path.join(root, 'dist/resolver-light.png'), Buffer.from(light.data, 'base64'));
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, sessionId);
  const dark = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  await writeFile(path.join(root, 'dist/resolver-dark.png'), Buffer.from(dark.data, 'base64'));
  // Real supplied pair: calculation displays the exact link and waits for a click.
  await cdp.send('Network.enable', {}, sessionId);
  const supplied = 'http://flipnote.hatena.com/97B11DC009B67471@DSi/movie/D67471_0BE6BE67241BF_000';
  const calculatedUrl = 'https://archive.sudomemo.net/watch/mtiuelneick1fo3301gwsskq0nbn';
  await cdp.send('Page.navigate', { url: supplied }, sessionId);
  for (let attempt = 0; attempt < 60; attempt++) {
    page = await cdp.evaluate('({url:location.href,href:document.getElementById("candidate")?.href,hidden:document.getElementById("candidate")?.hidden})', sessionId);
    if (page.href === calculatedUrl && !page.hidden) break;
    await wait(100);
  }
  assert.equal(page.href, calculatedUrl);
  assert.equal(page.hidden, false);
  assert.ok([supplied, supplied.replace(/^http:/, 'https:')]
    .some(original => page.url === base + 'resolver.html#' + original), page.url);
  assert.ok(!cdp.requests.includes(calculatedUrl), 'Experimental link must not navigate automatically');
  await cdp.evaluate('document.getElementById("candidate").click()', sessionId);
  for (let attempt = 0; attempt < 60 && !cdp.requests.includes(calculatedUrl); attempt++) await wait(100);
  assert.ok(cdp.requests.includes(calculatedUrl), 'Explicit click opens calculated destination');
  // Verify a fully percent-encoded Japanese-domain URL through actual DNR.
  const encoded = 'https://ugomemo.hatena.ne.jp/' + [...'5922B03031CDD5C8@DSi/movie/CDD5C8_095D7C7D0E8C0_007/']
    .map(c => '%' + c.charCodeAt(0).toString(16)).join('') + '?in=channel';
  await cdp.send('Page.navigate', { url: encoded }, sessionId);
  for (let attempt = 0; attempt < 60; attempt++) {
    page = await cdp.evaluate('({url:location.href,filename:document.getElementById("filename")?.textContent})', sessionId);
    if (page.filename === 'CDD5C8_095D7C7D0E8C0_007') break;
    await wait(100);
  }
  assert.equal(page.filename, 'CDD5C8_095D7C7D0E8C0_007');
  assert.ok(page.url.startsWith(base + 'resolver.html#'));
  const settings = await cdp.send('Target.createTarget', { url: base + 'options.html' });
  const { sessionId: settingsSession } = await cdp.send('Target.attachToTarget', { targetId: settings.targetId, flatten: true });
  await wait(300);
  const clear = await cdp.evaluate('chrome.runtime.sendMessage({type:"clear-cache"})', settingsSession);
  assert.deepEqual(clear, { ok: true, value: { cleared: true } });
  const imported = await cdp.evaluate(`chrome.runtime.sendMessage({type:'import-mappings',database:${JSON.stringify({ schemaVersion: 1, revision: 'synthetic-browser-test', entries: [syntheticEntry()] })}})`, settingsSession);
  assert.equal(imported.ok, true);
  await cdp.send('Network.enable', {}, sessionId);
  const syntheticUrl = `https://flipnote.hatena.com/${SYNTHETIC_FSID}@DSi/movie/${SYNTHETIC_PPM}`;
  await cdp.send('Page.navigate', { url: syntheticUrl }, sessionId);
  for (let attempt = 0; attempt < 80 && !cdp.requests.includes(syntheticEntry().evidence.archiveUrl); attempt++) await wait(100);
  assert.ok(cdp.requests.includes(syntheticEntry().evidence.archiveUrl), 'A synthetic verified mapping should navigate to its exact watch URL');
  // DNS remains blocked: this tests the target URL without fetching a movie.
  const profileUrl = 'https://flipnote.hatena.com/9ADB9210A000714A@DSi/?in=user';
  await cdp.send('Page.navigate', { url: profileUrl }, sessionId);
  const expectedProfile = 'https://archive.sudomemo.net/user/9ADB9210A000714A@DSi';
  for (let attempt = 0; attempt < 60 && !cdp.requests.includes(expectedProfile); attempt++) await wait(100);
  assert.ok(cdp.requests.includes(expectedProfile), 'Static profile rule should preserve the creator destination');
  assert.equal((await cdp.evaluate('chrome.runtime.sendMessage({type:"remove-mappings"})', settingsSession)).ok, true);
  // Serve a synthetic forum document and HEAD responses; never fetch live forum/media content.
  // Chromium doesn't expose these extension-worker fetches through Fetch interception.
  // Mock only HEAD in the isolated worker; bundled-file requests retain native fetch.
  await cdp.evaluate(`(() => {
    const nativeFetch = globalThis.fetch.bind(globalThis);
    globalThis.forumHeadChecks = [];
    globalThis.fetch = async (input, options) => {
      if (options?.method !== 'HEAD') return nativeFetch(input, options);
      const url = String(input);
      globalThis.forumHeadChecks.push(url);
      const status = url.endsWith('mtiuelneick1fo2kjc3wtftcdvac') ? 404
        : url.endsWith('mtiuelneick1fo3301gwsskq0nbn') ? 403 : 200;
      const headers = url.endsWith(${JSON.stringify(syntheticEntry().kwzFilename)}) ? {'Content-Security-Policy':'frame-ancestors *'}
        : status === 403 ? {'X-Frame-Options':'SAMEORIGIN'}
        : status === 200 ? {'X-Frame-Options':'SAMEORIGIN', 'Content-Security-Policy':'frame-ancestors https://www.nintendolife.com:*'} : {};
      return new Response(null, {status, headers});
    };
  })()`, workerSession);
  const forumTarget = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: forumSession } = await cdp.send('Target.attachToTarget', { targetId: forumTarget.targetId, flatten: true });
  await cdp.send('Page.enable', {}, forumSession);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 2000, deviceScaleFactor: 1, mobile: false }, forumSession);
  const americanToken = '[flipnote:53D621301E22CF87:22CF87_09096162F6ECE_001]';
  const missingToken = '[ugomemo:97B11DC009B67471:A67471_0C1953B05C6C7_000]';
  const forumHtml = `<html><body><p id="success">Before ${americanToken} after</p><p id="missing">${missingToken}</p><code>${americanToken}</code><textarea>${missingToken}</textarea><p id="dynamic"></p></body></html>`;
  cdp.interceptors.set(forumSession, async ({ requestId }) => {
    await cdp.send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
      body: Buffer.from(forumHtml).toString('base64') }, forumSession);
  });
  await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://www.nintendolife.com/*' }] }, forumSession);
  await cdp.send('Page.navigate', { url: 'https://www.nintendolife.com/forums/ds/synthetic-extension-test' }, forumSession);
  let forumPage;
  for (let attempt = 0; attempt < 120; attempt++) {
    forumPage = await cdp.evaluate(`({frames:document.querySelectorAll('[data-flipnote-archive] iframe').length,
      src:document.querySelector('#success iframe')?.getAttribute('src'),
      state:document.querySelector('#success [data-flipnote-archive]')?.dataset.state,
      missing:document.querySelector('#missing .fna-panel')?.textContent,
      code:document.querySelector('code')?.textContent, textarea:document.querySelector('textarea')?.value,
      surrounding:document.querySelector('#success')?.textContent})`, forumSession);
    if (forumPage.src && forumPage.missing?.includes('returned 404')) break;
    await wait(100);
  }
  assert.equal(forumPage.frames, 2);
  assert.match(forumPage.src ?? '', /^https:\/\/archive\.sudomemo\.net\/watch\/embed\//,
    JSON.stringify({ forumPage, errors: cdp.errors }));
  assert.match(forumPage.missing, /This Flipnote was not found/);
  assert.equal(forumPage.state, 'available');
  assert.equal(forumPage.code, americanToken);
  assert.equal(forumPage.textarea, missingToken);
  assert.ok(forumPage.surrounding.startsWith('Before ') && forumPage.surrounding.endsWith(' after'));
  const unavailableToken = '[flipnote:97B11DC009B67471:D67471_0BE6BE67241BF_000]';
  await cdp.evaluate(`document.getElementById('dynamic').textContent=${JSON.stringify(unavailableToken)}`, forumSession);
  for (let attempt = 0; attempt < 80; attempt++) {
    forumPage = await cdp.evaluate('document.querySelector("#dynamic [data-flipnote-archive]")?.dataset.state', forumSession);
    if (forumPage === 'blocked') break;
    await wait(100);
  }
  assert.equal(forumPage, 'blocked');
  const outsideWatch = await cdp.evaluate('document.querySelector("#dynamic .fna-primary")?.href', forumSession);
  assert.equal(outsideWatch, 'https://archive.sudomemo.net/watch/mtiuelneick1fo3301gwsskq0nbn');
  const widget = await cdp.evaluate(`(() => {
    const card = document.querySelector('#dynamic .fna-card');
    const watch = card.querySelector('.fna-primary');
    const rect = card.getBoundingClientRect();
    return {display:getComputedStyle(card).display, borderRadius:getComputedStyle(card).borderRadius,
      target:watch.target, frameHidden:card.querySelector('iframe').hidden,
      height:rect.height, width:rect.width};
  })()`, forumSession);
  assert.equal(widget.display, 'block');
  assert.equal(widget.borderRadius, '14px');
  assert.equal(widget.target, '_blank');
  assert.equal(widget.frameHidden, true);
  assert.ok(widget.height < 429, 'Fallback should be a compact card, not an empty player');
  async function captureForum(name, scheme, width) {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }, forumSession);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 2000, deviceScaleFactor: 1, mobile: false }, forumSession);
    const clip = await cdp.evaluate(`(() => {
      const rect = document.querySelector('#dynamic .fna-card').getBoundingClientRect();
      return {x:rect.x+scrollX,y:rect.y+scrollY,width:rect.width,height:rect.height,scale:1};
    })()`, forumSession);
    assert.ok(clip.width <= width, 'Card must fit narrow viewports');
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true }, forumSession);
    await writeFile(path.join(root, 'dist', name), Buffer.from(shot.data, 'base64'));
  }
  await captureForum('forum-card-light.png', 'light', 1100);
  await captureForum('forum-card-dark.png', 'dark', 1100);
  await captureForum('forum-card-mobile.png', 'light', 360);
  assert.equal((await cdp.evaluate('globalThis.forumHeadChecks', workerSession)).length, 3);
  // Real reported names: the forum consumes the separator and filename's D as :D.
  const smileyFsid = '521A426031D22EE7';
  const smileyPpm = 'D22EE7_090D789B0645E_001';
  const smileyTag = `[flipnote:${smileyFsid}:${smileyPpm}]`;
  const smileySecondTag = `[ugomemo:${smileyFsid}:D22EE7_0910A88591D8E_002]`;
  const smileyFixture = `<p id="smile-img"><em id="before-smile">Before</em> <img id="outside-smile" alt=":D"> [flipnote:${smileyFsid}<img class="smiley" alt=":D">${smileyPpm.slice(1)}] <strong id="after-smile">after</strong> 😀</p>
    <p id="smile-twemoji">Im a firin my lazor<br>[flipnote:521A426031D22EE7<i title=":grinning:" style="background-image:url(https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/svg/1f600.svg)" class="twa twa-lg twa-grinning"></i>22EE7_090D789B0645E_001]<i id="outside-twemoji" title=":grinning:" class="twa twa-lg twa-grinning"></i></p>
    <p id="smile-twemoji-other">[flipnote:${smileyFsid}<i title=":smile:" class="twa twa-lg twa-smile"></i>${smileyPpm.slice(1)}]</p>
    <p id="smile-title">[flipnote:${smileyFsid}<img title=":D">${smileyPpm.slice(1)}]</p>
    <p id="smile-span">[flipnote:${smileyFsid}<span class="emoji" aria-label=":D">😀</span>${smileyPpm.slice(1)}]</p>
    <p id="smile-unicode">[flipnote:${smileyFsid}😀${smileyPpm.slice(1)}]</p>
    <p id="smile-format">[flipnote:<strong>${smileyFsid}</strong>:<i>${smileyPpm}</i>]</p>
    <p id="smile-second">[ugomemo:${smileyFsid}<span class="emoji">😀</span>22EE7_0910A88591D8E_002]</p>
    <div id="smile-boundary"><p>[flipnote:${smileyFsid}</p><p><img alt=":D">${smileyPpm.slice(1)}]</p></div>
    <p id="smile-unknown">[flipnote:${smileyFsid}<img alt=":)">${smileyPpm.slice(1)}]</p>
    <p id="smile-code"><code>[flipnote:${smileyFsid}<img alt=":D">${smileyPpm.slice(1)}]</code></p>
    <p id="smile-dynamic"></p>`;
  await cdp.evaluate(`(() => {
    const root = document.createElement('article'); root.id = 'smileys';
    root.innerHTML = ${JSON.stringify(smileyFixture)};
    document.body.append(root);
    window.preservedSmiley = document.getElementById('outside-smile');
    window.preservedTwemoji = document.getElementById('outside-twemoji');
  })()`, forumSession);
  let repaired;
  for (let attempt = 0; attempt < 50; attempt++) {
    repaired = await cdp.evaluate(`['smile-img','smile-title','smile-span','smile-unicode','smile-format','smile-second','smile-twemoji']
      .map(id => document.querySelector('#'+id+' .fna-token')?.textContent)`, forumSession);
    if (repaired.every(Boolean)) break;
    await wait(100);
  }
  assert.deepEqual(repaired, [smileyTag, smileyTag, smileyTag, smileyTag, smileyTag, smileySecondTag, smileyTag]);
  const twemojiPreserved = await cdp.evaluate(`({outside:window.preservedTwemoji === document.getElementById('outside-twemoji'),
    prefix:document.getElementById('smile-twemoji').firstChild.nodeValue,
    breaks:document.querySelectorAll('#smile-twemoji br').length,
    unknown:document.querySelectorAll('#smile-twemoji-other [data-flipnote-archive]').length})`, forumSession);
  assert.deepEqual(twemojiPreserved, {outside:true, prefix:'Im a firin my lazor', breaks:1, unknown:0});
  const reactionTitles = await cdp.evaluate(`({
    face:document.querySelector('#smile-twemoji .fna-reaction')?.textContent,
    title:document.querySelector('#smile-twemoji iframe')?.title,
    unicode:document.querySelector('#smile-unicode .fna-reaction')?.textContent,
    plain:document.querySelector('#success .fna-reaction')?.textContent ?? null,
    formattingOnly:document.querySelector('#smile-format .fna-reaction')?.textContent ?? null
  })`, forumSession);
  assert.deepEqual(reactionTitles, {face:'😀', title:'😀 Flipnote Archive: ' + smileyPpm,
    unicode:'😀', plain:null, formattingOnly:null});
  const preserved = await cdp.evaluate(`({outside:window.preservedSmiley === document.getElementById('outside-smile'),
    before:document.getElementById('before-smile')?.textContent, after:document.getElementById('after-smile')?.textContent,
    trailing:document.getElementById('smile-img').textContent.endsWith(' 😀'),
    rejected:['smile-boundary','smile-unknown','smile-code'].map(id=>document.querySelectorAll('#'+id+' [data-flipnote-archive]').length)})`, forumSession);
  assert.deepEqual(preserved, {outside:true, before:'Before', after:'after', trailing:true, rejected:[0,0,0]});
  // A smiley inserted later must rescan the neighboring existing text nodes.
  await cdp.evaluate(`(() => {
    const p = document.getElementById('smile-dynamic');
    p.append(document.createTextNode('[flipnote:${smileyFsid}'), document.createTextNode('${smileyPpm.slice(1)}]'));
  })()`, forumSession);
  await wait(100);
  assert.equal(await cdp.evaluate('document.querySelectorAll("#smile-dynamic [data-flipnote-archive]").length', forumSession), 0);
  await cdp.evaluate(`(() => {
    const p = document.getElementById('smile-dynamic'); const img = document.createElement('img');
    img.alt = ':D'; p.insertBefore(img, p.lastChild);
  })()`, forumSession);
  let dynamicTag;
  for (let attempt = 0; attempt < 50; attempt++) {
    dynamicTag = await cdp.evaluate('document.querySelector("#smile-dynamic .fna-token")?.textContent', forumSession);
    if (dynamicTag) break;
    await wait(100);
  }
  assert.equal(dynamicTag, smileyTag);
  // Class-only updates can finish Twemoji rendering after its element was inserted.
  await cdp.evaluate(`(() => {
    const p = document.createElement('p'); p.id = 'smile-late-class';
    p.innerHTML = '[flipnote:${smileyFsid}<i id="late-twemoji"></i>${smileyPpm.slice(1)}]';
    document.getElementById('smileys').append(p);
  })()`, forumSession);
  await wait(100);
  assert.equal(await cdp.evaluate('document.querySelectorAll("#smile-late-class [data-flipnote-archive]").length', forumSession), 0);
  await cdp.evaluate('document.getElementById("late-twemoji").className="twa twa-lg twa-grinning"', forumSession);
  let lateClassTag;
  for (let attempt = 0; attempt < 50; attempt++) {
    lateClassTag = await cdp.evaluate('document.querySelector("#smile-late-class .fna-token")?.textContent', forumSession);
    if (lateClassTag) break;
    await wait(100);
  }
  assert.equal(lateClassTag, smileyTag);
  // The exact Ruffle example on Nintendo Life must replace the defunct player.
  const legacyVars = 'did=5A4B20B059A63958&file=A63958_0962E3EC9F98B_004';
  const legacyTag = '[flipnote:5A4B20B059A63958:A63958_0962E3EC9F98B_004]';
  const ufoHtml = `<aside class="object object-flipnote"><span id="flvplayer1" class="swf" style="visibility: visible;"><a href="https://get.adobe.com/flashplayer" rel="nofollow noopener" class="external" title="Get the Flash Player" target="_blank">Get the Flash Player</a> to see this player.</span>
<script type="text/javascript">
  var FO = { movie:"https://flipnote.hatena.com/js/flipplayer_s.swf",width:"279",height:"240",majorversion:"7",build:"0",autoplay:"false",allowscriptaccess:"always",allowfullscreen:"true",wmode:"transparent",bgcolor:"#FFFFFF",flashvars:"${legacyVars}" };
  UFO.create(FO, "flvplayer1");
</script></aside>`;
  const ruffleHtml = `<ruffle-object type="application/x-shockwave-flash" data="https://flipnote.hatena.com/js/flipplayer_s.swf" width="279" height="240"><param name="wmode" value="transparent"><param name="bgcolor" value="#FFFFFF"><param name="flashvars" value="${legacyVars.replace('&','&amp;')}"><param name="allowscriptaccess" value="always"><param name="allowfullscreen" value="true"></ruffle-object>`;
  await cdp.evaluate(`(() => {
    const holder = document.createElement('div');holder.id='forum-legacy';holder.innerHTML=${JSON.stringify(ruffleHtml)};
    document.body.prepend(holder);
  })()`, forumSession);
  let legacyDetected;
  for (let attempt=0;attempt<70;attempt++) {
    legacyDetected = await cdp.evaluate('document.querySelector("#forum-legacy .fna-token")?.textContent', forumSession);
    if (legacyDetected) break;
    await wait(100);
  }
  assert.equal(legacyDetected,legacyTag);
  await cdp.evaluate(`(() => {
    const holder=document.createElement('div');holder.id='forum-ufo';holder.innerHTML=${JSON.stringify(ufoHtml)};
    const neighbor=document.createElement('span');neighbor.id='ufo-neighbor';neighbor.dataset.flipnoteArchive='';
    neighbor.textContent='Existing neighboring archive card';window.ufoNeighbor=neighbor;
    holder.append(neighbor);document.body.prepend(holder);
  })()`,forumSession);
  let ufoDetected;
  for(let attempt=0;attempt<70;attempt++){
    ufoDetected=await cdp.evaluate('document.querySelector("#forum-ufo .fna-token")?.textContent',forumSession);
    if(ufoDetected)break;
    await wait(100);
  }
  assert.equal(ufoDetected,legacyTag);
  assert.deepEqual(await cdp.evaluate(`({installer:!!document.querySelector('#forum-ufo .swf'),
    wrapper:!!document.querySelector('#forum-ufo aside.object-flipnote'),
    neighbor:window.ufoNeighbor===document.getElementById('ufo-neighbor')})`,forumSession),
    {installer:false,wrapper:false,neighbor:true});
  // Other sites, native Flash fallback, nested embeds, params-only objects and child frames.
  assert.equal((await cdp.evaluate(`chrome.runtime.sendMessage({type:'import-mappings',database:${JSON.stringify({schemaVersion:1,revision:'synthetic-legacy-test',entries:[syntheticEntry()]})}})`,settingsSession)).ok,true);
  const blogTarget=await cdp.send('Target.createTarget',{url:'about:blank'});
  const {sessionId:blogSession}=await cdp.send('Target.attachToTarget',{targetId:blogTarget.targetId,flatten:true});
  await cdp.send('Page.enable',{},blogSession);
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:1100,height:9000,deviceScaleFactor:1,mobile:false},blogSession);
  const oldSource='http://flipnote.hatena.com/js/flipplayer_s.swf';
  const escapedVars=legacyVars.replace('&','&amp;');
  const blogHtml=`<html><body><script>window.UFO={create(){}};</script>
    <div id="ufo">${ufoHtml}</div>
    <div id="native"><object data="${oldSource}" width="279" height="240"><param name="movie" value="${oldSource}"><param name="FlashVars" value="${escapedVars}"><embed src="${oldSource}" flashvars="${escapedVars}"><p>Please install the Flash Player.</p></object></div>
    <div id="old-embed"><embed src="//ugomemo.hatena.ne.jp/js/flipplayer.swf?${escapedVars}" width="279" height="240"></div>
    <div id="old-ruffle">${ruffleHtml}</div>
    <div id="ruffle-embed"><ruffle-embed src="${oldSource}" flashvars="${escapedVars}"></ruffle-embed></div>
    <div id="params-only"><object width="279" height="240"><param name="movie" value="${oldSource}"><param name="FlashVars" value="${escapedVars}">Please install Flash.</object></div>
    <div id="verified-legacy"><object data="${oldSource}"><param name="flashvars" value="did=${SYNTHETIC_FSID}&amp;file=${SYNTHETIC_PPM}"></object></div>
    <div id="policy-legacy"><embed src="${oldSource}" flashvars="did=53D621301E22CF87&amp;file=22CF87_09096162F6ECE_001" width="279" height="240"></div>
    <object id="unrelated-player" data="https://games.example/unrelated.swf">Unrelated Flash</object>
    <div id="bad-legacy"><object data="${oldSource}"><param name="flashvars" value="did=bad&amp;file=bad"></object></div>
    <p id="offsite-tag">${americanToken}</p>
    <div id="late-legacy"><ruffle-object data="${oldSource}"><param id="late-vars" name="flashvars" value="did=bad"></ruffle-object></div>
    <iframe id="legacy-frame" src="https://old-blog.example/entries/child" width="600" height="600"></iframe>
  </body></html>`;
  cdp.interceptors.set(blogSession,async({requestId,request})=>{
    const body=request.url.endsWith('/child') ? `<html><body>${ruffleHtml}</body></html>` : blogHtml;
    await cdp.send('Fetch.fulfillRequest',{requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],body:Buffer.from(body).toString('base64')},blogSession);
  });
  await cdp.send('Fetch.enable',{patterns:[{urlPattern:'https://old-blog.example/*'}]},blogSession);
  await cdp.send('Page.navigate',{url:'https://old-blog.example/entries/flipnotes'},blogSession);
  let legacyPage;
  for(let attempt=0;attempt<150;attempt++){
    legacyPage=await cdp.evaluate(`({
      tokens:['native','old-embed','old-ruffle','ruffle-embed','params-only'].map(id=>document.querySelector('#'+id+' .fna-token')?.textContent),
      verified:document.querySelector('#verified-legacy .fna-card')?.dataset.state,
      policy:document.querySelector('#policy-legacy .fna-card')?.dataset.state,
      child:document.getElementById('legacy-frame')?.contentDocument?.querySelector('.fna-token')?.textContent
      ,ufo:document.querySelector('#ufo .fna-token')?.textContent
    })`,blogSession);
    if(legacyPage.tokens.every(Boolean)&&legacyPage.verified==='available'&&legacyPage.policy==='blocked'&&legacyPage.child&&legacyPage.ufo)break;
    await wait(100);
  }
  assert.deepEqual(legacyPage.tokens,Array(5).fill(legacyTag));
  assert.equal(legacyPage.verified,'available');
  assert.equal(legacyPage.policy,'blocked');
  assert.equal(legacyPage.child,legacyTag);
  assert.equal(legacyPage.ufo,legacyTag);
  assert.equal(await cdp.evaluate('document.querySelectorAll("#ufo aside.object-flipnote,#ufo .swf").length',blogSession),0);
  const untouched=await cdp.evaluate(`({unrelated:!!document.getElementById('unrelated-player'),bad:!!document.querySelector('#bad-legacy object'),
    plain:document.getElementById('offsite-tag').textContent,remainingNative:document.querySelectorAll('#native object,#native embed').length,
    duplicateCards:document.querySelectorAll('#native .fna-card').length})`,blogSession);
  assert.deepEqual(untouched,{unrelated:true,bad:true,plain:americanToken,remainingNative:0,duplicateCards:1});
  await cdp.evaluate(`document.getElementById('late-vars').setAttribute('value',${JSON.stringify(legacyVars)})`,blogSession);
  let lateLegacy;
  for(let attempt=0;attempt<70;attempt++){
    lateLegacy=await cdp.evaluate('document.querySelector("#late-legacy .fna-token")?.textContent',blogSession);
    if(lateLegacy)break;
    await wait(100);
  }
  assert.equal(lateLegacy,legacyTag);
  assert.equal((await cdp.evaluate('chrome.runtime.sendMessage({type:"remove-mappings"})',settingsSession)).ok,true);
  assert.ok(!cdp.errors.some(error => error.interceptionError), JSON.stringify(cdp.errors));
  const report = { browser: version.product, checks: ['MV3 service worker loaded', 'all nine static profile regexes accepted; ruleset enabled',
    'historical movie intercepted', 'experimental candidate rendered', 'supplied pair exact calculated link requires click', 'fully encoded Japanese movie intercepted',
    'settings cache-clear RPC', 'synthetic verified mapping opens exact watch URL without downloading content',
    'static profile redirect', 'import/remove mapping RPC', 'forum flipnote/ugomemo tags become iframes',
    'allowed CSP overrides SAMEORIGIN and loads embed; 404 renders missing card',
    'dynamic forum text detected; SAMEORIGIN challenge uses new-tab fallback without loading blocked iframe',
    'code/textarea and surrounding forum text preserved', 'compact styled card; responsive light/dark screenshots',
    'smiley image/span/Unicode and inline formatting repair both reported tags',
    'exact empty Twemoji grinning element recovered; class-only rendering updates detected',
    'recovered reaction shown in card header and iframe title; plain tags have no added reaction',
    'late smiley insertion detected; adjacent emoji/formatting and block boundaries preserved',
    'exact Ruffle example on Nintendo Life replaced with creator fallback for unsupported revision',
    'literal UFO.create fallback replaced on Nintendo Life and another site; installer wrapper removed and neighbor preserved',
    'other-site object/embed/Ruffle and params-only players replaced; nested fallback removed once',
    'verified legacy mapping loads player; containing-site framing policy and child-frame injection checked',
    'updated flashvars detected; unrelated SWFs, invalid metadata and offsite plain tags preserved'],
    screenshots: ['resolver-light.png', 'resolver-dark.png', 'forum-card-light.png', 'forum-card-dark.png', 'forum-card-mobile.png'] };
  await writeFile(path.join(root, 'dist/browser-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  await cdp.send('Browser.close').catch(() => {});
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) browser.kill();
  await wait(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
