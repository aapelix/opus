#!/usr/bin/env python3
"""Public-domain Finnish books from Project Gutenberg -> sentences, in the same JSONL shape as sentences.py.

  gutenberg.py fetch                 download every Finnish book (cached in raw/gutenberg/)
  gutenberg.py extract [out.jsonl]   raw/gutenberg/* -> sentences_gutenberg.jsonl
  gutenberg.py sample [n]            print n random sentences of each kind
  gutenberg.py years [out.txt]       raw/gutenberg/* -> sana/text/books.txt, the year each book was printed

Kivi: Seitsemän veljestä (1870), kind "kivi". Lönnrot: Suomen Kansan Sanalaskuja (1842), kind "sananlasku".
Every other Finnish text whose authors and translators all died over 70 years ago: kind "kirja".
Spelling is left as printed: `sana harvest` modernises it, because that needs the word-form index.
"""
import csv
import datetime
import json
import random
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sentences import get, split_sentences

RAW = Path("raw/gutenberg")
CATALOG = "https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv"
MIRROR = "https://gutenberg.pglaf.org"  # Gutenberg asks bulk downloads to use a mirror
KIVI, SANANLASKU = 11940, 65851
SOURCE = {
    KIVI: "Aleksis Kivi: Seitsemän veljestä (1870)",
    SANANLASKU: "Elias Lönnrot: Suomen Kansan Sanalaskuja (1842)",
}
START = {KIVI: "ENSIMMÄINEN LUKU"}
NAMELESS = {"Anonymous", "Various", "Unknown"}
YEAR = re.compile(r"\b1[89]\d\d\b")
WHEN = re.compile(r"\b(v|vuo\w+|vv)\b\.? ?1[89]", re.IGNORECASE)
YEAR_END = re.compile(r"\b1[89]\d\d[.,;:)\]]*$")
FIRST = re.compile(r"ensi(mmäisen|n)? ?kerran|ensimmäinen painos|1\. ?painos", re.IGNORECASE)
# a line of when the original of a translation came out, its author lived or the story happens
ORIGINAL = re.compile(r"\d\d ?-+ ?\d|alkuper|alkukiel|ilmesty|englannink|ruotsink|saksank|ranskank|teoksesta|synt|kuol|copyright", re.IGNORECASE)
SPEAKER = re.compile(r"^(?![IVXLC]+\.)([A-ZÅÄÖ][A-ZÅÄÖ-]+(?: [A-ZÅÄÖ-]+)?)(?: \([^)]*\))?[.:]\s+")


def catalog():
    """Gutenberg's catalog, downloaded once."""
    RAW.mkdir(parents=True, exist_ok=True)
    out = RAW / "catalog.csv"
    if not out.exists():
        out.write_bytes(get(CATALOG, "text/csv"))
    with open(out, encoding="utf8", newline="") as f:
        return list(csv.DictReader(f))


def free(authors, year):
    """free tells if everyone in a catalog Authors field died before year - 70, so the book is free in Finland too."""
    for p in filter(None, authors.split("; ")):
        p = re.sub(r"\s*\[[^]]*\]$", "", p)
        m = re.search(r"-(\d+)\??( BCE)?$", p)
        if m:
            if not m[2] and int(m[1]) >= year - 70:
                return False
        elif p.split(",")[0] not in NAMELESS:
            return False
    return True


def source(row):
    """'Juhani Aho: Rautatie' from a catalog row: first author by name, title without subtitle."""
    title = row["Title"].splitlines()[0].split(": ")[0].strip()
    for p in row["Authors"].split("; "):
        if p.endswith("]") or p.split(",")[0] in NAMELESS:
            continue
        last, first, *_ = [*p.split(", "), ""]
        if first and not first[0].isdigit():
            last = f"{first} {last}"
        return f"{last}: {title}"
    return title


def books():
    """Every Finnish text that is free to use, as {number: source}."""
    year = datetime.date.today().year
    out = {}
    for row in catalog():
        if row["Type"] == "Text" and row["Language"] == "fi" and free(row["Authors"], year):
            out[int(row["Text#"])] = source(row)
    return out | SOURCE


def fetch():
    for n in books():
        out = RAW / f"{n}.txt"
        if out.exists():
            continue
        t = get(f"{MIRROR}/cache/epub/{n}/pg{n}.txt", "text/plain")
        if t is None:
            print(n, "missing", flush=True)
            continue
        out.write_bytes(t)
        print(out, len(t), "bytes", flush=True)
        time.sleep(1)


def body(n):
    """The book without Gutenberg's header and licence."""
    t = (RAW / f"{n}.txt").read_text(encoding="utf-8-sig", errors="replace").replace("\r\n", "\n")
    parts = re.split(r"^\*\*\* ?(?:START|END) OF .*$", t, flags=re.MULTILINE)
    return parts[1] if len(parts) > 2 else t


