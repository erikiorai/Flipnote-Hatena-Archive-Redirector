import { navigationDestination } from './src/redirect.js';
import { HATENA_HOSTS } from './src/urls.js';
import { ResolutionCache } from './src/cache.js';
import { FlipnoteResolver } from './src/resolver.js';
import { validateMappingDatabase } from './src/mappings.js';
import { isNintendoLifeForum, resolveForumEmbed } from './src/forum.js';
import { EmbedProbe } from './src/embed-probe.js';
const api = globalThis.browser ?? globalThis.chrome;
const storage = api.storage.local;
let state;
const requests = new Map();
const embedProbe = new EmbedProbe();

api.webNavigation.onBeforeNavigate.addListener(details => {
  const destination = navigationDestination(details, api.runtime.getURL(''));
  if (destination) api.tabs.update(details.tabId, { url: destination }).catch(() => {});
}, { url: HATENA_HOSTS.map(hostEquals => ({ hostEquals, schemes: ['http', 'https'] })) });

async function getState() {
  state ??= (async () => {
    const response = await fetch(api.runtime.getURL('data/mappings.json'));
    if (!response.ok) throw new Error('Bundled mapping database unavailable');
    const bundled = validateMappingDatabase(await response.json());
    const { importedMappings } = await storage.get('importedMappings');
    const imported = importedMappings ? validateMappingDatabase(importedMappings) : { revision: 'none', entries: [] };
    const cache = new ResolutionCache(storage, `${bundled.revision}:${imported.revision}`);
    return { cache, resolver: new FlipnoteResolver({ cache, bundled: bundled.entries, imported: imported.entries }) };
  })().catch(error => { state = null; throw error; });
  return state;
}

/** Forum content scripts may only resolve embeds; settings remain internal. */
api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const base = api.runtime.getURL('');
  const page = sender.url?.split(/[?#]/)[0];
  if (sender.id !== api.runtime.id) return false;
  const forum = sender.frameId === 0 && isNintendoLifeForum(sender.url);
  if (forum) {
    if (message?.type !== 'forum-embed') return false;
    getState().then(current => resolveForumEmbed(current.resolver, embedProbe, message.fsid, message.filename))
      .then(value => sendResponse({ ok: true, value }), error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (![base + 'resolver.html', base + 'options.html'].includes(page)) return false;
  const requestKey = `${sender.tab?.id ?? 'options'}:${message?.requestId}`;
  const handle = async () => {
    const current = await getState();
    if (message.type === 'resolve' && page === base + 'resolver.html') {
      if (typeof message.requestId !== 'string' || message.requestId.length > 100) throw new Error('Invalid request ID');
      requests.get(requestKey)?.abort();
      const controller = new AbortController();
      requests.set(requestKey, controller);
      try {
        return await current.resolver.resolveFlipnote(message.fsid, message.filename,
          { signal: controller.signal, retry: message.retry === true });
      } finally { if (requests.get(requestKey) === controller) requests.delete(requestKey); }
    }
    if (message.type === 'cancel') { requests.get(requestKey)?.abort(); return { cancelled: true }; }
    if (message.type === 'clear-cache') {
      for (const request of requests.values()) request.abort();
      await current.cache.clear();
      return { cleared: true };
    }
    if (message.type === 'import-mappings' && page === base + 'options.html') {
      const database = validateMappingDatabase(message.database);
      for (const request of requests.values()) request.abort();
      await current.cache.clear();
      await storage.set({ importedMappings: { ...database, revision: crypto.randomUUID() } });
      state = null;
      return { imported: database.entries.length };
    }
    if (message.type === 'remove-mappings' && page === base + 'options.html') {
      for (const request of requests.values()) request.abort();
      await current.cache.clear();
      await storage.remove('importedMappings');
      state = null;
      return { removed: true };
    }
    throw new Error('Unsupported request');
  };
  handle().then(value => sendResponse({ ok: true, value }), error => sendResponse({ ok: false, error: error.message }));
  return true;
});
