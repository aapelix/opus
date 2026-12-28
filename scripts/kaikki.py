#!/usr/bin/env python3
"""en.wiktionary's Finnish words (kaikki.org dump) -> extra headwords in the Kotus TSV format.

  curl -sfL https://kaikki.org/dictionary/Finnish/kaikki.org-dictionary-Finnish.jsonl \
    | kaikki.py slim <slim.jsonl>             keep word, pos, Kotus class, form-of flag, shared tags
  kaikki.py tsv <slim.jsonl> <kotus.tsv> <out.tsv>
                                              words Kotus lacks that have a Kotus class
  curl ... | kaikki.py sayings <sayings.jsonl>
                                              idioms and proverbs, for `sana add-sayings`
  curl ... | kaikki.py english <en.jsonl>     what words mean in English and how they are said,
                                              for `sana export`

The TSV has the four Kotus columns plus a fifth: comma-separated labels (see LABELS)
and "wikt", the source mark.
"""
import json
import re
import sys
from collections import Counter

CLASS = re.compile(r"^(\d+)(\*[A-M])?/")
POS = {"noun": "substantiivi", "adj": "adjektiivi", "verb": "verbi", "adv": "adverbi", "num": "numeraali",
       "pron": "pronomini", "intj": "interjektio", "conj": "konjunktio", "postp": "postpositio",
       "prep": "prepositio"}
# a label is given only when every sense of the word carries the tag
LABELS = [("archaic", "vanh."), ("obsolete", "vanh."), ("dated", "vanhahk."), ("dialectal", "murt."),
          ("colloquial", "ark."), ("slang", "sl."), ("rare", "harv."), ("poetic", "run.")]


def slim(out_path):
    out = open(out_path, "w")
    for line in sys.stdin:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        senses = e.get("senses") or []
        shared = set.intersection(*(set(s.get("tags", [])) for s in senses)) if senses else set()
        classes = []
        for f in e.get("forms", []):
            m = "class" in f.get("tags", []) and CLASS.match(f.get("form", ""))
            if m and m.group(0)[:-1] not in classes:
                classes.append(m.group(0)[:-1])
        is_form = bool(senses) and all("form_of" in s or "alt_of" in s for s in senses)
        out.write(json.dumps({"word": e.get("word"), "pos": e.get("pos"), "cls": classes, "form": is_form,
                              "tags": sorted(shared)}, ensure_ascii=False) + "\n")


def tsv(slim_path, kotus_path, out_path):
    kotus = {l.split("\t")[0].strip().lower() for l in open(kotus_path, encoding="utf-8-sig").readlines()[1:]}
    words = {}
    for line in open(slim_path):
        e = json.loads(line)
        w = (e["word"] or "").strip()
        if (e["form"] or not e["cls"] or e["pos"] not in POS or not w or w[0].isupper()
                or " " in w or w[0] == "-" or len(w) <= 2 or w.lower() in kotus):
            continue
        d = words.setdefault(w, {"pos": [], "cls": [], "labels": None})
        if POS[e["pos"]] not in d["pos"]:
            d["pos"].append(POS[e["pos"]])
        d["cls"] += [c for c in e["cls"] if c not in d["cls"]]
        mine = [lab for tag, lab in LABELS if tag in e["tags"]]
        # labels shared by every part of speech the word has
        d["labels"] = mine if d["labels"] is None else [x for x in d["labels"] if x in mine]
    with open(out_path, "w") as out:
        for w in sorted(words):
            d = words[w]
            labels = list(dict.fromkeys(d["labels"])) + ["wikt"]
            out.write(f"{w}\t\t{', '.join(d['pos'])}\t{', '.join(d['cls'][:3])}\t{', '.join(labels)}\n")
    print(len(words), "words;", Counter(l for d in words.values() for l in set(d["labels"])).most_common())


