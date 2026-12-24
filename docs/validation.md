# Delivery and validation report

Date: 2026-12-24. No external Flipnote animations or music files were downloaded
or bundled. Browser checks use fresh temporary profiles and block external
content; they do not touch the user's normal browser profile.

## 1. Implemented

- Browser-independent URL, PPM/KWZ filename, Base32 and FSID modules.
- Evidence-checked movie resolution, collisions, structured status and explicit
  creator fallback. The original frog icon and creator destinations are preserved.
- Local storage cache with expiry, revision invalidation, bounded size, serialized
  clearing, independent cancellation and request deduplication.
- Optional offline metadata database builder, incremental merging, collision
  reporting, PPM/KFH extraction and locally paired timestamp observations.
- MV3 Chromium service worker and separate Firefox module event-page package.
- Static profile DNR rules and validated main-frame movie navigation handling.
- Accessible resolver/settings UI, light/dark mode, copy/retry/cancel/cache controls.
- Build scripts, ZIP packages, automated tests, research and contribution/privacy
  documentation. No mandatory external dependencies or backend.
- Tick-based experimental filename reconstruction, an explicit calculated-link
  button, and an offline pair comparison command. No hardcoded movie mappings.
- Nintendo Life tag replacement, lazy archive players, HTTP 404 cards and
  framing-policy-aware new-tab fallbacks. See [forum-embeds.md](forum-embeds.md).
- Legacy native Flash, Ruffle and literal UFO-wrapper replacement on ordinary
  web pages and frames, without fetching or executing the original SWF.

## 2. Experimentally checked

`node --test`: **55 passed, 0 failed, 0 skipped** on Node 26.13.0. Tests cover the
supplied 17-byte KWZ vector, 513 Base32 round-trip lengths, all four prefix
candidates, eight special IDs, filename boundaries, timestamp bounds, malformed
and encoded URLs, collisions, incorrect ancestry matches, cache expiry/clearing
races, cancellation, deduplication, mocked HTTP errors/timeouts/rate limits,
metadata offsets, database merging, ZIP structures, all three creator-supplied
PPM/KWZ pairs, SDK rounding, checksum independence, and experimental status.
Forum tests cover sender/URL restrictions, HEAD status classification, framing
policies, deduplication, cache expiry and exact-mapping precedence.
Legacy tests cover literal UFO extraction, exact supplied identifiers, rejected
dynamic/conflicting/oversized inputs and separate framing policy per origin.

`node tools/check.js`: syntax, manifest resources, database schema and generated
profile rules checked. `node tools/build.js`: separate browser directories and
ZIPs generated. Independent Python `zipfile` validation passed for both ZIPs:
27 packaged files each, no CRC errors, and the expected browser-specific
background manifests. The writer preserves identical existing ZIPs and writes
changed ZIPs through a temporary file before replacement.

Real **Edge 159.0.4402.78**, via the packaged Chromium build:

- MV3 service worker loaded and all nine small profile regexes accepted by the
  native DNR validator; static ruleset enabled.
- Historical movie fixture intercepted; experimental candidate page rendered.
- The creator's first supplied pair produced the exact calculated watch URL,
  remained on the resolver page, and navigated only after the button was clicked.
- Fully percent-encoded Japanese-domain movie handled in the same resolver tab.
- Settings clear/import/remove operations exercised.
- Synthetic verified metadata caused the exact expected `/watch/` destination;
  static profile navigation caused the expected `/user/` destination.
- Light and dark screenshots captured (the initial release was visually reviewed).
- A synthetic Nintendo Life forum page exercised actual content-script injection,
  both tag aliases, dynamic text, surrounding text preservation and excluded
  code/textarea controls. HEAD responses were mocked in the isolated worker.
  HTTP 200 loaded the player, 404 displayed the compact missing card, and a
  SAMEORIGIN challenge produced a new-tab watch link without loading that frame.
  A permitting CSP with a wildcard port overrode SAMEORIGIN in the pre-check.
  Styled light/dark/mobile fallback screenshots were captured and reviewed.
  Smiley-split tag regressions cover both reported filenames, image alt/title,
  emoji spans, Unicode grins, inline formatting and later smiley insertion.
  Adjacent emoji and formatting survive; code and cross-paragraph fragments
  remain untouched. Higher-revision detection does not promote an unsupported match.
  The exact empty `twa-grinning` element reported by the user is covered, along
  with delayed class updates, preserved line breaks and unrelated Twemoji.
  Recovered reactions appear in the visible header and iframe title; plain
  tags and tags split only by formatting receive no added reaction.
