# Exact movie resolution

## Enabled strategy

`FlipnoteResolver.resolveFlipnote(fsid, ppmFilename, {signal, retry})` returns:

```js
{
  status, originalFsid, originalFilename, kwzFilename,
  archiveUrl, source, confidence, reason, evidence
}
```

`status` is `resolved`, `candidate`, `unresolved`, `unavailable`, `ambiguous`, or `missing`.
Cancellation rejects with the abort reason. A resolved result has
`confidence: 'verified'`; a calculated candidate has `'experimental'` and a KWZ
filename; other fallbacks have `'none'` and no KWZ filename.
For fallback results `archiveUrl` is the creator profile; the page requires an
explicit click. Only `resolved` causes automatic watch navigation.

Strategies are evaluated in this order:

1. Valid, unexpired verified local cache entry, checked against local conflicts.
2. Exact verified bundled/imported metadata, indexed by FSID + PPM filename.
3. Supported public lookup adapter, **if supplied**.
4. Creator metadata adapter with exact current-filename evidence, **if supplied**.
5. Experimental tick-based filename calculation for European `_000`/`_001`
   names, using observed prefix `14`; requires a click, never automatic navigation.
6. User-visible creator fallback.

The shipped background provides **no live adapter** and the bundled database
starts empty. Imported metadata supplies verified exact-movie resolution;
calculated candidates offer an additional user-directed route without claiming
archive presence. They are not cached or promoted into verified mappings.
Lookup adapter tests use mocks and do not establish that a real API exists.
No guessed archive endpoints, creator-page scraping, timestamp search or bulk
network scans are performed. Native archive URLs are constructed locally; data
cannot choose an arbitrary redirect host.

## Mapping schema and trust boundary

A JSON database contains `schemaVersion: 1`, a nonempty `revision`, and an
`entries` array (up to 100,000 records, subject to the 8 MiB UI import limit).
Each record contains:

| Field | Requirement |
| --- | --- |
| `originalFsid` | Valid DSi FSID |
| `originalFilename` | Original 24-character PPM filename |
| `kwzFilename` | Canonical 28-character KWZ filename |
| `created`, `edited` | Optional ISO dates; when supplied must agree with filename bytes |
| `verificationStatus` | `verified` or `needs-review` |
| `evidence.role` | Must be `current` for verified mappings |
| `evidence.currentFsid` | Must exactly match the original FSID |
| `evidence.currentFilename` | Must exactly match the original PPM filename |
| `evidence.source` | Nonempty reproducible provenance; e.g. authorized metadata export reference |
| `evidence.archiveUrl` | Exact canonical archive watch URL, observed during verification |

The KWZ filename's identifier must convert back to the original FSID. Metadata
with an unexpected author relationship is held for review rather than guessed.
Changing only a `verificationStatus` flag is insufficient to pass validation.
Validation checks internal consistency; it cannot authenticate a contributor's
claim. Only import evidence from a trusted source after independent inspection.
The UI explicitly explains this before enabling import.

Two distinct verified KWZ filenames for the same composite key are ambiguous;
neither wins, even if they differ only in timestamp or prefix. Repeated evidence
for the same full KWZ filename is deduplicated. Imported and bundled conflicts
also block automatic redirection. Unreviewed extraction records are retained
for research but never used as redirect evidence.

## Metadata extraction

The offline builder reads KFH root, parent and current author/filename records
separately. KFH offsets are relative to its eight-byte section header's end:
author IDs at `0x10`, `0x1A`, `0x24`; filenames at `0x70`, `0x8C`, `0xA8`.
Creation/edit timestamps are at `0x04`, `0x08`. Packed PPM names in these fields
are recognized as the documented DSi Library quirk.

Only a retained **current** PPM name can generate a mapping candidate. Root and
parent names could identify an ancestor/spin-off, not this revision. A KWZ file
whose current filename is already KWZ does not recover its old PPM name through
this path. A renamed file with a noncanonical disk basename is rejected.
Local KWZ files yield `needs-review` until archive evidence is added; no binary
content is copied into mappings. Checks inspect metadata consistency, not
animation integrity or cryptographic authenticity.

PPM metadata extraction reads current author at absolute `0x5E`, current name at
`0x78`, parent author/name at `0x56`/`0x66`, and signed edit timestamp at `0x9A`.
These are absolute offsets; wiki metadata offsets are relative to `0x10`.
The earlier implementation's offsets were incorrect and have been corrected
against the reference PpmParser, with distinct parent/current fixture records.
Paired comparisons require exact current FSID **and** name matches. The report
compares the PPM edit timestamp with both KFH timestamps and records numeric
random fields for further research. This report does not promote a pair merely
because two dates agree. The separate tick predictor is described in
[research.md](research.md#creator-supplied-pairs-and-the-tick-formula).

## Caching and transport

Background messaging centralizes request deduplication across resolver tabs.
Consumers have independent cancellation; the shared request ends once all
consumers cancel. Cache writes are serialized so clearing cannot be undone by
an older pending write. Mapping import/removal cancels requests, clears cache
and invalidates the resolver. Schema/database revisions invalidate old entries.

Positive TTL: 30 days. Unresolved/ambiguous/missing TTL: five minutes. Network
failure TTL: 30 seconds. Maximum: 512 entries. Retry skips negative cache, but
does not bypass positive evidence checks. Cache storage errors do not turn an
uncertain match into a successful one.

`ArchiveClient` supplies the transport for a future supported JSON adapter:
eight-second timeout, cancellation, serialized requests at least two seconds
apart, 2 MiB response limit, no cookies/referrer, no followed redirects and no
automatic retries. Only the trusted archive HTTPS origin is allowed. It is not
enabled in the release; adding a live adapter requires reviewing its documented
contract, permission needs, service terms and provenance.

A 403, 404, timeout, HTML challenge or empty/partial listing does not establish
absence. `missing` requires an adapter's explicit authoritative assertion with
the exact composite key and an evidence source. This release has no such live
source. Lookup failure must never be displayed as deletion.

## Browser handling

Static DNR rules redirect validated raw profile URLs. A filtered
`webNavigation.onBeforeNavigate` listener handles main-frame movies and encoded
profiles, using `tabs.update` without the broad `tabs` permission. All identifiers
are validated before a tab changes. Other paths are left alone. Movie URLs are
carried in the packaged resolver page's fragment, preventing query-parameter
injection and avoiding transmission to a remote resolver.

The listener is observational, not network-blocking; original navigation may
begin before the replacement. Chromium rejected full exact-movie DNR regexes
with `memoryLimitExceeded` during real-browser validation. Nine small static
profile rules were accepted. The navigation listener remains restricted to the
two historical hosts; `requestDomains` is also set. Legacy-player support
additionally requests HTTP/HTTPS site access for cross-site content detection, as described in
[forum-embeds.md](forum-embeds.md). The shared URL parser independently
rejects subdomain tricks, credentials, nondefault ports and unsupported schemes.

The resolver page independently validates canonical archive destinations before
`location.replace`. Archive/extension origins never match the input parser, so
the extension cannot redirect itself into a loop. The UI provides status, original
identifiers, creator link, copy/manual-copy, retry, cancellation and settings.
