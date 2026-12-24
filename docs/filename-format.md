# Identifier and filename formats

All byte encoders operate on `Uint8Array`; shared code is independent of browser
APIs. Public functions throw on invalid encodings, except predicates and
`kwzFsidToPpmFsid`, which return false/null. Input hex is case-insensitive; output
hex is uppercase and preserves leading zeroes.

## DSi FSIDs

Normal shape: `[0159][0-9A-F]{6}0[0-9A-F]{8}`. The first nibble identifies Japanese
version 1 / Japanese version 2 / Americas / Europe and Oceania, respectively.
The eight documented event/developer exceptions are listed in `src/fsid.js`.
The older wiki regex alone is too broad; the reference library includes the
zero constant and these exceptions.

Reverse the eight original bytes and prepend one of `00`, `10`, `12`, `14`.
Candidates are nine bytes / 18 unformatted hex digits. Formatted KWZ FSIDs use
`xxxx-xxxx-xxxx-xxxxxx`. The tenth padding byte used in KFH author records is not
part of the filename's identifier.

Example: `59ADAD5031D1C0DF` yields `00DFC0D13150ADAD59`,
`10DFC0D13150ADAD59`, `12DFC0D13150ADAD59`, `14DFC0D13150ADAD59`.
An observed KFH current author establishes the prefix for that record; no
general console-wide prefix rule is assumed.

Reference: [flipnote.js FSID conversion](https://github.com/jaames/flipnote.js/blob/master/src/parsers/flipnoteStudioId/common.ts)
and [PPM validation](https://github.com/jaames/flipnote.js/blob/master/src/parsers/flipnoteStudioId/ppm.ts).

## Original PPM filenames

Names have 24 characters, excluding `.ppm`:

| String indexes (zero based, end exclusive) | Width | Field |
| --- | --- | --- |
| `[0,6)` | 6 | MAC suffix, hexadecimal |
| `[6,7)` | 1 | `_` |
| `[7,12)` | 5 | random1, hexadecimal |
| `[12,20)` | 8 | random2, hexadecimal |
| `[20,21)` | 1 | `_` |
| `[21,24)` | 3 | Decimal edit count |

`00714A_09CEDA85F2B13_001` parses as `00714A`, `09CED`, `A85F2B13`, `1`.
`CDD5C8_095D7C7D0E8C0_007` parses as `CDD5C8`, `095D7`, `C7D0E8C0`, `7`.
`F78DA8_14768882B56B8_030` parses as `F78DA8`, `14768`, `882B56B8`, `30`.

The 18-byte packed metadata representation stores three MAC bytes, 13 ASCII
hex characters, and a uint16 little-endian edit count. This implementation
rejects counts beyond the three-digit Hatena representation.

Filesystem names replace the first character with a checksum in
`0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ`. `toLocalPpmFilename` applies the
documented algorithm. A hexadecimal checksum can look like an original MAC
nibble: shape alone cannot distinguish the two forms or restore the original.
The local parser is therefore a separate shape predicate. Never substitute
the FSID's MAC suffix; repaired consoles can have a different current MAC.

Reference: [FSIDs and Filenames](https://github.com/Flipnote-Collective/flipnote-studio-docs/wiki/FSIDs-and-Filenames).

The `random1`/`random2` names above preserve the older parser interface. The full
`[7,20)` field behaves as one 52-bit tick count in three creator-supplied pairs.
`ppmFilenameToNintendoTimestamp` computes `floor(ticks * 64 / 33514000)` with
BigInt, avoiding precision loss in the intermediate product. The divisor is
the SDK `HW_SYSTEM_CLOCK`, not the physical ARM7 clock `33513982`.
`predictDsiLibraryFilename` adds the decimal edit count to obtain the second
timestamp, with an explicit caller-supplied prefix. Only revisions 000/001 from
one European creator have independent expected outputs here. See
[the paired evidence](research.md#creator-supplied-pairs-and-the-tick-formula).

## Nintendo Base32 and KWZ filenames

Alphabet: `cwmfjordvegbalksnthpyxquiz012345`. Most-significant bits are encoded
first in groups of five. The final group is zero-filled, without `=` characters.
Decoder accepts only canonical unused zero bits and lengths whose remainder
modulo eight is 0, 2, 4, 5 or 7. Empty byte arrays round-trip as empty strings.

| Byte offset | Size | Meaning |
| --- | --- | --- |
| `0x00` | 9 | KWZ author identifier |
| `0x09` | 4 | Creation timestamp, uint32 LE |
| `0x0D` | 4 | Edit timestamp, uint32 LE |

All 17 bytes are encoded together, producing exactly 28 characters. Fields
cannot be independently Base32-encoded and concatenated. `DataView` handles
the two little-endian integers. Dates must represent whole seconds between
Nintendo epoch `2000-01-01T00:00:00Z` and uint32 maximum timestamp; fractional
seconds and invalid/out-of-range dates are rejected rather than rounded.

The supplied vector `mbs2wyetgmq00qbern4ta0eydybc` decodes to:

```text
12 DF C0 D1 31 50 AD AD 59
69 34 3D 16
69 34 3D 16
```

Both dates are `2011-10-28T09:37:45Z`; the original FSID is
`59ADAD5031D1C0DF`. Its original PPM filename is unknown here. Equal encoded
dates are an observation about this vector, not a migration algorithm.

Reference: [KWZ filename implementation](https://github.com/jaames/flipnote.js/blob/master/src/parsers/filename/kwz.ts)
and [KWZ format](https://github.com/Flipnote-Collective/flipnote-studio-3d-docs/wiki/KWZ-Format).
