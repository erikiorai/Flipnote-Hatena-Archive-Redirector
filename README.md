# Flipnote Hatena Archive Redirector

Bring old Flipnote Hatena links back to [Sudomemo's Flipnote Archive](https://archive.sudomemo.net/).
The original project name and `frog.png` branding are preserved.

Creator links open their archive profile. Movie links open a small resolver page;
an **exact, verified mapping** opens the corresponding archived movie. Otherwise,
the page shows the original identifiers and a button to explore the creator's
archive. An unresolved link is never reported as a deleted Flipnote.

European `_000` and `_001` names now offer **Try calculated archive link**.
The formula reproduces three creator-supplied pairs without a lookup table.
These links require a click: prefix selection across creators and archive
availability remain unverified. Higher revisions retain the creator fallback.
The bundled mapping database is empty; no live lookup adapter is enabled.

## Install

Node.js 22 or newer is required for development/building; the extension has no
runtime npm dependencies.

```sh
npm test
npm run build
npm run check
```

Build outputs:

- `dist/flipnote-hatena-redirector-2.3.2-chromium.zip`
- `dist/flipnote-hatena-redirector-2.3.2-firefox.zip`
- Unpacked copies in `dist/chromium/` and `dist/firefox/`.

Chrome, Edge and Brave: extract the Chromium ZIP, enable Developer mode on the
browser's extensions page, choose **Load unpacked**, and select the extracted
directory. A ZIP is a distribution archive, not a signed store installation.
The root `manifest.json` also works as an unpacked Chromium development build
after `npm run build` generates profile rules.

Firefox: open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
Add-on**, and select `dist/firefox/manifest.json`. Temporary installations last
until Firefox restarts. Permanent Firefox installation requires Mozilla signing;
the supplied ZIP is unsigned and ready for review/signing, not an AMO release.
See [Mozilla's signing instructions](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).

## Browsers

| Browser | Distribution | Validation in this change |
| --- | --- | --- |
| Chrome 120+ | Chromium MV3 service worker | Shared code/package tests; no separate Chrome runtime test |
| Edge 120+ | Chromium MV3 service worker | Isolated headless Edge runtime test |
| Brave with Chromium 120+ | Chromium MV3 service worker | Shared code/package tests; no separate Brave runtime test |
| Firefox 140+ | Firefox MV3 module event page | Isolated headless Firefox runtime test |

The Firefox minimum supports the current data-collection declaration. There are
no asynchronous blocking `webRequest` listeners. Static profile redirects use
`declarativeNetRequest`. Movies and encoded profiles use a host-filtered,
main-frame `webNavigation` listener and a packaged resolver page. This listener
does not synchronously block the original network request; the old URL may begin
loading before the tab update. Other extensions may also affect navigation.

## Supported historical links

HTTP and HTTPS, on exactly `flipnote.hatena.com` or `ugomemo.hatena.ne.jp`:

```text
/<FSID>@DSi
/<FSID>@DSi/
/<FSID>@DSi/movie/<PPM_FILENAME>
/<FSID>@DSi/movie/<PPM_FILENAME>/
```

Queries such as `?in=user` and `?in=channel`, lowercase hex, and percent-encoded
path characters are accepted. Malformed identifiers, channels, arbitrary paths,
subframes, other hosts and archive URLs are left unchanged. Only the exact
archive host and canonical `/user/` and `/watch/` destinations are allowed.

## PPM to DSi Library filename calculation

A KWZ filename encodes a nine-byte author ID and two Nintendo-epoch timestamps.
The observed conversion combines the entire 13-hex PPM middle field as ticks:

```js
created = Number(BigInt('0x' + ppm.slice(7, 20)) * 64n / 33514000n);
edited = created + Number(ppm.slice(-3));
```

For creator `97B11DC009B67471`, prefix `14` followed by the reversed FSID bytes
gives `147174B609C01DB197`. Append the two timestamps as uint32 little-endian,
then Nintendo-Base32 encode all 17 bytes. All three supplied names match exactly,
including checksum-local `S67471_0BFD506701959_001`. The checksum character is
not used in this calculation. `_001` has edit time one second after creation.

This establishes agreement with two `_000` pairs and one `_001` pair from one
creator, not a universal region/prefix/revision rule. The low-level function
accepts an explicit prefix and any three-digit revision for experiments; the UI
withholds revisions above `_001`. See [the evidence and limitations](docs/research.md).

Compare another supplied pair offline:

```sh
node tools/analyze-conversion.js 97B11DC009B67471 S67471_0BFD506701959_001 mtiuelneick1fo3kwcwwtbivcvac
```

The separate real-world KWZ vector is also verified byte for byte in the tests.
See [filename formats](docs/filename-format.md) for packing and checksum details.

## Nintendo Life forum embeds

On `https://www.nintendolife.com/forums/*`, tags such as
`[flipnote:53D621301E22CF87:22CF87_09096162F6ECE_001]` and
`[ugomemo:FSID:PPM_FILENAME]` become 512×429 archive iframe players.
Newly inserted forum posts are scanned too. Code blocks, links and editable
fields retain their original text. The original tag is retained in a disclosure.
Tags split by inline formatting or a recognized `:D` smiley are recovered without
changing surrounding smileys or merging separate paragraphs/posts.
Nintendo Life's empty `twa-grinning` elements with `:grinning:` titles are
recognized too, including when their classes are added after insertion.
Recovered reactions appear beside the card title and in the iframe title.

Visible embeds are checked with a background HEAD request before loading.
A 200 loads `/watch/embed/<KWZ>`; a 404 shows **This Flipnote was not found**
in a compact fallback card. The creator archive link remains available in either case.
403, 405, timeouts and network errors offer a watch link in a new tab and do not
claim the note is missing. Framing restrictions (`X-Frame-Options` or CSP) show
a new-tab fallback instead of loading the blocked frame. A watch link remains
outside every calculated player in case the GET response differs from HEAD.
Cards include status badges, watch/creator buttons and responsive light/dark styling.
CSP permissions take precedence over X-Frame-Options; wildcard host and port rules
are checked, while uncertain source syntax is left to the browser.
A calculated URL's 404 only describes that URL.

Reviewed mappings take precedence. Otherwise, European prefix `14` and American
prefix `12` calculations are offered for `_000`/`_001` notes, labelled calculated.
American prefix selection across creators is experimental; HTTP 200 confirms
URL availability, not correspondence to the original note. Unsupported notes
retain the creator fallback. See [forum behavior and permissions](docs/forum-embeds.md).

## Legacy Flash and Ruffle players

On HTTP/HTTPS sites, including Nintendo Life news/comments and other blogs,
the extension replaces Hatena `object`, `embed`, `ruffle-object` and
`ruffle-embed` players using their `did`/`file` flashvars. It also reads literal
`var FO = {...}; UFO.create(FO, "playerId")` configurations inside
`aside.object-flipnote` wrappers and removes their Flash installer message.
Ruffle and Flash are not required. No SWF is downloaded or script executed by
the extension; scripts with dynamic values are left alone.

Child web frames are supported; archive pages are excluded. This needs HTTP/HTTPS
site access. After updating, reload the extension, allow the needed site access
in the browser, and refresh pages already open. Unrelated Flash objects and
plain text outside Nintendo Life forums remain unchanged. The supplied `_004`
sample uses the creator fallback unless a reviewed exact mapping is imported.
See [legacy formats and detection limits](docs/forum-embeds.md#legacy-flash-and-ruffle).

## Optional offline mappings

Use only files you own, were given access to, or are explicitly authorized to
process. The tool performs no downloads and bundles no animations:

```sh
node tools/build-mapping.js --input ./samples --output ./generated-data
node tools/build-mapping.js --input ./new-samples --output ./generated-data --merge ./previous/mappings.json
```

Inputs can include locally supplied PPM/KWZ files and curated mapping JSON.
Binary inputs are read for metadata only. Output includes `mappings.json` and
`mapping-report.json`, with collision warnings, observations and comparisons of
locally paired timestamps. Extracted candidates are marked `needs-review`; they
never redirect automatically. Root/parent names are not used to identify the
current movie. Verify each current filename/creator pair and the corresponding
archive watch destination before promoting a record.

Import the reviewed database from the extension's **Settings** page, or replace
`data/mappings.json` and rebuild. Imports replace the previous imported database;
`--merge` supports incremental updates. See [resolution and evidence schema](docs/archive-resolution.md).

## Privacy

No analytics, telemetry, account, remote JavaScript or mandatory backend. The
extension does not read browser history. It observes
navigation on the two historical hosts and changes main-frame tabs only.
On Nintendo Life forum pages, a content script reads matching Flipnote tags
and replaces them with players or fallback cards. On other HTTP/HTTPS pages and
frames, it inspects matching legacy player attributes/parameters and literal UFO
configurations in Flipnote wrappers. This requires broad HTTP/HTTPS site access.
It does not scan arbitrary page text for tags outside Nintendo Life forums.
Full visited URLs are not written to extension storage. The resolver temporarily
keeps the original link in its own tab URL for display/copy/retry; ordinary browser
history behavior still applies.

Verified identifier mappings are cached locally for 30 days; unsuccessful lookups
for five minutes, and archive failures for 30 seconds. Cache entries contain
identifiers, results and evidence, so they can reveal which identifiers were
looked up. Cache storage is capped at 512 records. Settings provides **Clear
lookup cache** and a separate **Remove imported mappings** option. Nothing syncs
to a remote account. No live original-filename metadata lookup API is enabled.
Detected embeds send rate-limited HEAD requests to the archive embed URL;
these omit cookies and referrers. Results and containing-page origins are held
in a bounded in-memory cache, with framing policy evaluated separately per origin.
Successful checks load the archive iframe as a normal browser visit, which can
send archive cookies; normal browser tracking protections apply. Opening archive
profiles, watch pages and players is subject to that site's privacy policy.

## Contribute and verify

Run `npm test`, `npm run build`, and `npm run check`. External requests are mocked
in automated unit tests. Test-only synthetic mappings are never bundled.
Optional Chromium integration check (fresh profile, DNS blocked):

```sh
node tools/browser-smoke.js "path/to/chromium-browser"
node tools/firefox-smoke.js "path/to/firefox"
```

The Chromium check requires CDP `Extensions.loadUnpacked`; the Firefox check
requires recent WebDriver BiDi temporary-add-on support. The latter enables
automation access only in its temporary test process. Reports (and Chromium
screenshots) go into `dist/`. Consult [the delivery report](docs/validation.md) for
actual results and coverage limits. Add regression tests for identifier handling
and evidence matching. Contribute identifier metadata with reproducible sources,
not copyrighted animations or speculative URL matches. Preserve reference
licenses in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Research references: [flipnote.js](https://github.com/jaames/flipnote.js),
[DSi format wiki](https://github.com/Flipnote-Collective/flipnote-studio-docs/wiki),
[3DS format wiki](https://github.com/Flipnote-Collective/flipnote-studio-3d-docs/wiki),
[archive FAQ](https://archive.sudomemo.net/faq/),
[Kaeru DSi Library](https://gallery.kaeru.world/dsi), and
[Internet Archive](https://archive.org/). Detailed source links and access limits
are recorded in [docs/research.md](docs/research.md).
