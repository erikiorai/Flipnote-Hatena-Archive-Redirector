# Nintendo Life forum tags

Text tag scanning runs only in the top frame of HTTPS
`www.nintendolife.com/forums/*`. It recognizes case-insensitive
`[flipnote:<16-hex FSID>:<24-character original PPM name>]` and
`[ugomemo:<FSID>:<PPM>]` text. Surrounding text is preserved; code/pre blocks,
anchors, form controls and editable content are excluded. MutationObserver
handles added posts and changed text nodes; generated widgets are excluded
from scanning. Inline text is read as runs, allowing formatting and recognized
smileys to split a tag. Runs stop at block/line boundaries and excluded elements;
separate posts and paragraphs cannot be combined into an invented match.

Nintendo Life can replace the separator and leading filename letter `:D` with
a grin. Recognized image metadata (`alt`, `title`, accessible/emoticon labels),
emoji spans and literal 😀/😃/😄 are represented as `:D` during matching.
The actual Nintendo Life markup is an empty `<i class="twa twa-lg twa-grinning"
title=":grinning:">` with a CSS background image. Its class/shortcode are
recognized without downloading or inspecting that image. Other Twemoji names
are left unchanged. Both class and label changes trigger rescanning.
Only a complete valid tag triggers replacement. DOM ranges remove just that
tag, preserving adjacent nodes, emoji and formatting. The disclosure contains
the recovered tag text. Unknown images or smileys are not guessed through.
Recovered reactions are also displayed as Unicode beside the card header and
in the iframe's accessible title. Plain tags receive no extra emoji; reactions
outside the matched tag remain in place. No remote smiley image is copied.
Inserted smileys and label changes rescan their containing block so existing
text nodes on either side can complete a tag.

Each widget retains the original tag, an accessible iframe title and a creator
archive link. IntersectionObserver starts checks when widgets approach the
viewport. Players use the requested `/watch/embed/<KWZ>` route, width 512,
height 429, `scrolling="no"` and `frameborder="0"`, with responsive maximum width.

## Resolution and HTTP results

The forum content script sends FSID/name pairs. Legacy player messages from
ordinary web frames carry declarative player settings or a bounded literal UFO
configuration. The background validates the source and identifiers; neither
kind of page message can import mappings or clear settings. URLs are constructed
internally. The archive's own pages are excluded to avoid recursive replacement.

Reviewed exact mappings win. Otherwise European prefix 14 and American prefix
12 calculations are experimental candidates for revisions 000/001. American
prefix selection uses the earlier American KWZ vector as a limited observation,
not an independently confirmed match for the requested forum example. Japanese
IDs, higher revisions and ambiguous exact records use the creator fallback.
HTTP 200 confirms only availability of the calculated URL, not movie identity.
The regular historical-link resolver retains its existing European-only policy.

HEAD results:

| Result | Widget behavior |
| --- | --- |
| 200, no detected framing restriction | Load archive player; show calculated label when applicable |
| 404 | Compact “This Flipnote was not found” card, creator link and watch link |
| X-Frame-Options DENY/SAMEORIGIN, or restrictive CSP frame-ancestors | Local card explanation and watch link in a new tab |
| 403/405/429/5xx, timeout or network failure without detected framing policy | Lookup-unavailable explanation and watch link in a new tab |
| Unsupported/ambiguous identifiers | Local explanation and creator archive link |

Fallback cards use locally constructed DOM and a packaged content stylesheet,
with no remote player loaded. They avoid the empty 429-pixel frame on failure.
Headers, badges, descriptions, action buttons and the original-tag disclosure
have scoped CSS, light/dark colors, keyboard focus rings and a narrow layout.
Watch links use normal `/watch/<KWZ>` URLs, `target="_blank"` and
`rel="noopener noreferrer"`. They appear outside the player, so they
remain usable if HEAD and GET differ or the parent site's CSP blocks framing.
No framing headers, CSP or browser protections are removed. A redirect during
HEAD is treated as an unavailable check rather than following an arbitrary URL.

An enforcing CSP frame-ancestors rule takes precedence over X-Frame-Options.
Host wildcards, default/wildcard ports and scheme sources are considered;
unsupported syntax and path-dependent policies are left to native browser
enforcement rather than rejected by a partial parser. The first repeated
directive wins within one CSP policy; separate policies intersect. Obsolete
or nonblocking X-Frame-Options values do not create an extension-side block.
HTTP error responses still cannot be promoted to successful player checks.