- Legacy fixtures exercised the exact Ruffle example on Nintendo Life, native
  object/embed, params-only objects and nested fallback replacement on a mocked
  other site. UFO installer asides were removed while neighboring cards survived.
  A synthetic reviewed mapping loaded its player; the exact `_004` sample used
  the creator fallback. Child frames, changed flashvars, per-origin framing policy,
  unrelated SWFs and unchanged offsite plain-text tags were checked.

Real **Firefox 162.0.2**, via the packaged Firefox build:

- Unsigned temporary add-on installation succeeded through WebDriver BiDi.
- MV3 module event-page handling intercepted the historical movie link.
- The candidate page showed the expected original filename.
- Clicking the actual settings clear-cache button completed successfully.
- A loopback HTTP fixture verified native, Ruffle, child-frame and UFO installer
  wrapper replacement without loading archive content or a real Flash runtime.

Browser reports are generated as `dist/browser-smoke.json` and
`dist/firefox-smoke.json`; Chromium screenshots are `dist/resolver-light.png`
and `dist/resolver-dark.png`. Synthetic IDs are test fixtures only, excluded
from both extension packages. These tests establish application behavior, not
that any synthetic movie exists on Sudomemo. Separate Chrome/Brave runtime tests,
browser-store review, signing and long-lived manual usage were not performed.

During validation, full movie DNR expressions exceeded Chromium's compiled
regex budget. The final implementation uses smaller static profile rules and
the navigation observer for movies. A second-movie-in-the-same-tab test exposed
a stale fragment issue; the resolver now reloads on fragment changes.

## 3. Is exact offline PPM-to-KWZ conversion possible?

Yes for all three supplied filename observations: the 13-hex middle PPM field,
converted with `floor(ticks * 64 / 33514000)`, gives the KWZ creation seconds.
Adding the decimal suffix gives the edit seconds in these pairs. Prefix `14`
and the reversed FSID bytes reproduce the full filenames. A universal rule
remains unproven: the evidence covers one European creator and revisions 000/001.
No paired binary metadata corpus or higher-revision pair was supplied.

## 4. What information is missing from old Hatena URLs?

They supply enough bits to calculate both dates under the observed rule, but
do not independently verify prefix selection, the rule's applicability to this
note, or archive availability. PPM embedded metadata would allow comparison
against actual file timestamps; it was not supplied for these examples.

## 5. Which lookup strategies work?

Verified cache and trusted exact bundled/imported metadata work in automated
tests; the complete imported-mapping redirect path also works in Edge. Creator
profile fallback works. Current-filename metadata extraction provides offline
review candidates, while root and parent names are excluded from exact matching.
European `_000`/`_001` notes also offer a locally calculated link, requiring a
click; the exact first supplied target and click behavior passed in Edge.

Public exact-lookup and creator-metadata adapter contracts are supported and
mock-tested, but **no live adapter is enabled**: no supported endpoint was
verified. Direct archive requests returned HTTP 403; indexed pages and published
links corroborate routes, but live server availability was not established.
See [research.md](research.md) for the actual source/access evidence.

## 6. Remaining limitations

- Bundled mappings: **zero**. The European historical fixture now offers an
  unverified calculated candidate; the American fixture remains unresolved.
- Three creator-supplied pairs match the calculation. Universal migration,
  region/prefix selection and revisions above 001 remain unverified.
- The movie navigation observer is not synchronous network blocking; original
  Hatena navigation may start before tab replacement.
- Live metadata/route availability and service contracts need operator-supported
  access before adding an online adapter.
- A live embed HEAD check returned a Cloudflare 403 challenge with SAMEORIGIN.
  Live forum playback remains unverified; the new-tab fallback respects this
  response. Firefox's legacy flow was tested on a loopback fixture; the full
  Nintendo Life text-tag flow was tested in Edge.
- Contributor evidence must be independently reviewed. Schema validation checks
  consistency, not authenticity. Local candidates cannot assert archive presence.
- Firefox ZIP is unsigned: temporary installation works; permanent installation
  requires Mozilla signing. Chromium ZIPs are loaded unpacked for development.
