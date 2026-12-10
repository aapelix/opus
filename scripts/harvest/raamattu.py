#!/usr/bin/env python3
"""Sananlaskujen kirja of the 1776 Finnish Bible (public domain) -> sentences, like gutenberg.py.

  raamattu.py fetch                 download the book from Finnish Wikisource (cached in raw/raamattu/)
  raamattu.py extract [out.jsonl]   -> sentences_raamattu.jsonl, kind "sananlasku"
  raamattu.py sample [n]            print n random proverbs

Wikisource's text is the 1776 translation with partly modernised spelling (v for w).
`sana-build harvest` modernises the rest, as it does for Lönnrot's proverbs.
"""
import json
import random
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

RAW = Path("raw/raamattu")
PAGE = "Raamattu 1776/Sananlaskujen kirja"
URL = "https://fi.wikisource.org/wiki/" + urllib.parse.quote(PAGE.replace(" ", "_"))
VERSE = re.compile(r"(\d+)\|(\d+)\|(?:[^|}]*\|)*?t=(.*?)(?:\}\}|$)", re.S)
# a verse opening with these goes on from the one before it
GOES_ON = {"niin", "mutta", "sillä", "että", "ja", "silloin", "ettet", "jotta", "vaan", "eikä", "kuin",
           "ettei", "jottei", "nimittäin", "kuitenkin"}


def fetch():
    RAW.mkdir(parents=True, exist_ok=True)
    out = RAW / "sananlaskut.wiki"
    if not out.exists():
        raw = "https://fi.wikisource.org/w/index.php?" + urllib.parse.urlencode({"title": PAGE, "action": "raw"})
        req = urllib.request.Request(raw, headers={"User-Agent": "sana-harvest/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            out.write_bytes(r.read())
    print(out, out.stat().st_size, "bytes")


def clean(t):
    t = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", t)  # links
    t = re.sub(r"'{2,}|<[^>]+>", "", t)  # bold, italics, tags
    return re.sub(r"\s+", " ", t).strip()


def proverbs():
    """Each verse that is a saying of its own, 4 to 35 words: the speeches of chapters 1-9 run over
    many verses, and a verse ending in a comma or opening with "niin" or "mutta" is part of one."""
    text = (RAW / "sananlaskut.wiki").read_text(encoding="utf-8")
    for chunk in text.split("{{jae|")[1:]:
        m = VERSE.match(chunk)
        if not m:
            continue
        ch, v, t = m.group(1), m.group(2), clean(m.group(3))
        if not t or not 4 <= len(t.split()) <= 35 or t[-1] in ",-–" or "{" in t:
            continue
        if t.split()[0].strip(",:;!").lower() in GOES_ON:
            continue
        t = t[0].upper() + t[1:]
        t = re.sub(r"[;:]$", ".", t)
        if t[-1] not in ".!?":
            t += "."
        yield {"text": t, "source": f"Raamattu 1776: Sananlaskujen kirja {ch}:{v}", "url": URL,
               "kind": "sananlasku", "chair": False}


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or ["extract"]
    if cmd == "fetch":
        fetch()
    elif cmd == "extract":
        recs = list(proverbs())
        with open(a[0] if a else "sentences_raamattu.jsonl", "w", encoding="utf8") as f:
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print(len(recs), "proverbs")
    elif cmd == "sample":
        for r in random.sample(list(proverbs()), int(a[0]) if a else 10):
            print(f"{r['text']}  — {r['source']}")