The checks are serialized at least two seconds apart, timeout after eight
seconds, deduplicate concurrent URLs and hold at most 32 pending checks.
An in-memory cache holds at most 256 results: five minutes normally, 30 seconds
for unavailable responses. Entries are separate for each containing-page origin,
so a CSP permission for Nintendo Life is not reused on another site. It is not
stored in browser storage or synchronized.
HEAD requests omit cookies and referrers and fetch no body. A loaded iframe
uses normal browser site/cookie policies; no autoplay permission is added.

## Legacy Flash and Ruffle

Legacy detection runs in HTTP/HTTPS pages and their web frames, requiring broad
HTTP/HTTPS host access. It only inspects `object`, `embed`, `ruffle-object`,
`ruffle-embed` and `aside.object-flipnote` candidates, not general page text.
The original main-frame historical-link listener remains restricted to Hatena.

Known source URLs must use the exact historical Hatena host, HTTP/HTTPS,
`/js/flipplayer[optional_variant].swf`, no credentials and no nondefault port.
Identifiers can come from the SWF query, a flashvars attribute or direct
movie/FlashVars param elements. Native nested embed fallbacks are combined with
their parent object and replaced once. Different did/file values are ambiguous
and rejected. Unrelated SWFs and malformed identifiers remain unchanged.

Nintendo Life also renders a span with the Adobe installer link followed by a
literal configuration and `UFO.create(config, "spanId")`. The extension reads
flat string/number/boolean fields without eval, requires a valid movie/flashvars
pair and one matching `.swf[id]` inside the same Flipnote aside, then replaces
the entire aside. Neighboring cards and prose remain intact. Comments and string
examples are not treated as definitions; dynamic expressions, external scripts,
template literals and unsupported script forms are not executed or recovered.
Script length, candidate count and attribute sizes are bounded.

Both forms use the existing mapping/prediction policy and styled cards. The
disclosure shows recovered identifiers in equivalent tag notation. The supplied
`A63958_0962E3EC9F98B_004` is detected but needs reviewed metadata for exact movie
resolution; unsupported revision counters are not silently extrapolated. No SWF
or animation is fetched by the detector. A page may start its original request
before document-idle replacement; interception is not network blocking.

Historical native markup is also visible in Nintendo Life's
[original forum thread](https://www.nintendolife.com/forums/ds/post_your_flipnote_animations_here?start=720).
The Ruffle and UFO fixtures were provided directly by the user.

## Firefox framing report

On 2026-12-24, a metadata-only HEAD check for the calculated example URL returned
HTTP 403 with `Cf-Mitigated: challenge` and `X-Frame-Options: SAMEORIGIN`.
That challenge response cannot be embedded on Nintendo Life. This does not
establish that the real player always forbids embeds or that the note is missing.
The fallback opens the watch page outside the iframe, where ordinary archive
access checks can be completed by the user. It never retries a blocked player
inside the same frame.

References: [MDN X-Frame-Options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Frame-Options)
and [CSP frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors).

## Validation boundaries

Unit tests cover URL allowlists, mappings/candidate precedence, HEAD classification,
framing headers, deduplication and cache expiry. Edge's isolated test serves a
synthetic Nintendo Life page and mocks the extension worker's HEAD responses.
It checks both tag aliases, actual content-script injection, dynamic text,
surrounding text preservation, excluded controls, 200/404 responses and the
SAMEORIGIN challenge fallback. A permitted CSP with a wildcard port overrides
SAMEORIGIN in the pre-check. Light, dark and mobile card screenshots were captured
and reviewed. Additional regressions cover both reported `D22EE7` filenames,
image alt/title, emoji spans, Unicode grins, inline formatting and a smiley added
between existing text nodes. Adjacent emoji/formatting, code exclusions and
cross-paragraph rejection are checked. The `_002` name is detected but retains
the existing unsupported-revision creator fallback. DNS remains blocked; no animation is downloaded.
The exact reported empty Twemoji markup is a regression fixture, including its
background-image attribute. Tests preserve its preceding text, `<br>` and an
adjacent unrelated Twemoji, and check a class applied after element insertion.
The live forum/player could not be verified through the web tool. These checks
do not establish live note availability or playback compatibility.
