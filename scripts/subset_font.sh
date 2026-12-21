#!/bin/sh
# Makes the web font from the full one: Latin only, weight axis kept. Needs fonttools and brotli.
set -e
cd "$(dirname "$0")"
pyftsubset fonts/KatagamiSans.ttf \
    --unicodes="U+0000-00FF,U+0100-017F,U+0218-021B,U+02BC,U+02C6,U+02DA,U+02DC,U+1E9E,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+2212,U+2215,U+FF0B" \
    --layout-features='kern,liga,calt,tnum,case,ccmp,locl,mark,mkmk' \
    --flavor=woff2 --output-file=../internal/web/assets/font/KatagamiSans.woff2
