#!/usr/bin/env python3
"""Old, public-domain books from Project Gutenberg -> sentences, in the same JSONL shape as sentences.py.

  gutenberg.py fetch                 download the books (cached in raw/gutenberg/)
  gutenberg.py extract [out.jsonl]   raw/gutenberg/* -> sentences_gutenberg.jsonl
  gutenberg.py sample [n]            print n random sentences of each book

Kivi: Seitsemän veljestä (1870), kind "kivi". Lönnrot: Suomen Kansan Sanalaskuja (1842), kind "sananlasku".
Spelling is left as printed: `sana-build harvest` modernises it, because that needs the word-form index.
"""
import json
import random
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sentences import split_sentences

RAW = Path("raw/gutenberg")
BOOKS = {"kivi": 11940, "sananlasku": 65851}
SOURCE = {
    "kivi": "Aleksis Kivi: Seitsemän veljestä (1870)",
    "sananlasku": "Elias Lönnrot: Suomen Kansan Sanalaskuja (1842)",
}
SPEAKER = re.compile(r"^([A-ZÅÄÖ][A-ZÅÄÖ-]+(?: [A-ZÅÄÖ-]+)?)\.\s+")


def fetch():
    RAW.mkdir(parents=True, exist_ok=True)
    for kind, n in BOOKS.items():
        out = RAW / f"{kind}.txt"
        if not out.exists():
            with urllib.request.urlopen(f"https://www.gutenberg.org/cache/epub/{n}/pg{n}.txt", timeout=60) as r:
                out.write_bytes(r.read())
        print(out, out.stat().st_size, "bytes")


def body(kind):
    """The book without Gutenberg's header and licence."""
    t = (RAW / f"{kind}.txt").read_text(encoding="utf-8-sig").replace("\r\n", "\n")
    return re.split(r"^\*\*\* (?:START|END) OF .*$", t, flags=re.MULTILINE)[1]


def record(kind, text, who=None):
    src = SOURCE[kind] + (f", {who}" if who else "")
    return {"text": text, "source": src, "url": f"https://www.gutenberg.org/ebooks/{BOOKS[kind]}", "kind": kind,
            "chair": False}


def proverbs():
    """Every indented block after the preface is one proverb; numbers at line ends count proverbs."""
    text = body("sananlasku").rsplit("Suomen Kansan Sanalaskuja.", 1)[1]
    for block in re.split(r"\n\s*\n", text):
        lines = [re.sub(r"\s{2,}\d+$", "", l.rstrip()) for l in block.strip("\n").split("\n")]
        if not all(l.startswith("    ") for l in lines):
            continue
        p = re.sub(r"\s+", " ", " ".join(l.strip() for l in lines)).replace("--", "–")
        if 3 <= len(p.split()) <= 30 and p.count('"') % 2 == 0:
            yield record("sananlasku", p)


def kivi():
    text = body("kivi").split("ENSIMMÄINEN LUKU", 1)[1].replace("_", "")
    for block in re.split(r"\n\s*\n", text):
        if block.strip("\n").startswith("   "):  # songs and poems
            continue
        p = re.sub(r"\s+", " ", block).strip()
        m = SPEAKER.match(p)
        who = m.group(1).title() if m else None
        p = p[m.end():] if m else p
        # "pahnoilla.--Mutta": a dash after a full stop starts a new sentence
        p = re.sub(r"([.!?])--", r"\1 ", p).replace("--", " – ")
        for s in split_sentences(p):
            s = s.strip()
            if not 4 <= len(s.split()) <= 28 or not s[0].isupper() or s[-1] not in ".!?":
                continue
            if s.count("»") % 2 or s.count("(") != s.count(")") or re.search(r"\d|\[", s):
                continue
            yield record("kivi", s, who)


def everything():
    seen = set()
    for rec in (*kivi(), *proverbs()):
        if rec["text"].lower() not in seen:
            seen.add(rec["text"].lower())
            yield rec


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or ["extract"]
    if cmd == "fetch":
        fetch()
    elif cmd == "extract":
        recs = list(everything())
        with open(a[0] if a else "sentences_gutenberg.jsonl", "w", encoding="utf8") as f:
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print({k: sum(r["kind"] == k for r in recs) for k in BOOKS})
    elif cmd == "sample":
        for k in BOOKS:
            for r in random.sample([r for r in everything() if r["kind"] == k], int(a[0]) if a else 10):
                print(f"[{k}] {r['text']}  — {r['source']}")
