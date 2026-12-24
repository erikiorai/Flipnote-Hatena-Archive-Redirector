import { parseHatenaUrl, creatorArchiveUrl, movieArchiveUrl, isTrustedArchiveUrl } from '../src/urls.js';
const api = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
const originalUrl = location.hash.slice(1);
const parsed = parseHatenaUrl(originalUrl);
let requestId;
let sequence = 0;
// Reusing this tab for another old link can change only the resolver fragment.
// Reload to initialize a fresh request and avoid displaying the previous movie.
addEventListener('hashchange', () => location.reload());
function navigate(url) {
  if (!isTrustedArchiveUrl(url)) throw new Error('Untrusted archive destination');
  location.replace(url);
}
async function resolve(retry = false) {
  const run = ++sequence;
  requestId = crypto.randomUUID();
  $('heading').textContent = 'Recovering your Flipnote…';
  $('status').textContent = 'Searching verified archive mappings…';
  $('explanation').textContent = '';
  $('candidate').hidden = true;
  $('candidate').removeAttribute('href');
  $('progress').hidden = false;
  $('retry').hidden = true;
  $('cancel').hidden = false;
  try {
    const response = await api.runtime.sendMessage({ type: 'resolve', requestId,
      fsid: parsed.fsid, filename: parsed.ppmFilename, retry });
    if (run !== sequence) return;
    if (!response?.ok) throw new Error(response?.error ?? 'The extension background is unavailable.');
    const result = response.value;
    if (result.status === 'resolved' && result.confidence === 'verified'
        && result.originalFsid === parsed.fsid && result.originalFilename === parsed.ppmFilename
        && result.archiveUrl === movieArchiveUrl(result.kwzFilename)) {
      $('heading').textContent = 'Flipnote found!';
      $('status').textContent = 'Opening the verified Flipnote Archive match…';
      navigate(result.archiveUrl);
      return;
    }
    const candidate = result.status === 'candidate' && result.confidence === 'experimental'
      && result.originalFsid === parsed.fsid && result.originalFilename === parsed.ppmFilename
      && result.archiveUrl === movieArchiveUrl(result.kwzFilename);
    if (candidate) {
      $('candidate').href = result.archiveUrl;
      $('candidate').hidden = false;
    }
    $('heading').textContent = candidate ? 'Calculated archive link available'
      : result.status === 'unavailable' ? 'Archive lookup unavailable'
      : result.status === 'missing' ? 'Archive reports this Flipnote unavailable'
      : result.status === 'ambiguous' ? 'More than one possible match' : 'Exact Flipnote not resolved';
    $('status').textContent = 'You can still explore the original creator’s archive.';
    $('explanation').textContent = result.reason ?? 'An exact movie match could not be verified.';
  } catch (error) {
    if (run !== sequence) return;
    $('heading').textContent = 'Lookup could not finish';
    $('status').textContent = 'This does not mean your Flipnote has been deleted.';
    $('explanation').textContent = error.message;
  } finally {
    if (run === sequence) {
      $('progress').hidden = true;
      $('retry').hidden = false;
      $('cancel').hidden = true;
    }
  }
}
$('retry').addEventListener('click', () => resolve(true));
$('cancel').addEventListener('click', () => {
  ++sequence;
  api.runtime.sendMessage({ type: 'cancel', requestId }).catch(() => {});
  $('heading').textContent = 'Lookup cancelled';
  $('status').textContent = 'You can retry whenever you’re ready.';
  $('progress').hidden = true;
  $('cancel').hidden = true;
  $('retry').hidden = false;
});
addEventListener('pagehide', () => { if (requestId) api.runtime.sendMessage({ type: 'cancel', requestId }).catch(() => {}); });
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(originalUrl);
    $('copy-status').textContent = 'Original URL copied.';
  } catch {
    $('copy-manual').hidden = false;
    $('copy-manual').value = originalUrl;
    $('copy-manual').focus();
    $('copy-manual').select();
    $('copy-status').textContent = 'Select and copy the original URL below.';
  }
});
if (!parsed) {
  $('heading').textContent = 'Unsupported Hatena link';
  $('status').textContent = 'This URL does not contain a supported creator or movie identifier.';
  $('progress').hidden = true;
} else if (parsed.type === 'profile') {
  navigate(creatorArchiveUrl(parsed.fsid));
} else {
  $('fsid').textContent = parsed.fsid;
  $('filename').textContent = parsed.ppmFilename;
  $('identifiers').hidden = false;
  $('creator').href = creatorArchiveUrl(parsed.fsid);
  $('creator').hidden = false;
  $('copy').hidden = false;
  resolve();
}
