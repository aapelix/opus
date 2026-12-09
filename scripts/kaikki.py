#!/usr/bin/env python3
"""en.wiktionary's Finnish words (kaikki.org dump) -> extra headwords in the Kotus TSV format.

  curl -sfL https://kaikki.org/dictionary/Finnish/kaikki.org-dictionary-Finnish.jsonl \
    | kaikki.py slim <slim.jsonl>             keep word, pos, Kotus class, form-of flag, shared tags
  kaikki.py tsv <slim.jsonl> <kotus.tsv> <out.tsv>
                                              words Kotus lacks that have a Kotus class

The output has the four Kotus columns plus a fifth: comma-separated labels (see LABELS)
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


if __name__ == "__main__":
    {"slim": slim, "tsv": tsv}[sys.argv[1]](*sys.argv[2:])
