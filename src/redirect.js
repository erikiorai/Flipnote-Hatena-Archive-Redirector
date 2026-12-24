import { SPECIAL_PPM_FSIDS } from './fsid.js';
import { parseHatenaUrl, creatorArchiveUrl, HATENA_HOSTS } from './urls.js';
const HOST = 'https?://[a-z.]+/';
const asciiCase = text => text.replace(/[a-z]/gi, char => `[${char.toLowerCase()}${char.toUpperCase()}]`);
const IDENTIFIERS = ['[0159][0-9a-fA-F]{6}0[0-9a-fA-F]{8}', ...SPECIAL_PPM_FSIDS.map(asciiCase)];
const DSI = '[dD][sS][iI]';

/** Static profile redirects work without a running background worker. */
export function staticRedirectRules() {
  return IDENTIFIERS.map((id, index) => ({ id: index + 1, priority: 3,
    action: { type: 'redirect', redirect: { regexSubstitution: 'https://archive.sudomemo.net/user/\\1@DSi' } },
    condition: { requestDomains: HATENA_HOSTS, regexFilter: `^${HOST}(${id})@${DSI}/?(?:\\?.*)?$`,
      isUrlFilterCaseSensitive: true, resourceTypes: ['main_frame'] } }));
}

/** Observes only the two historical hosts. Exact movie grammar exceeds DNR's
 * 2 KiB compiled regex budget in Chromium; validate in JS before changing a tab.
 * Uses no asynchronous blocking webRequest and stores no navigation history.
 * @param {{url:string,frameId:number}} details @param {string} extensionBase
 */
export function navigationDestination(details, extensionBase) {
  if (details.frameId !== 0 || !parseHatenaUrl(details.url)) return null;
  const url = new URL(details.url);
  if (!HATENA_HOSTS.includes(url.hostname)) return null;
  const declarative = staticRedirectRules()
    .some(rule => new RegExp(rule.condition.regexFilter, 'i').test(details.url.split('#')[0]));
  return declarative ? null : redirectDestination(details.url, extensionBase);
}

/** @param {string} input @param {string} extensionBase */
export function redirectDestination(input, extensionBase) {
  const parsed = parseHatenaUrl(input);
  if (!parsed) return null;
  return parsed.type === 'profile' ? creatorArchiveUrl(parsed.fsid) : `${extensionBase}resolver.html#${input}`;
}
