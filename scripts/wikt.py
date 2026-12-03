#!/usr/bin/env python3
"""fi.wiktionary dump -> JSONL, one record per (word, part of speech) of the Finnish section.

  wikt.py extract <dump.xml.bz2> <out.jsonl>   write the records
  wikt.py stats   <dump.xml.bz2>               label / template vocabulary (what markers exist?)
  wikt.py page    <page.wiki> [title]          parse one saved page and print it (for testing)
"""
import bz2
import json
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

POS = {
    "Substantiivi": "subst", "Erisnimi": "subst", "Adjektiivi": "adj", "Verbi": "verb", "Adverbi": "adv",
    "Pronomini": "pron", "Numeraali": "num", "Interjektio": "interj", "Prepositio": "prep",
    "Postpositio": "postp", "Konjunktio": "conj", "Lyhenne": "abbr", "Partikkeli": "part",
}
# sub-headings whose links we keep
RELATED = {
    "Liittyvät sanat": "related", "Johdokset": "derived", "Yhdyssanat": "compounds", "Yläkäsitteet": "hypernyms",
    "Alakäsitteet": "hyponyms", "Vieruskäsitteet": "coordinate", "Vastakohdat": "antonyms",
    "Synonyymit": "synonyms", "Sanaliitot": "collocations",
}

HEAD = re.compile(r"^(={2,6})\s*(.+?)\s*\1\s*$")
TPL = re.compile(r"\{\{[^{}]*\}\}")
LINK = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]")
BOLD = re.compile(r"'''([^']+?)'''")
SOURCE = re.compile(r"\s*\(([^()]*\d{4}[^()]*)\)\s*$")
LEAD_TPL = re.compile(r"\s*\{\{([^{}]*)\}\}")
LEAD_PAREN = re.compile(r"\s*\(''([^']+)''\)")

stats_labels = Counter()
stats_dropped = Counter()
stats_samples = defaultdict(list)


def clean(s: str, keep_bold=False) -> str:
    while TPL.search(s):
        s = TPL.sub("", s)
    s = LINK.sub(r"\1", s)
    s = BOLD.sub(r"**\1**" if keep_bold else r"\1", s)
    s = s.replace("''", "")
    s = re.sub(r"<ref[^>]*>.*?</ref>|<[^>]+>", "", s)
    return re.sub(r"\s+", " ", s).strip()


def links(s: str):
    return [m.strip() for m in LINK.findall(s) if m.strip()]


def finnish_section(text: str):
    m = re.search(r"^==\s*Suomi\s*==\s*$", text, re.MULTILINE)
    if not m:
        return None
    rest = text[m.end():]
    n = re.search(r"^==[^=].*$", rest, re.MULTILINE)
    return rest[: n.start()] if n else rest


def kotus_type(tpl: str):
    """{{fi-subs|10}}, {{fi-verbi|70}}, {{fi-adj|kuum|a|10e}}: the first numeric argument."""
    for a in tpl.strip("{}").split("|")[1:]:
        m = re.match(r"\d+", a.strip())
        if m:
            return int(m.group())
    return None


FORM_PREFIX = ("taivm", "fi-v-taivm", "v-taivm", "indpron-taivm", "ind.")
FORM_EXACT = {"taivutusmuoto", "rinnakkaismuoto"}


def split_labels(raw: str):
    """Returns (labels, rest, targs): targs maps template name -> its arguments (the base word of derivations)."""
    labels, targs = [], {}
    while True:
        m = LEAD_TPL.match(raw)
        if m:
            parts = m.group(1).split("|")
            if parts[0] == "yhteys":
                labels += [p for p in parts[1:] if p and "=" not in p]
            else:
                labels.append(parts[0])
                targs[parts[0]] = [p for p in parts[1:] if p and "=" not in p]
            raw = raw[m.end():]
            continue
        m = LEAD_PAREN.match(raw)
        if m:
            labels += [x.strip() for x in m.group(1).split(",") if x.strip()]
            raw = raw[m.end():]
            continue
        return labels, raw, targs


