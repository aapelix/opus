#!/usr/bin/env python3
"""Example sentences from Finnish Wikipedia (CC BY-SA 4.0), through the same filters as the other sources.

  wikipedia.py extract <fiwiki-latest-pages-articles.xml.bz2> [sentences_wikipedia.jsonl]
  wikipedia.py try <page.wiki> [Title]      show what one page yields
No LLM, no machine translation: markup is stripped with regexes, sentences are cut and filtered
with the rules in sentences.py.
"""
import bz2
import hashlib
import html
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sentences import INVIS, reject, split_sentences

PER_ARTICLE = 20
NOT_PROSE = tuple("=*#:;|!{}[<")
HIDDEN = r"gallery|math|timeline|imagemap|source|syntaxhighlight|code|pre|score|mapframe|poem|ref|references"


def link(m):
    target, _, shown = m.group(1).partition("|")
    if ":" in target:
        return ""
    return shown or target.split("#")[0]


def plain(t):
    """Wikitext -> plain prose lines. Anything that is not running text is removed, not repaired."""
    t = re.sub(r"<!--.*?-->", "", t, flags=re.DOTALL)
    t = re.sub(r"<ref[^>]*/>", "", t)
    t = re.sub(rf"<({HIDDEN})\b[^>]*>.*?</\1>", "", t, flags=re.DOTALL | re.IGNORECASE)
    prev = None
    while prev != t:  # innermost first: templates, tables, links all nest
        prev = t
        t = re.sub(r"\{\{[^{}]*\}\}", "", t)
        t = re.sub(r"\{\|(?:(?!\{\|).)*?\|\}", "", t, flags=re.DOTALL)
        t = re.sub(r"\[\[([^\[\]]*)\]\]", link, t)
    t = re.sub(r"\[https?://[^\s\]]+\s+([^\]]*)\]", r"\1", t)  # [url text] -> text
    t = re.sub(r"\[https?://[^\]]*\]", "", t)
    t = re.sub(r"'{2,}", "", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t).replace("\xa0", " ").translate(INVIS)
    prev = None
    while prev != t:
        prev = t
        t = re.sub(r"\s*\([^()]*\)", "", t)
    out = []
    for line in t.split("\n"):
        line = re.sub(r"\s+", " ", line).strip()
        line = re.sub(r"\s+([,.;:!?])", r"\1", line)
        if len(line) >= 60 and not line.startswith(NOT_PROSE):
            out.append(line)
    return out


def usable_page(title, text):
    head = text[:200].lstrip().lower()
    if ":" in title or head.startswith(("#ohjaus", "#redirect")):
        return False
    return "täsmennyssivu" not in text[:3000].lower()


def article(title, text, seen, why=None):
    if not usable_page(title, text):
        return []
    url = "https://fi.wikipedia.org/wiki/" + quote(title.replace(" ", "_"))
    out = []
    for para in plain(text):
        for s in split_sentences(para):
            r = reject(s)
            if r:
                if why is not None:
                    why[r] += 1
                continue
            h = hashlib.blake2b(s.lower().encode(), digest_size=8).digest()  # a set of hashes, not of strings
            if h in seen:
                continue
            seen.add(h)
            out.append({"text": s, "source": f"Wikipedia: {title}", "url": url, "kind": "wikipedia", "chair": False})
            if len(out) >= PER_ARTICLE:
                return out
    return out


def pages(dump):
    for _, el in ET.iterparse(bz2.open(dump), events=("end",)):
        if el.tag.endswith("}page"):
            title = el.findtext("{*}title") or ""
            rev = el.find("{*}revision/{*}text")
            if rev is not None and rev.text:
                yield title, rev.text
            el.clear()


def main():
    cmd, *a = sys.argv[1:]
    if cmd == "extract":
        out = a[1] if len(a) > 1 else "sentences_wikipedia.jsonl"
        seen, n, kept = set(), 0, 0
        with open(out, "w", encoding="utf8") as f:
            for title, text in pages(a[0]):
                n += 1
                for rec in article(title, text, seen):
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    kept += 1
                if n % 50000 == 0:
                    print(n, "pages,", kept, "sentences", file=sys.stderr, flush=True)
        print(n, "pages,", kept, "sentences")
    elif cmd == "try":
        why = Counter()
        got = article(a[1] if len(a) > 1 else "Koe", Path(a[0]).read_text(encoding="utf8"), set(), why)
        print(len(got), "kept; rejected:", dict(why))
        for r in got:
            print(r["text"])


if __name__ == "__main__":
    main()
