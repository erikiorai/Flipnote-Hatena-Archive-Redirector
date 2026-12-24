import { archiveEmbedUrl } from './forum.js';

/** Respect explicit framing policies, including challenge/error responses.
 * CSP frame-ancestors takes precedence over X-Frame-Options in modern browsers.
 * @param {Headers} headers @param {string} parentUrl @returns {boolean}
 */
export function blocksForumEmbedding(headers, parentUrl = 'https://www.nintendolife.com/forums/') {
  if (!headers?.get) return false;
  const parent = new URL(parentUrl);
  const csp = headers.get('content-security-policy');
  // First duplicate directive wins within a policy; multiple policies intersect.
  const ancestors = (csp ?? '').split(',').map(policy => policy.split(';')
    .map(directive => directive.trim()).find(directive => /^frame-ancestors(?:\s|$)/i.test(directive)))
    .filter(Boolean);
  if (ancestors.length) return ancestors.some(directive => {
    const sources = directive.split(/\s+/).slice(1).map(source => sourceAllowsParent(source, parent));
    // Unknown syntax is left to the browser, rather than falsely blocking an embed.
    return sources.length === 0 || sources.every(allowed => allowed === false);
  });
  return /(?:^|,)\s*(?:deny|sameorigin)\s*(?:,|$)/i.test(headers.get('x-frame-options') ?? '');
}

/** @param {string} source @param {URL} parent @returns {boolean|null} null defers to the browser. */
function sourceAllowsParent(source, parent) {
  source = source.toLowerCase();
  if (source === '*') return true;
  if (source === 'https:') return parent.protocol === 'https:';
  if (source === 'http:') return ['http:', 'https:'].includes(parent.protocol);
  if (["'self'", "'none'"].includes(source)) return false;
  const match = /^(?:(https?):\/\/)?(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)(?::(\*|\d+))?(\/.*)?$/.exec(source);
  if (!match) return null;
  const [, scheme, host, port, path] = match;
  const parentHost = parent.hostname;
  if (host !== '*' && host !== parentHost && !(host.startsWith('*.') && parentHost.endsWith(host.slice(1)))) return false;
  const sourceScheme = scheme ?? 'https'; // Relative host sources inherit the archive's HTTPS scheme.
  if (sourceScheme === 'https' && parent.protocol !== 'https:') return false;
  const parentPort = parent.port || (parent.protocol === 'https:' ? '443' : '80');
  const upgraded = sourceScheme === 'http' && parent.protocol === 'https:';
  if (port && port !== '*' && port !== parentPort && !(upgraded && port === '80' && parentPort === '443')) return false;
  if (!port && parentPort !== (parent.protocol === 'https:' ? '443' : '80')) return false;
  // Exact containing-page path varies. Let the browser evaluate path restrictions.
  return path && path !== '/' ? null : true;
}

/** Bounded, deduplicated HEAD checks: no player HTML, animations or audio fetched.
 * Only a 404 for this exact route is called not-found; other errors are unavailable.
 */
export class EmbedProbe {
  constructor({ fetchImpl = (...args) => globalThis.fetch(...args), intervalMs = 2000, timeoutMs = 8000, now = Date.now } = {}) {
    this.fetchImpl = fetchImpl;
    this.intervalMs = intervalMs;
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.queue = Promise.resolve();
    this.nextRequest = 0;
    this.inflight = new Map();
    this.cache = new Map();
  }

  async check(input, { parentUrl = 'https://www.nintendolife.com/forums/' } = {}) {
    const filename = typeof input === 'string' && input.split('/').at(-1);
    if (archiveEmbedUrl(filename) !== input) throw new TypeError('Invalid archive embed URL');
    const parent = new URL(parentUrl);
    if (!['http:', 'https:'].includes(parent.protocol)) throw new TypeError('Invalid embedding page');
    const key = parent.origin + ':' + input;
    const cached = this.cache.get(key);
    if (cached?.expires > this.now()) return cached.result;
    if (this.inflight.has(key)) return this.inflight.get(key);
    if (this.inflight.size >= 32) return { status: 'unavailable', reason: 'More archive checks are queued. Try again shortly.' };
    const task = this.queue.then(async () => {
      const delay = Math.max(0, this.nextRequest - this.now());
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      this.nextRequest = this.now() + this.intervalMs;
      let result;
      try {
        const signal = AbortSignal.timeout(this.timeoutMs);
        const response = await this.fetchImpl(input, { method: 'HEAD', credentials: 'omit',
          redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal });
        result = response.status === 404 ? { status: 'not-found', httpStatus: 404 }
          : blocksForumEmbedding(response.headers, parentUrl) ? { status: 'blocked', httpStatus: response.status,
            reason: 'The archive response does not allow embedding on this page. Open the Flipnote in a new tab.' }
          : response.status === 200 ? { status: 'available', httpStatus: 200 }
          : { status: 'unavailable', httpStatus: response.status, reason: 'The archive could not confirm this player URL.' };
      } catch { result = { status: 'unavailable', reason: 'The archive check failed or timed out.' }; }
      this.cache.delete(key);
      this.cache.set(key, { result, expires: this.now() + (result.status === 'unavailable' ? 30000 : 300000) });
      while (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
      return result;
    });
    this.queue = task.catch(() => {});
    this.inflight.set(key, task);
    try { return await task; } finally { this.inflight.delete(key); }
  }
}
