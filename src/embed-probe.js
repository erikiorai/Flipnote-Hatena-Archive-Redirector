import { archiveEmbedUrl } from './forum.js';

/** Respect explicit framing policies, including challenge/error responses.
 * CSP frame-ancestors takes precedence over X-Frame-Options in modern browsers.
 * @param {Headers} headers @returns {boolean}
 */
export function blocksForumEmbedding(headers) {
  if (!headers?.get) return false;
  const csp = headers.get('content-security-policy');
  // First duplicate directive wins within a policy; multiple policies intersect.
  const ancestors = (csp ?? '').split(',').map(policy => policy.split(';')
    .map(directive => directive.trim()).find(directive => /^frame-ancestors(?:\s|$)/i.test(directive)))
    .filter(Boolean);
  if (ancestors.length) return ancestors.some(directive => {
    const sources = directive.split(/\s+/).slice(1).map(sourceAllowsForum);
    // Unknown syntax is left to the browser, rather than falsely blocking an embed.
    return sources.length === 0 || sources.every(allowed => allowed === false);
  });
  return /(?:^|,)\s*(?:deny|sameorigin)\s*(?:,|$)/i.test(headers.get('x-frame-options') ?? '');
}

/** @param {string} source @returns {boolean|null} null defers to the browser. */
function sourceAllowsForum(source) {
  source = source.toLowerCase();
  if (['*', 'https:', 'http:'].includes(source)) return true;
  if (["'self'", "'none'"].includes(source)) return false;
  const match = /^(?:(https?):\/\/)?(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)(?::(\*|\d+))?(\/.*)?$/.exec(source);
  if (!match) return null;
  const [, scheme, host, port, path] = match;
  const parentHost = 'www.nintendolife.com';
  if (host !== '*' && host !== parentHost && !(host.startsWith('*.') && parentHost.endsWith(host.slice(1)))) return false;
  if (port && port !== '*' && port !== '443' && !(scheme === 'http' && port === '80')) return false;
  // Exact forum path varies per post. Let the browser evaluate path restrictions.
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

  async check(input) {
    const filename = typeof input === 'string' && input.split('/').at(-1);
    if (archiveEmbedUrl(filename) !== input) throw new TypeError('Invalid archive embed URL');
    const cached = this.cache.get(input);
    if (cached?.expires > this.now()) return cached.result;
    if (this.inflight.has(input)) return this.inflight.get(input);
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
          : blocksForumEmbedding(response.headers) ? { status: 'blocked', httpStatus: response.status,
            reason: 'The archive response does not allow embedding on Nintendo Life. Open the Flipnote in a new tab.' }
          : response.status === 200 ? { status: 'available', httpStatus: 200 }
          : { status: 'unavailable', httpStatus: response.status, reason: 'The archive could not confirm this player URL.' };
      } catch { result = { status: 'unavailable', reason: 'The archive check failed or timed out.' }; }
      this.cache.delete(input);
      this.cache.set(input, { result, expires: this.now() + (result.status === 'unavailable' ? 30000 : 300000) });
      while (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value);
      return result;
    });
    this.queue = task.catch(() => {});
    this.inflight.set(input, task);
    try { return await task; } finally { this.inflight.delete(input); }
  }
}
