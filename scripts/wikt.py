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

FORM_PREFIX = ("taivm", "fi-v-taivm", "v-taivm", "indpron-taivm", "ind.")
FORM_EXACT = {"taivutusmuoto", "rinnakkaismuoto"}
NAME_LABELS = {"sukunimi", "etunimi", "lempinimi"}
FIGURATIVE = {"kuva", "kuvaannollinen", "kuvaannollisesti"}
SCOPE = {"yleisesti", "erityisesti", "lähinnä monikossa"}
REGISTER = {
    "arkikieltä": "arkikieli", "arkikieli": "arkikieli", "arkinen": "arkikieli",
    "puhekieltä": "arkikieli", "puhekieli": "arkikieli",
    "slangia": "slangi", "slangi": "slangi",
    "vanhentunut": "vanhentunut", "vanhahtava": "vanhentunut",
    "murre": "murre", "murteellinen": "murre",
    "halventava": "halventava", "leikkimielinen": "leikkimielinen", "harvinainen": "harvinainen",
}
TAKSO = re.compile(r"\{\{takso\|([^|{}]*)(?:\|([^|{}]*))?[^{}]*\}\}")
LTPL = re.compile(r"\{\{l\|[^|{}]*\|([^|{}]*)[^{}]*\}\}")

stats_labels = Counter()
stats_dropped = Counter()
stats_samples = defaultdict(list)


def clean(s: str, keep_bold=False) -> str:
    s = TAKSO.sub(lambda m: m.group(1) + (" " + m.group(2) if m.group(2) and m.group(2) != "*" else ""), s)
    s = LTPL.sub(r"\1", s)
    while TPL.search(s):
        s = TPL.sub("", s)
    s = LINK.sub(r"\1", s)
    s = BOLD.sub(r"**\1**" if keep_bold else r"\1", s)
    s = s.replace("''", "")
    s = re.sub(r"<ref[^>]*>.*?</ref>|<[^>]+>", "", s)
    s = re.sub(r"\(\s*\)", "", s)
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

def make_sense(raw: str, nested: bool):
    labels, rest, targs = split_labels(raw)
    text = clean(rest)
    for l in labels:
        stats_labels[l] += 1
        if len(stats_samples[l]) < 4:
            stats_samples[l].append(raw[:140])
    if any(l.startswith(FORM_PREFIX) or l in FORM_EXACT for l in labels):
        kind = "form"
    elif any(l in NAME_LABELS for l in labels):
        kind = "name"
    elif not text and targs:
        kind = "deriv"
    elif not text:
        stats_dropped[raw[:40]] += 1
        return None
    else:
        kind = "def"
    sense = {"kind": kind, "text": text, "sub": nested, "examples": []}
    if kind == "def":
        if any(l in FIGURATIVE for l in labels):
            sense["figurative"] = True
        if any(l in REGISTER for l in labels):
            sense["register"] = sorted({REGISTER[l] for l in labels if l in REGISTER})
        scope = next((l for l in labels if l in SCOPE), None)
        if scope:
            sense["scope"] = scope
        dom = [l for l in labels if l not in REGISTER and l not in SCOPE and l not in FIGURATIVE]
        if dom:
            sense["domain"] = dom
        note = " ".join(targs.get("kuva", []))
        if note:
            sense["note"] = note
    else:
        name, args = next(iter(targs.items()), (None, []))
        sense["tpl"] = name
        if args and 2 <= len(args[0]) <= 3 and len(args) > 1:
            sense["base"] = args[1]
    return sense

RELATED_FI = [("synonyms", "Synonyymit", 40), ("antonyms", "Vastakohdat", 40), ("hypernyms", "Yläkäsitteet", 40),
              ("hyponyms", "Alakäsitteet", 40), ("coordinate", "Vieruskäsitteet", 40), ("related", "Liittyvät sanat", 40),
              ("derived", "Johdokset", 60), ("compounds", "Yhdyssanat", 40), ("collocations", "Sanaliitot", 40)]

def related_list(d):
    out = []
    for key, label, cap in RELATED_FI:
        ws = list(dict.fromkeys(w.strip() for w in d.get(key, []) if w.strip()))
        if ws:
            out.append([label, ws[:cap]])
    return out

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
            if kind == "":
                sense = make_sense(raw, len(hashes) > 1)
                if sense:
                    cur["senses"].append(sense)
            elif cur["senses"]:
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
        elif sub == "Idiomit" and s[0] in "*#:":
            mm = re.match(r"^([*#:]+)\s*(.*)$", s)
            marks, body = mm.group(1), mm.group(2)
            if marks == "*":
                phrase, _, gloss = body.partition("''' - ") if "''' - " in body else body.partition("'' - ")
                phrase = clean(phrase)
                if phrase:
                    cur["idioms"].append({"phrase": phrase, "gloss": clean(gloss), "examples": []})
            elif cur["idioms"]:
                last = cur["idioms"][-1]
                if ":" in marks:
                    src = None
                    ms = SOURCE.search(body)
                    if ms:
                        src, body = ms.group(1).strip(), body[: ms.start()]
                    ex = clean(body, keep_bold=True)
                    if ex:
                        last["examples"].append({"text": ex, "source": src})
                else:
                    g = clean(body)
                    if g:
                        last["gloss"] = (last["gloss"] + "; " + g) if last["gloss"] else g
    for e in entries:
        top = [i for i, sn in enumerate(e["senses"]) if not sn["sub"]]
        for n, ws in e.pop("en").items():
            k = int(n) - 1
            if 0 <= k < len(top):
                e["senses"][top[k]]["en"] = ws
        e["related"] = related_list(e["related"])
    return [e for e in entries if any(sn["kind"] in ("def", "deriv") for sn in e["senses"])]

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
    elif cmd == "coverage":
        lem = {l.split("\t")[0].strip().lower() for l in open(a[0], encoding="utf8").readlines()[1:]}
        got = defaultdict(Counter)
        for line in open(a[1], encoding="utf8"):
            e = json.loads(line); w = e["word"].lower()
            if w in lem:
                g = got[w]
                for s in e["senses"]:
                    g[s["kind"]] += 1
                    g["ex"] += s["kind"] == "def" and bool(s["examples"])
                    g["fig"] += bool(s.get("figurative"))
        print(len(lem), "Kotus lemmas")
        print("  with a definition:      ", sum(1 for g in got.values() if g["def"]))
        print("  derivation note only:   ", sum(1 for g in got.values() if g["deriv"] and not g["def"]))
        print("  with an example:        ", sum(1 for g in got.values() if g["ex"]))
        print("  with a figurative sense:", sum(1 for g in got.values() if g["fig"]))


if __name__ == "__main__":
    main()
