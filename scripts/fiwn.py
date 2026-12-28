#!/usr/bin/env python3
"""FinnWordNet's sets of synonyms -> synonyms.jsonl, which `sana export` reads.

  curl -sfLO https://www.kielipankki.fi/download/FinnWordNet/v2.0/FinnWordNet-2.0.zip && unzip FinnWordNet-2.0.zip
  fiwn.py <FinnWordNet-2.0 dir> <out.jsonl>

The Finnish words are CC BY 3.0 (University of Helsinki). The sets and the English words are from
Princeton WordNet 3.0, whose licence is in the README of the package.

One line per set of two words or more: its part of speech, its first English words and its Finnish
ones. Left out are words whose translation is unconfirmed or means more or less than the English one,
and names and phrases that are the same in English, such as "Canis familiaris".
"""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

MOST_ENGLISH = 3
FOREIGN = re.compile(r"[A-Z][a-z]|.*[ 0-9]")


def main(folder, out):
    fi, en = defaultdict(dict), defaultdict(dict)
    with open(Path(folder) / "rels/fiwn-transls.tsv", encoding="utf8") as f:
        for line in f:
            synset, word, _, english, relation, note = line.rstrip("\n").split("\t")
            en[synset][english] = True
            # What fits one of the English words fits them all.
            if relation == "synonym" and "unconfirmed" not in note and not word.endswith("-"):
                fi[synset][word] = True
    n = 0
    with open(out, "w", encoding="utf8") as f:
        for synset, words in sorted(fi.items()):
            words = [w for w in words if not (FOREIGN.match(w) and w in en[synset])]
            if len(words) > 1:
                row = {"pos": synset[3], "en": list(en[synset])[:MOST_ENGLISH], "words": words}
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
                n += 1
    print(n, "sets of synonyms")


if __name__ == "__main__":
    main(*sys.argv[1:])
