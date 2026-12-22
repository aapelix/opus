#!/usr/bin/env python3
"""Add a new harvest's examples to an old one, only where a word still has room.

  fill.py old.jsonl new.jsonl out.jsonl

For when the old harvest's inputs are gone: every old line is kept as it was, and a new line
is added after them while its sense has fewer than `sana harvest` allows (8 under a sense,
12 under no sense, 5 for a word without definitions). Tatoeba has room of its own: 2 under a
sense, shown after Kivi and the proverbs. Both files are sorted by lemma.
"""
import json
import sys
from itertools import groupby

PER_SENSE, PER_UNKNOWN, PER_UNDEFINED, EVERYDAY = 8, 12, 5, 2
BEFORE_EVERYDAY = ("Aleksis Kivi: Seitsemän", "Elias Lönnrot", "Raamattu 1776")


def lines(path):
    with open(path, encoding="utf8") as f:
        for raw in f:
            yield json.loads(raw)["lemma"], raw


def grouped(path):
    return {k: [raw for _, raw in g] for k, g in groupby(lines(path), key=lambda x: x[0])}


def everyday(p):
    return p["source"].startswith("Tatoeba")


def fill(old, new):
    """fill returns the old lines of one lemma with the new ones that fit."""
    parsed = [json.loads(r) for r in old + new]
    defined = any(p.get("sense") for p in parsed)
    count, texts = {}, set()
    for p in parsed[:len(old)]:
        key = everyday(p), p.get("sense", "")
        count[key] = count.get(key, 0) + 1
        texts.add(p["text"].replace("**", ""))
    out, daily = list(old), []
    for raw, p in zip(new, parsed[len(old):]):
        key, text = (everyday(p), p.get("sense", "")), p["text"].replace("**", "")
        limit = EVERYDAY if key[0] else PER_SENSE if key[1] else PER_UNKNOWN if defined else PER_UNDEFINED
        if text in texts or count.get(key, 0) >= limit:
            continue
        count[key] = count.get(key, 0) + 1
        texts.add(text)
        (daily if key[0] else out).append(raw)
    at = next((i for i, p in enumerate(parsed[:len(old)]) if not p["source"].startswith(BEFORE_EVERYDAY)), len(old))
    return out[:at] + daily + out[at:]


if __name__ == "__main__":
    old, new = grouped(sys.argv[1]), grouped(sys.argv[2])
    added = 0
    with open(sys.argv[3], "w", encoding="utf8") as f:
        for lemma in sorted(old.keys() | new.keys()):
            got = fill(old.get(lemma, []), new.get(lemma, []))
            added += len(got) - len(old.get(lemma, []))
            f.writelines(got)
    print(added, "lines added")
