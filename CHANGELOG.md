# Changelog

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
