#!/bin/sh
# Makes the web fonts from the full one: Latin only, with the weights the site
# uses. Most pages need only the first, and browsers get the second for rare
# letters. MOST and RARE are in sana/web/css/site.css too. Needs fonttools and brotli.
set -e
cd "$(dirname "$0")"
MOST="U+0020-007E,U+00A0,U+00AB,U+00B0,U+00B4,U+00B7,U+00BB,U+00BD,U+00C4-00C5,U+00D6-00D7,U+00E0-00E2,U+00E4-00E9,U+00EC-00ED,U+00F0,U+00F2-00F3,U+00F5-00F6,U+00FA,U+00FC-00FE,U+0101,U+0103,U+0111,U+0113,U+0115,U+012B,U+013A,U+0144,U+014B,U+014D,U+014F,U+0155,U+015B,U+0160-0161,U+016B,U+016D,U+017A,U+017D-017E,U+2009-200A,U+2010-2011,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2060,U+20AC,U+2190-2193,U+2212"
RARE="U+00A1-00AA,U+00AC-00AF,U+00B1-00B3,U+00B5-00B6,U+00B8-00BA,U+00BC,U+00BE-00C3,U+00C6-00D5,U+00D8-00DF,U+00E3,U+00EA-00EB,U+00EE-00EF,U+00F1,U+00F4,U+00F7-00F9,U+00FB,U+00FF-0100,U+0102,U+0104-0110,U+0112,U+0114,U+0116-012A,U+012C-0139,U+013B-0143,U+0145-014A,U+014C,U+014E,U+0150-0154,U+0156-015A,U+015C-015F,U+0162-016A,U+016C,U+016E-0179,U+017B-017C,U+017F,U+0218-021B,U+02BC,U+02C6,U+02DA,U+02DC,U+1E9E,U+2000-2008,U+200B-200F,U+2012,U+2015-2017,U+201B,U+201F-2021,U+2023-2025,U+2027-205F,U+2061-206F,U+2122,U+2194-2199,U+2215,U+FF0B"
TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT
subset() {
    pyftsubset "$@" --layout-features='kern,liga,calt,tnum,case,ccmp,locl,mark,mkmk'
}
subset fonts/KatagamiSans.ttf --unicodes="$MOST,$RARE" --output-file="$TMP/all.ttf"
fonttools varLib.instancer "$TMP/all.ttf" wght=400:700 -o "$TMP/latin.ttf"
subset "$TMP/latin.ttf" --unicodes="$MOST" --flavor=woff2 --output-file=../sana/web/font/KatagamiSans.woff2
subset "$TMP/latin.ttf" --unicodes="$RARE" --flavor=woff2 --output-file=../sana/web/font/KatagamiSansRare.woff2
