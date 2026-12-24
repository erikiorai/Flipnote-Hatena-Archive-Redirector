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
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (message.method === 'Runtime.exceptionThrown' || message.method === 'Runtime.consoleAPICalled') this.errors.push(message.params);
      if (message.method === 'Network.requestWillBeSent') this.requests.push(message.params.request.url);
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
  assert.equal(page.url, base + 'resolver.html#' + historical);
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
  assert.equal(page.url, base + 'resolver.html#' + supplied);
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
  const report = { browser: version.product, checks: ['MV3 service worker loaded', 'all nine static profile regexes accepted; ruleset enabled',
    'historical movie intercepted', 'experimental candidate rendered', 'supplied pair exact calculated link requires click', 'fully encoded Japanese movie intercepted',
    'settings cache-clear RPC', 'synthetic verified mapping opens exact watch URL without downloading content',
    'static profile redirect', 'import/remove mapping RPC'], screenshots: ['resolver-light.png', 'resolver-dark.png'] };
  await writeFile(path.join(root, 'dist/browser-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  await cdp.send('Browser.close').catch(() => {});
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) browser.kill();
  await wait(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
