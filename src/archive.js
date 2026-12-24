import { ARCHIVE_ORIGIN } from './urls.js';

/** @param {AbortSignal|undefined} signal */
export function throwIfAborted(signal) { signal?.throwIfAborted(); }

/** @param {number} milliseconds @param {AbortSignal} [signal] */
function delay(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const done = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, milliseconds);
    const abort = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

/** Serializes metadata requests with a minimum two-second interval. No retries or crawling.
 * Only for a future documented/authorized JSON endpoint; none is enabled by default.
 */
export class ArchiveClient {
  /** @param {{fetchImpl?:Function,intervalMs?:number,timeoutMs?:number}} options */
  constructor({ fetchImpl = globalThis.fetch, intervalMs = 2000, timeoutMs = 8000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.intervalMs = intervalMs;
    this.timeoutMs = timeoutMs;
    this.nextRequest = 0;
    this.queue = Promise.resolve();
  }

  /** @param {string} input @param {{signal?:AbortSignal}} options @returns {Promise<object>} */
  async getJson(input, { signal } = {}) {
    const url = new URL(input);
    if (url.origin !== ARCHIVE_ORIGIN || url.username || url.password) throw new TypeError('Untrusted metadata host');
    const request = this.queue.then(async () => {
      throwIfAborted(signal);
      await delay(Math.max(0, this.nextRequest - Date.now()), signal);
      this.nextRequest = Date.now() + this.intervalMs;
      const timeout = AbortSignal.timeout(this.timeoutMs);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const aborted = new Promise((_, reject) => {
        if (combined.aborted) reject(combined.reason);
        else combined.addEventListener('abort', () => reject(combined.reason), { once: true });
      });
      const operation = async () => {
        const response = await this.fetchImpl(url.href, { signal: combined, credentials: 'omit',
          redirect: 'error', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' } });
        // A 404, blocked response or incomplete listing does not prove a movie is missing.
        if (!response.ok) throw new Error(`Archive HTTP ${response.status}`);
        if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Expected archive JSON metadata');
        const reader = response.body.getReader();
        const chunks = [];
        let length = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            length += value.byteLength;
            if (length > 2 * 1024 * 1024) throw new Error('Archive metadata exceeds 2 MiB');
            chunks.push(value);
          }
        } finally { await reader.cancel().catch(() => {}); }
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return JSON.parse(new TextDecoder().decode(bytes));
      };
      return Promise.race([operation(), aborted]);
    });
    this.queue = request.catch(() => {});
    return request;
  }
}
