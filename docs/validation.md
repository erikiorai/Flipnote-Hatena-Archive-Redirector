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

## 2. Experimentally checked

`node --test`: **39 passed, 0 failed, 0 skipped** on Node 26.13.0. Tests cover the
supplied 17-byte KWZ vector, 513 Base32 round-trip lengths, all four prefix
candidates, eight special IDs, filename boundaries, timestamp bounds, malformed
and encoded URLs, collisions, incorrect ancestry matches, cache expiry/clearing
races, cancellation, deduplication, mocked HTTP errors/timeouts/rate limits,
metadata offsets, database merging and ZIP structures.

`node tools/check.js`: syntax, manifest resources, database schema and generated
profile rules checked. `node tools/build.js`: separate browser directories and
ZIPs generated. Independent Python `zipfile` validation passed for both ZIPs:
21 packaged files each, no CRC errors, and the expected browser-specific
background manifests. The writer preserves identical existing ZIPs and writes
changed ZIPs through a temporary file before replacement.

Real **Edge 159.0.4402.78**, via the packaged Chromium build:

- MV3 service worker loaded and all nine small profile regexes accepted by the
  native DNR validator; static ruleset enabled.
- Historical movie fixture intercepted; unresolved page rendered correctly.
- Fully percent-encoded Japanese-domain movie handled in the same resolver tab.
- Settings clear/import/remove operations exercised.
- Synthetic verified metadata caused the exact expected `/watch/` destination;
  static profile navigation caused the expected `/user/` destination.
- Light and dark screenshots captured and visually reviewed.

Real **Firefox 162.0.2**, via the packaged Firefox build:

- Unsigned temporary add-on installation succeeded through WebDriver BiDi.
- MV3 module event-page handling intercepted the historical movie link.
- The unresolved page showed the expected original filename.
- Clicking the actual settings clear-cache button completed successfully.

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

Encoding **known** nine-byte IDs and two timestamps is implemented and verified.
A general conversion from a historical URL alone was **not established**. This
is not a proof of impossibility. No adequate independent real paired corpus was
obtained to validate a timestamp derivation rule or migration-wide duplication
of dates. The single supplied KWZ vector is insufficient for either claim.

## 4. What information is missing from old Hatena URLs?

They supply a DSi FSID and original PPM name, but no independently verified KWZ
prefix or two KWZ filename timestamps. They also do not establish which archived
current movie/revision retained that exact original name. An original PPM's
embedded edit timestamp is useful evidence when available, but does not by itself
prove the migration copied it into both filename timestamps.

## 5. Which lookup strategies work?

Verified cache and trusted exact bundled/imported metadata work in automated
tests; the complete imported-mapping redirect path also works in Edge. Creator
profile fallback works. Current-filename metadata extraction provides offline
review candidates, while root and parent names are excluded from exact matching.

Public exact-lookup and creator-metadata adapter contracts are supported and
mock-tested, but **no live adapter is enabled**: no supported endpoint was
verified. Direct archive requests returned HTTP 403; indexed pages and published
links corroborate routes, but live server availability was not established.
See [research.md](research.md) for the actual source/access evidence.

## 6. Remaining limitations

- Bundled mappings: **zero**. Both requested historical movies remain unresolved
  until verified metadata is supplied; this is not universal movie recovery.
- No real paired-sample migration hypothesis is reported as confirmed.
- The movie navigation observer is not synchronous network blocking; original
  Hatena navigation may start before tab replacement.
- Live metadata/route availability and service contracts need operator-supported
  access before adding an online adapter.
- Contributor evidence must be independently reviewed. Schema validation checks
  consistency, not authenticity. Local candidates cannot assert archive presence.
- Firefox ZIP is unsigned: temporary installation works; permanent installation
  requires Mozilla signing. Chromium ZIPs are loaded unpacked for development.