def sayings(out_path):
    """Multi-word entries that are proverbs or have an idiomatic sense; variants of others left out."""
    skip = {"form-of", "alt-of", "misspelling", "abbreviation"}
    found = {}
    for line in sys.stdin:
        if '"idiomatic"' not in line and '"proverb"' not in line and "Finnish idioms" not in line:
            continue
        try:
            e = json.loads(line)
        except ValueError:
            continue
        w = (e.get("word") or "").strip()
        if e.get("lang_code") != "fi" or " " not in w:
            continue
        proverb = e.get("pos") == "proverb"
        glosses = []
        for s in e.get("senses") or []:
            tags = set(s.get("tags", []))
            idiom = "idiomatic" in tags or any(
                (c if isinstance(c, str) else c.get("name")) == "Finnish idioms" for c in s.get("categories", []))
            g = (s.get("glosses") or [""])[-1].strip()
            if tags & skip or not (proverb or idiom) or not g or g.startswith("Used other than"):
                continue
            if g not in glosses:
                glosses.append(g)
        if not glosses:
            continue
        d = found.setdefault(w, {"phrase": w, "en": "", "proverb": proverb, "source": "enwikt"})
        d["en"] = "; ".join(filter(None, [d["en"], *glosses[:3]]))
        d["proverb"] &= proverb
    same = re.compile(r"^synonym of ([^(;]+?)\.?(?: \(.*)?$")
    for d in found.values():
        # "synonym of x" explains nothing, but x may be explained
        if m := same.match(d["en"]):
            other = found.get(m.group(1), {"en": ""})["en"]
            d["en"] = "" if same.match(other) else other
    with open(out_path, "w") as out:
        for w in sorted(found):
            out.write(json.dumps(found[w], ensure_ascii=False) + "\n")
    n = sum(d["proverb"] for d in found.values())
    print(len(found) - n, "idioms,", n, "proverbs")


def english(out_path):
    """One line per entry, sorted by word: its part of speech, IPA and meanings, each with the examples that
    the editors wrote. Quotations are left out, as they are of others. A meaning under another is "sub"."""
    names = POS | {"name": "erisnimi", "phrase": "fraasi", "proverb": "sananlasku", "particle": "partikkeli"}
    noun = re.compile(r"verbal noun of \S+$")
    rows = []
    for line in sys.stdin:
        try:
            e = json.loads(line)
        except ValueError:
            continue
        senses, seen = [], set()
        for s in e.get("senses") or []:
            glosses = [" ".join(g.split()) for g in s.get("glosses") or []]
            if not glosses or "form_of" in s or "alt_of" in s:
                continue
            for depth, g in enumerate(glosses):
                way = tuple(glosses[:depth + 1])
                is_last = way == tuple(glosses)
                if way in seen or noun.match(g):
                    continue
                seen.add(way)
                # The raw one has labels such as "(transitive)", but only of the last.
                raw = " ".join((s.get("raw_glosses") or [g])[-1].split()) if is_last else g
                sense = {"text": raw}
                if depth and way[:-1] in seen:
                    sense["sub"] = True
                pairs = [[" ".join(x[k].split()) for k in ("text", "translation")] for x in s.get("examples") or []
                         if is_last and x.get("type") == "example" and x.get("text") and x.get("translation")]
                if pairs:
                    sense["examples"] = pairs
                senses.append(sense)
        if senses:
            said = [x["ipa"] for x in e.get("sounds") or [] if x.get("ipa", "").startswith("/")]
            row = {"word": e["word"], "pos": names.get(e.get("pos"), "")} | ({"ipa": said[0]} if said else {})
            rows.append(row | {"senses": senses})
    rows.sort(key=lambda r: r["word"])
    with open(out_path, "w", encoding="utf8") as out:
        for r in rows:
            out.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "entries,", sum(len(s.get("examples", [])) for r in rows for s in r["senses"]), "examples")


if __name__ == "__main__":
    {"slim": slim, "tsv": tsv, "sayings": sayings, "english": english}[sys.argv[1]](*sys.argv[2:])
