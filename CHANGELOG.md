# Changelog

## 2.3.2 — 2026-12-24

- Replace legacy Hatena object/embed and Ruffle players on HTTP/HTTPS sites and child frames.
- Recover literal UFO.create configurations and remove the entire obsolete Flash installer wrapper.
- Read and validate movie sources and flashvars without executing scripts or fetching SWFs.
- Preserve unrelated players, ambiguous metadata, neighboring cards and unsupported-revision creator fallbacks.
- Check framing policy against the actual containing site, with separate availability cache entries per origin.
- Expand site access for cross-site player detection; keep textual tag scanning limited to Nintendo Life forums.
- Add unit and Edge/Firefox regressions for native, Ruffle, UFO and child-frame replacements.

## 2.2.5 — 2026-12-24

- Show reactions recovered from tags beside the forum player header and in the iframe title.
- Keep plain tags free of added reactions and preserve surrounding emoji in place.

## 2.2.4 — 2026-12-24

- Recover tags containing Nintendo Life's empty `twa-grinning` elements and `:grinning:` titles.
- Rescan when Twemoji classes are added after insertion; preserve unrelated emoji and line breaks.
- Add browser regressions using the exact reported HTML rather than an assumed smiley representation.

## 2.2.3 — 2026-12-24

- Detect tags split across inline formatting and forum smileys that replace the `:D` filename boundary.
- Preserve adjacent smileys, formatting, excluded code/controls and boundaries between posts.
- Detect smileys inserted later between existing text nodes; add browser regressions for both reported filenames.

## 2.2.2 — 2026-12-24

- Replace Nintendo Life `[flipnote:FSID:PPM]` and `[ugomemo:FSID:PPM]` text with archive players.
- Scan added posts, load visible embeds, retain original tags and creator links.
- Check exact embed URLs with bounded, rate-limited HEAD requests; distinguish 404 from network failures.
- Respect framing restrictions and offer watch links in new tabs, including Cloudflare challenge responses.
- Add experimental American `_000`/`_001` forum candidates and preserve reviewed-mapping precedence.
- Add forum tests and a mocked end-to-end content-script check in Edge.
- Add compact responsive forum cards with light/dark styling and clear action buttons.
- Honor CSP wildcard/port permissions and duplicate-directive precedence; defer uncertain syntax to the browser.

## 2.1.0 — 2026-12-24

- Reconstruct all three creator-supplied European PPM/KWZ pairs using SDK ticks, without a lookup table.
- Add experimental calculated links for European `_000`/`_001` notes, opened only by an explicit click.
- Add an offline comparison tool and document the prefix/revision coverage limits.
- Correct absolute PPM metadata offsets and test distinct parent/current records.

## 2.0.0 — 2026-12-24

- Replace the incomplete movie conversion with modular, evidence-based resolution.
- Preserve project identity, frog icon and creator-profile redirects.
- Add strict Nintendo Base32, PPM/KWZ filename and FSID conversion utilities.
- Support HTTP/HTTPS, both historical domains, trailing slashes and encoded paths.
- Add MV3 Chromium/Firefox builds, static DNR profile rules and a packaged resolver.
- Add accessible light/dark fallback UI and local mapping/cache settings.
- Add bounded local cache, cancellation, deduplication and future metadata transport.
- Add offline metadata mapping generation, collision reports and paired-date observations.
- Add automated format/resolution/package tests and an isolated Chromium smoke test.
- Document unverified conversion hypotheses, archive access limits and empty mapping coverage.

## 1.0

- Initial creator-profile redirection and experimental, incomplete filename conversion.
