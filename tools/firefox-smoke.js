// Optional Firefox BiDi smoke check with an isolated profile and a closed proxy.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Usage: node tools/firefox-smoke.js <Firefox executable>');
const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const profile = await mkdtemp(path.join(tmpdir(), 'flipnote-firefox-test-'));
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
await new Promise(resolve => server.close(resolve));
let browser, socket, fixtureServer;
try {
  const prefs = { 'network.proxy.type': 1, 'network.proxy.http': '127.0.0.1', 'network.proxy.http_port': 9,
    'network.proxy.ssl': '127.0.0.1', 'network.proxy.ssl_port': 9, 'network.proxy.no_proxies_on': 'localhost,127.0.0.1',
    'toolkit.telemetry.enabled': false, 'datareporting.healthreport.uploadEnabled': false,
    'browser.shell.checkDefaultBrowser': false, 'browser.startup.homepage_override.mstone': 'ignore',
    'browser.aboutwelcome.enabled': false, 'browser.startup.page': 0 };
  await writeFile(path.join(profile, 'user.js'), Object.entries(prefs).map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});`).join('\n'));
  browser = spawn(process.argv[2], ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', String(port), 'about:blank'],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
  let diagnostics = '';
  browser.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk.toString()).slice(-8000); });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (diagnostics.includes('WebDriver BiDi listening')) break;
    await wait(100);
  }
  socket = new WebSocket(`ws://127.0.0.1:${port}/session`);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', () => reject(new Error(diagnostics)), { once: true }); });
  let nextId = 0;
  const pending = new Map();
  const logs = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), task = pending.get(message.id);
    if (message.method === 'log.entryAdded') logs.push(message.params);
    if (!task) return;
    pending.delete(message.id);
    clearTimeout(task.timer);
    if (message.type === 'error') task.reject(new Error(JSON.stringify(message)));
    else task.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`BiDi timeout: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const session = await send('session.new', { capabilities: { alwaysMatch: { acceptInsecureCerts: false } } });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  await send('webExtension.install', { extensionData: { type: 'path', path: path.join(root, 'dist/firefox') } });
  let { context } = await send('browsingContext.create', { type: 'tab' });
  const evaluate = async expression => {
    const value = await send('script.evaluate', { expression: `Promise.resolve(${expression}).then(value => JSON.stringify(value))`, target: { context }, awaitPromise: true });
    if (value.type !== 'success') throw new Error(JSON.stringify(value));
    return JSON.parse(value.result.value);
  };
  const historical = 'http://flipnote.hatena.com/9ADB9210A000714A@DSi/movie/00714A_09CEDA85F2B13_001?in=user';
  await send('browsingContext.navigate', { context, url: historical, wait: 'none' }).catch(error => {
    if (!error.message.includes('NS_BINDING_ABORTED')) throw error;
  });
  let page;
  let evaluationError;
  for (let attempt = 0; attempt < 80; attempt++) {
    // Firefox can replace the browsing context when entering an extension origin.
    const tree = await send('browsingContext.getTree');
    const resolver = tree.contexts.find(item => item.url.startsWith('moz-extension://') && item.url.includes('/resolver.html#'));
    if (resolver) context = resolver.context;
    try { page = await evaluate('({url:location.href,heading:document.querySelector("h1")?.textContent,filename:document.getElementById("filename")?.textContent})'); }
    catch (error) { evaluationError = error.message; await wait(100); continue; }
    if (page.heading === 'Calculated archive link available') break;
    await wait(100);
  }
  if (!page?.url?.startsWith('moz-extension://')) console.log(JSON.stringify({ page, evaluationError, logs,
    tree: await send('browsingContext.getTree'), diagnostics }, null, 2));
  assert.ok(page?.url?.startsWith('moz-extension://'), JSON.stringify(page));
  assert.equal(page.heading, 'Calculated archive link available');
  assert.equal(page.filename, '00714A_09CEDA85F2B13_001');
  const resolverUrl = new URL(page.url);
  const base = `${resolverUrl.protocol}//${resolverUrl.host}/`;
  await send('browsingContext.navigate', { context, url: base + 'options.html', wait: 'complete' });
  const settings = (await send('browsingContext.getTree')).contexts.find(item => item.url === base + 'options.html');
  if (settings) context = settings.context;
  // Dispatch a UI action so the message originates in the packaged page's realm.
  await evaluate('(document.getElementById("clear").click(), true)');
  let clearStatus;
  for (let attempt = 0; attempt < 50; attempt++) {
    clearStatus = await evaluate('document.getElementById("status").textContent');
    if (clearStatus === 'Lookup cache cleared.') break;
    await wait(100);
  }
  assert.equal(clearStatus, 'Lookup cache cleared.');
  const legacyToken = '[flipnote:5A4B20B059A63958:A63958_0962E3EC9F98B_004]';
  const player = '<ruffle-object type="application/x-shockwave-flash" data="https://flipnote.hatena.com/js/flipplayer_s.swf" width="279" height="240"><param name="flashvars" value="did=5A4B20B059A63958&amp;file=A63958_0962E3EC9F98B_004"></ruffle-object>';
  const ufo = '<aside class="object object-flipnote"><span id="flvplayer1" class="swf"><a href="https://get.adobe.com/flashplayer">Get the Flash Player</a> to see this player.</span><script>var FO = {movie:"https://flipnote.hatena.com/js/flipplayer_s.swf",width:"279",height:"240",flashvars:"did=5A4B20B059A63958&file=A63958_0962E3EC9F98B_004"}; UFO.create(FO,"flvplayer1");</script></aside>';
  fixtureServer = createHttpServer((request, response) => {
    response.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
    response.end(request.url === '/child' ? `<html><body>${player}</body></html>`
      : `<html><body><script>window.UFO={create(){}};</script><div id="ufo">${ufo}</div><div id="ruffle">${player}</div><div id="native"><object data="http://flipnote.hatena.com/js/flipplayer_s.swf" width="279" height="240"><param name="FlashVars" value="did=5A4B20B059A63958&amp;file=A63958_0962E3EC9F98B_004">Please install the Flash Player.</object></div><iframe id="child" src="/child" width="600" height="600"></iframe></body></html>`);
  });
  await new Promise(resolve => fixtureServer.listen(0, '127.0.0.1', resolve));
  const fixtureUrl = `http://127.0.0.1:${fixtureServer.address().port}/legacy`;
  await send('browsingContext.navigate', {context,url:fixtureUrl,wait:'complete'});
  const legacyContext=(await send('browsingContext.getTree')).contexts.find(item=>item.url===fixtureUrl);
  if(legacyContext)context=legacyContext.context;
  let legacyPage;
  for(let attempt=0;attempt<100;attempt++){
    legacyPage=await evaluate(`({ruffle:document.querySelector('#ruffle .fna-token')?.textContent,
      native:document.querySelector('#native .fna-token')?.textContent,
      ufo:document.querySelector('#ufo .fna-token')?.textContent,
      child:document.getElementById('child')?.contentDocument?.querySelector('.fna-token')?.textContent,
      old:document.querySelectorAll('ruffle-object,object,aside.object-flipnote').length})`);
    if(legacyPage.ruffle&&legacyPage.native&&legacyPage.child&&legacyPage.ufo)break;
    await wait(100);
  }
  assert.deepEqual(legacyPage,{ruffle:legacyToken,native:legacyToken,ufo:legacyToken,child:legacyToken,old:0});
  const report = { browser: `${session.capabilities.browserName}/${session.capabilities.browserVersion}`,
    checks: ['unsigned temporary install', 'MV3 module event page', 'historical movie navigation', 'experimental candidate UI',
      'settings cache-clear button', 'legacy native/Ruffle replacement on a local HTTP page and its child frame',
      'literal UFO fallback wrapper and Flash installer message replaced'],
    network: 'closed proxy; loopback fixture only; no archive files fetched' };
  await writeFile(path.join(root, 'dist/firefox-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  await send('browser.close').catch(() => {});
} finally {
  socket?.close();
  if (browser && browser.exitCode === null) browser.kill();
  if (fixtureServer) { fixtureServer.closeAllConnections(); await new Promise(resolve => fixtureServer.close(resolve)); }
  await wait(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
}
