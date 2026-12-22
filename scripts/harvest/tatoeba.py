#!/usr/bin/env python3
"""Everyday sentences from Tatoeba (CC BY 2.0 FR), through the same filters as the other sources.

  tatoeba.py fetch                 download the Finnish sentences (cached in raw/tatoeba/)
  tatoeba.py extract [out.jsonl]   -> sentences_tatoeba.jsonl, kind "tatoeba"

Only sentences by native speakers are kept. The licence asks to name the author of each sentence.
"""
import bz2
import json
import sys
import tarfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sentences import get, reject

RAW = Path("raw/tatoeba")
EXPORTS = "https://downloads.tatoeba.org/exports/"
SENTENCES, LEVELS = "fin_sentences_detailed.tsv.bz2", "user_languages.tar.bz2"
NATIVE = "5"
LEAST = 4  # everyday sentences are short


def fetch():
    RAW.mkdir(parents=True, exist_ok=True)
    for path in ("per_language/fin/" + SENTENCES, LEVELS):
        out = RAW / path.split("/")[-1]
        if not out.exists():
            out.write_bytes(get(EXPORTS + path, "*/*"))
        print(out, out.stat().st_size, "bytes")


def natives():
    with tarfile.open(RAW / LEVELS) as t:
        rows = [line.decode().rstrip("\n").split("\t") for line in t.extractfile("user_languages.csv")]
    return {r[2] for r in rows if r[0] == "fin" and r[1] == NATIVE}


def records():
    native, seen = natives(), set()
    with bz2.open(RAW / SENTENCES, "rt", encoding="utf8") as f:
        for line in f:
            n, _, text, author, *_ = line.rstrip("\n").split("\t")
            if author not in native or text.lower() in seen or reject(text, LEAST):
                continue
            seen.add(text.lower())
            yield {"text": text, "source": f"Tatoeba: {author}", "url": f"https://tatoeba.org/fi/sentences/show/{n}",
                   "kind": "tatoeba", "chair": False}


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or ["extract"]
    if cmd == "fetch":
        fetch()
    elif cmd == "extract":
        recs = list(records())
        with open(a[0] if a else "sentences_tatoeba.jsonl", "w", encoding="utf8") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in recs)
        print(len(recs), "sentences")