def printed(n):
    """The year on the title page: of the first edition if it is told, else of this one."""
    text = re.split(r"^\*\*\* ?START OF .*$", (RAW / f"{n}.txt").read_text(encoding="utf-8-sig", errors="replace"), flags=re.MULTILINE)[-1]
    lines = [l for l in map(str.strip, text.splitlines()) if l][:45]
    lines = [l for l in lines if YEAR.search(l) and not ORIGINAL.search(l)]
    first = [l for l in lines if FIRST.search(l)]
    for l in first + [l for l in lines if len(l) < 75 and YEAR_END.search(l) and not WHEN.search(l)]:
        y = int(YEAR.findall(l)[0 if l in first else -1])
        if 1800 <= y <= 1965:
            return y
    return None


def alive(authors, year):
    """alive tells if whoever wrote the Finnish of a book, by a catalog Authors field, was grown up and not long dead then."""
    people = authors.split("; ")
    lives = [m for p in [p for p in people if "[Translator]" in p] or people if (m := re.search(r"(\d{4})\??-(\d{4})", p))]
    return not lives or any(int(m[1]) + 17 <= year <= int(m[2]) + 2 for m in lives)


def years(out="../../sana/text/books.txt"):
    """A year when the writer was not alive is that of a reprint, or of something else."""
    found = {int(r["Text#"]): (r["Authors"], printed(r["Text#"])) for r in catalog() if (RAW / f"{r['Text#']}.txt").exists()}
    good = {n: y for n, (who, y) in found.items() if y and n not in SOURCE and alive(who, y)}
    Path(out).write_text("".join(f"{n} {y}\n" for n, y in sorted(good.items())))


def record(n, kind, src, text, who=None):
    return {"text": text, "source": src + (f", {who}" if who else ""), "url": f"https://www.gutenberg.org/ebooks/{n}",
            "kind": kind, "chair": False}


def proverbs():
    """Every indented block after the preface is one proverb; numbers at line ends count proverbs."""
    text = body(SANANLASKU).rsplit("Suomen Kansan Sanalaskuja.", 1)[1]
    for block in re.split(r"\n\s*\n", text):
        lines = [re.sub(r"\s{2,}\d+$", "", l.rstrip()) for l in block.strip("\n").split("\n")]
        if not all(l.startswith("    ") for l in lines):
            continue
        p = re.sub(r"\s+", " ", " ".join(l.strip() for l in lines)).replace("--", "–")
        if 3 <= len(p.split()) <= 30 and p.count('"') % 2 == 0:
            yield record(SANANLASKU, "sananlasku", SOURCE[SANANLASKU], p)


def verse(block):
    """verse tells poems and songs from prose: they are indented, or every line is short."""
    lines = block.strip("\n").split("\n")
    return lines[0].startswith("   ") or len(lines) > 1 and max(len(l.rstrip()) for l in lines) < 55


def prose(n, kind, src):
    """Sentences of a book's prose; a line in a play starting 'JUHANI.' or 'JUHANI (huutaen):' names its speaker."""
    text = body(n)
    if n in START:
        text = text.split(START[n], 1)[1]
    for block in re.split(r"\n\s*\n", text.replace("_", "")):
        if verse(block):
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
            if s.count("»") % 2 or s.count("(") != s.count(")") or re.search(r"\d|\[|<|=|\b(?![IVXLCDM]+\b)[A-ZÅÄÖ]{3,}\b", s):
                continue
            yield record(n, kind, src, s, who)


def records():
    yield from prose(KIVI, "kivi", SOURCE[KIVI])
    yield from proverbs()
    for n, src in books().items():
        if n not in SOURCE and (RAW / f"{n}.txt").exists():
            yield from prose(n, "kirja", src)


def everything():
    seen = set()
    for rec in records():
        if rec["text"].lower() not in seen:
            seen.add(rec["text"].lower())
            yield rec


if __name__ == "__main__":
    cmd, *a = sys.argv[1:] or ["extract"]
    if cmd == "fetch":
        fetch()
    elif cmd == "years":
        years(*a)
    elif cmd == "extract":
        recs = list(everything())
        with open(a[0] if a else "sentences_gutenberg.jsonl", "w", encoding="utf8") as f:
            for r in recs:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        print({k: sum(r["kind"] == k for r in recs) for k in ("kivi", "sananlasku", "kirja")})
    elif cmd == "sample":
        recs = list(everything())
        for k in ("kivi", "sananlasku", "kirja"):
            some = [r for r in recs if r["kind"] == k]
            for r in random.sample(some, min(len(some), int(a[0]) if a else 10)):
                print(f"[{k}] {r['text']}  — {r['source']}")