def parse_page(title: str, text: str):
    sec = finnish_section(text)
    if sec is None:
        return []
    entries, cur, sub, kohta = [], None, None, None
    for line in sec.splitlines():
        h = HEAD.match(line)
        if h:
            level, name = len(h.group(1)), h.group(2)
            if level == 3:
                if name.startswith("Etymologia"):
                    cur = None
                    continue
                cur = {"word": title, "pos": POS.get(name, name.lower()), "type": None, "senses": [],
                       "related": {}, "idioms": [], "en": {}}
                entries.append(cur)
                sub = None
            else:
                sub = name
            continue
        if cur is None:
            continue
        s = line.strip()
        if not s:
            continue

        if sub is None:
            if s.startswith("{{fi-") and cur["type"] is None:
                cur["type"] = kotus_type(s)
            m = re.match(r"^(#+)([:*]?)\s*(.*)$", s)
            if not m or m.group(1) not in ("#", "##"):
                continue
            hashes, kind, raw = m.groups()
            if kind == "":  # a definition
                labels, rest, targs = split_labels(raw)
                text_ = clean(rest)
                for l in labels:
                    stats_labels[l] += 1
                    if len(stats_samples[l]) < 4:
                        stats_samples[l].append(raw[:140])
                is_form = any(l.startswith(FORM_PREFIX) or l in FORM_EXACT for l in labels)
                if not text_ and not targs:
                    stats_dropped[raw[:40]] += 1
                    continue
                sense = {"text": text_, "labels": labels, "sub": len(hashes) > 1, "examples": [],
                         "kind": "form" if is_form else "def"}
                if targs:
                    sense["tpl"] = targs
                cur["senses"].append(sense)
            elif cur["senses"]:  # "#:" example or "#*" quotation, belongs to the last definition
                src = None
                ms = SOURCE.search(raw)
                if ms:
                    src, raw = ms.group(1).strip(), raw[: ms.start()]
                ex = clean(raw, keep_bold=True)
                if ex:
                    cur["senses"][-1]["examples"].append({"text": ex, "source": src, "quote": kind == "*"})
            continue

        if sub == "Käännökset":
            m = re.match(r"\{\{kohta\|(\d+)\|", s)
            if m:
                kohta = int(m.group(1))
            elif kohta and s.startswith("*englanti"):
                ws = re.findall(r"\[\[([^\]|]+)", s) + re.findall(r"\{\{käännös\|en\|([^|}]+)", s)
                if ws:
                    cur["en"].setdefault(str(kohta), []).extend(ws)
        elif sub in RELATED:
            ws = links(s)
            m = re.match(r"\{\{johdokset\|[^|]*\|[^|]*\|(.*)\}\}", s)
            if m:
                ws = [w for w in m.group(1).split("|") if w]
            cur["related"].setdefault(RELATED[sub], []).extend(ws)
        elif sub == "Idiomit" and s.startswith("*"):
            body = s.lstrip("* ").strip()
            phrase, _, gloss = body.partition("''' - ") if "''' - " in body else body.partition("'' - ")
            phrase = clean(phrase)
            if phrase:
                cur["idioms"].append({"phrase": phrase, "gloss": clean(gloss)})
    # attach English translations (kohta N = Nth top-level sense) and drop empty entries
    for e in entries:
        top = [i for i, sn in enumerate(e["senses"]) if not sn["sub"]]
        for n, ws in e.pop("en").items():
            k = int(n) - 1
            if 0 <= k < len(top):
                e["senses"][top[k]]["en"] = ws
        e["related"] = {k: v for k, v in e["related"].items() if v}
    return [e for e in entries if e["senses"]]


def pages(dump):
    for _, el in ET.iterparse(bz2.open(dump), events=("end",)):
        if el.tag.endswith("}page"):
            title = el.findtext("{*}title") or ""
            rev = el.find("{*}revision/{*}text")
            if ":" not in title and rev is not None and rev.text:
                yield title, rev.text
            el.clear()


def main():
    cmd, *a = sys.argv[1:]
    if cmd == "page":
        out = parse_page(a[1] if len(a) > 1 else "x", open(a[0], encoding="utf8").read())
        print(json.dumps(out, ensure_ascii=False, indent=2))
    elif cmd == "extract":
        n = 0
        with open(a[1], "w", encoding="utf8") as f:
            for title, text in pages(a[0]):
                for e in parse_page(title, text):
                    f.write(json.dumps(e, ensure_ascii=False) + "\n")
                    n += 1
        print(f"{n} entries written")
    elif cmd == "stats":
        ex = Counter()
        for title, text in pages(a[0]):
            for e in parse_page(title, text):
                ex["entries"] += 1
                for s in e["senses"]:
                    ex["senses"] += 1
                    ex["with_example"] += bool(s["examples"])
                    ex["with_label"] += bool(s["labels"])
        print(dict(ex))
        print("labels:", stats_labels.most_common(60))
        print("dropped definition lines:", stats_dropped.most_common(15))
        for l in ("kuva", "teonnimi", "yleisesti", "erityisesti", "taivm-mon-nom", "fi-v-taivm1", "lähinnä monikossa"):
            print(f"\n== {l}")
            for r in stats_samples[l]:
                print("  ", r)


if __name__ == "__main__":
    main()
