# Research log: Hatena links and DSi Library conversion

Research date: **2026-12-24**. Sources below were consulted as public documentation,
source text or indexed pages. Conclusions are scoped to the evidence actually
obtained. No animations or recordings were downloaded from external services.

## Findings and confidence

| Finding | Evidence | Classification |
| --- | --- | --- |
| Sudomemo's archive is sourced from Nintendo's DSi Library and stores converted KWZ files | [Archive FAQ](https://archive.sudomemo.net/faq/) | Documented by archive operator |
| Some creators opted out of migration; unsuccessful lookup is not proof of deletion | Same FAQ | Documented by archive operator |
| Original FSID bytes are reversed, with a separate prefix from `00/10/12/14` | [flipnote.js conversion code](https://github.com/jaames/flipnote.js/blob/master/src/parsers/flipnoteStudioId/common.ts) | Documented/reference implementation; verified with byte tests |
| The prefix cannot generally be obtained from the DSi FSID alone | Same reference implementation's conversion contract | Documented; no contrary verified rule found |
| KWZ filenames encode nine ID bytes plus two uint32 timestamps, as one 17-byte Base32 stream | [KWZ filename source](https://github.com/jaames/flipnote.js/blob/master/src/parsers/filename/kwz.ts) | Documented/reference implementation; verified with supplied vector |
| KFH separates root, parent and current filenames and authors; packed PPM names can survive conversion | [KWZ format wiki](https://github.com/Flipnote-Collective/flipnote-studio-3d-docs/wiki/KWZ-Format), [KwzParser](https://github.com/jaames/flipnote.js/blob/master/src/parsers/KwzParser.ts) | Documented; synthetic metadata parser tests confirm implementation only |
| The original PPM edit timestamp is stored separately from its filename | [PpmParser](https://github.com/jaames/flipnote.js/blob/master/src/parsers/PpmParser.ts) | Reference implementation; metadata-offset tests |
| A supported Sudomemo lookup by original FSID + original PPM filename exists | No confirming documentation or successful request obtained | **Not established** |
| Every converted note duplicates the PPM edit timestamp into both KWZ fields | One supplied filename has equal dates; no independent paired corpus obtained | **Unconfirmed hypothesis** |
| PPM random fields can deterministically recover the KWZ dates/prefix | No documented formula or adequate paired data obtained | **Not established** |

## Source review

The requested [flipnote.js repository](https://github.com/jaames/flipnote.js) and
[project site](https://flipnote.js.org/) provide the main reference implementation.
Raw source access succeeded for the filename/FSID helpers and parser sections.
GitHub rendered file views were intermittently inaccessible through the web tool;
the corresponding `raw.githubusercontent.com` source URLs were used instead.
The adapted FSID table and algorithms retain the MIT attribution in
`THIRD_PARTY_NOTICES.md`. The playback library itself is not a dependency.

[FSID validation source](https://github.com/jaames/flipnote.js/blob/master/src/parsers/flipnoteStudioId/ppm.ts)
documents a stricter normal shape than the older wiki and eight Nintendo/Hatena
special IDs. All eight are accepted, including `14E494E35A443235`. Reverse
conversion validates the documented prefixes and original ID shape, preserving
leading zeroes. A prefix observed in a KFH author record identifies that
particular record; it is not evidence that every file from the creator shares it.

The [DSi wiki](https://github.com/Flipnote-Collective/flipnote-studio-docs/wiki)
and its [FSIDs and Filenames page](https://github.com/Flipnote-Collective/flipnote-studio-docs/wiki/FSIDs-and-Filenames)
describe a six-digit MAC suffix, five-digit field, eight-digit field and
three-digit edit counter. Their time-related description of the five-digit
field is explicitly tentative. Filesystem checksum names overwrite the first
MAC character. A console repair can change the MAC used in filenames without
changing the existing FSID; matching their suffixes is not a safe identity rule.

The [reference PPM filename helper](https://github.com/jaames/flipnote.js/blob/master/src/parsers/filename/ppm.ts)
as retrieved has an off-by-one `slice(12, 19)` for the eight-digit field,
separators inserted between random fields, and edit padding in the wrong
direction. These were not copied. The documented layout, packed metadata
representation and three independently published filename strings establish
the correct boundaries; regression tests use `[12,20)` and left-padded edits.
These observations apply to the source version retrieved on the research date,
not necessarily every release of the library.

The [3DS wiki](https://github.com/Flipnote-Collective/flipnote-studio-3d-docs/wiki)
and [KWZ format page](https://github.com/Flipnote-Collective/flipnote-studio-3d-docs/wiki/KWZ-Format)
describe the KFH layout, Nintendo epoch and DSi Library packed-filename quirk.
The parser preserves all three filename roles for review, but only current
creator/name evidence can identify an exact revision. An ancestor filename can
occur in many spin-offs and must not be used as an automatic current-movie match.

## Historical URL evidence and routes

The first requested fixture is independently present in the 2010
[Everybody's Flipnotes page](https://flipnote.wordpress.com/everybodys-flipnotes/):

```text
http://flipnote.hatena.com/9ADB9210A000714A@DSi/movie/00714A_09CEDA85F2B13_001?in=user
```

That page also contains an original Japanese-domain movie link. The second
requested fixture appears in a January 2010 post in the
[Nintendo Life forum](https://www.nintendolife.com/forums/ds/any_serious_users_of_art_academy_and_flipnote_studio_on_here?start=80):

```text
http://flipnote.hatena.com/5922B03031CDD5C8@DSi/movie/CDD5C8_095D7C7D0E8C0_007
```

This verifies the historical strings, not their current archived movie IDs.
Neither fixture is assigned a KWZ filename in the bundled database.
The forum also shows Hatena's textual embed notation. It is not a browser HTTP
navigation format, so it was not added to redirect interception. No additional
historical shortlink/channel URL grammar was established here.

Official archive pages indexed at
[/user/51F83AD051D4D640%40DSi](https://archive.sudomemo.net/user/51F83AD051D4D640%40DSi)
and other creator IDs corroborate the `/user/<FSID>@DSi` route. A watch link using
`/watch/<KWZ>` appears on [Sudomemo's own website](https://www.sudomemo.net/watch/F26EC9_00094927BA6D3_000).
The supplied filename's watch URL also appears in public discussion. These
corroborate route usage; they are not a successful live HTTP playback check.

**Access limit:** direct requests to `https://archive.sudomemo.net/` returned
HTTP 403. The supplied `/watch/mbs2wyetgmq00qbern4ta0eydybc` page and several
archive rendered pages were unavailable to the web tool. No access control was
bypassed. Live route reachability, metadata contracts and exact matches for the
historical fixtures remain unverified. Imported mappings must include independently
observed archive evidence. Automated browser tests block external content and
verify constructed destinations, not server-side availability.

The [archive search page](https://archive.sudomemo.net/search/) describes searching
by creator information and FSID; it does not document an original PPM filename
API. Targeted searches for archive API/lookup/PPM filename documentation did not
produce a supported exact-lookup contract. This is **absence of verified evidence**,
not a claim that the operator has no internal or future lookup mechanism.

## Other archives and sample search

[Kaeru Gallery DSi Library](https://gallery.kaeru.world/dsi) exposes a creator-FSID
search form and describes its Internet Archive source and incomplete coverage.
It does not expose a documented FSID + PPM filename endpoint on the reviewed
page. No bulk downloads or account-gated access were attempted.

The archived [Flipnote Fetcher project](https://github.com/Flipnote-Collective/flipnote-fetcher)
documents creator-based recovery from the Internet Archive and recommends the
newer Sudomemo archive instead. Its
[source](https://github.com/Flipnote-Collective/flipnote-fetcher/blob/master/flipnote_fetcher.py)
queries Wayback CDX for a prefix under
`jkz-dsidata.s3.amazonaws.com/kwz/<FSID>`, yielding archived KWZ resource names.
Its capture timestamps are web capture dates, not Nintendo creation/edit times.
Creator listings alone contain no original PPM filename proof.

The [Internet Archive](https://archive.org/) homepage was accessible only as a
JavaScript notice. A bounded metadata-only CDX query was attempted:

```text
https://web.archive.org/cdx/search/cdx?url=jkz-dsidata.s3.amazonaws.com/kwz/97849B20AA34FFBC&matchType=prefix&filter=original:.*kwz$&output=json&fl=original,timestamp&limit=5
```

It was inaccessible through the web tool; no successful CDX result is claimed.
No animation content was fetched. Searches for the two original names found
historical links but no independently verifiable PPM/KWZ pair. No adequate
multiple-sample paired metadata corpus was obtained in this work.

## Reproducible checks and open hypotheses

```sh
node --test test/formats.test.js
node --test test/mapping-build.test.js
node tools/build-mapping.js --input ./authorized-local-samples --output ./generated-data
```

The vector in `test/formats.test.js` checks the exact 17 supplied bytes, both
dates, original FSID and complete round trip. It verifies filename packing.
It does not identify a PPM counterpart or demonstrate Nintendo's migration rule.
Base32 tests cover 513 byte lengths, malformed alphabet/length/padding, and
the filename tests exercise independent creation and edit dates.

The local mapping report includes separately sourced PPM/KWZ metadata, exact
current-name pair comparisons, both timestamp-equality checks, and numeric
random-field observations. This provides a bounded, offline experiment for
future authorized samples. Synthetic tests validate offset handling and
collision behavior; they are not evidence about real Nintendo migrations.

Still unconfirmed: whether either random field encodes RTC ticks or Nintendo
seconds, which creation/edit field a particular migration selected, whether
equal timestamps are systematic, and whether migration identifiers depend on
metadata absent from URLs. No timestamp formula, prefix selection, or search
over possible timestamps has been introduced.

## Browser API research

Chromium MV3 does not provide general blocking webRequest to ordinary extensions:
[Chrome webRequest reference](https://developer.chrome.com/docs/extensions/reference/api/webRequest).
Static redirects use [DNR](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest).
Real Edge testing rejected the full exact-movie regex with
`memoryLimitExceeded`; nine smaller profile rules passed native validation.
Movie interception therefore uses a validated main-frame navigation observer
and packaged page. Original network navigation is not synchronously blocked.

[MDN background documentation](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background)
distinguishes Chromium service workers from Firefox event pages; the build
generates separate MV3 manifests. The Firefox package declares its add-on ID
and `data_collection_permissions.required: ['none']` following
[Mozilla's manifest documentation](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/browser_specific_settings).
Native browser checks are recorded in [validation.md](validation.md).

## Conclusion

Known full KWZ metadata can be encoded exactly offline. A general conversion
from an old Hatena URL alone was **not established**, and this work does not
prove mathematical impossibility. Missing verified inputs are the prefix and
the two filename timestamps, plus evidence tying that particular PPM revision
to the archived current movie. Trusted exact mappings work; creator identity
alone, ancestor names, guessed dates and unsupported endpoints do not meet that
standard. The supplied mapping database is intentionally empty.
