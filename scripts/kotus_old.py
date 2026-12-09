#!/usr/bin/env python3
"""Kotus's Vanhan kirjasuomen sanakirja (VKS) and Suomen murteiden sanakirja (SMS) -> extra headwords.

  curl -sfLO https://kaino.kotus.fi/lataa/vks.zip; curl -sfLO https://kaino.kotus.fi/lataa/sms.zip  (CC BY 4.0)
  kotus_old.py <vks dir> <sms dir> <base data dir> <sana-build> <out dir>

<base data dir> is an index built from sources/kotus.tsv and sources/kaikki.tsv only: words it already
knows (as a lemma or as a form) are left out. Writes to <out dir>:

  vks.tsv, sms.tsv     Kotus format + labels/source column. Types are guessed (guess_type.py) and kept
                       when the guess is at least CONFIDENT sure. A compound marked in SMS (lammas|risku)
                       whose last part is typed gets that part's type. Words whose guess is unsure stay
                       untyped: the build reads them as compounds if it can, else shows them uninflected.
  old_senses.jsonl     their definitions and a few examples, for `sana-build build-senses`
"""
import json
import os
import subprocess
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from guess_type import Guesser, first_type, load, word_class  # noqa: E402

CONFIDENT = 0.6
EXAMPLES_PER_SENSE = 2
SKIP_STYLES = {"viiteartikkeli", "aineistonsiirto"}
POS = {"s.": ("substantiivi", "subst"), "a.": ("adjektiivi", "adj"), "v.": ("verbi", "verb"),
       "n.": ("substantiivi, adjektiivi", "subst"), "adv.": ("adverbi", "adv"), "part.": ("adverbi", "part"),
       "interj.": ("interjektio", "interj"), "postp.": ("postpositio", "postp"), "prep.": ("prepositio", "prep"),
       "pron.": ("pronomini", "pron"), "lukus.": ("numeraali", "num"), "konj.": ("konjunktio", "conj")}
LABEL = {"vks": "vanh.", "sms": "murt."}


def text(el):
    return " ".join("".join(el.itertext()).split()) if el is not None else ""


def flat(el):
    """Text of an element, glosses in brackets: "mohahteli (= humahteli)"."""
    parts = [el.text or ""]
    for ch in el:
        parts.append(f" ({text(ch)})" if ch.tag == "Gloss" else " " + flat(ch) if ch.tag == "Citation" else flat(ch))
        parts.append(ch.tail or "")
    return "".join(parts)


def sms_example(ctn):
    """The editors' lead-in and the dialect sentence, with the parish as the source."""
    ex = ctn.find("Example")
    if ex is None:
        return None
    place = ctn.find("GeographicalUsage")
    return {"text": " ".join(flat(ex).split()), "source": text(place)}


def vks_example(ctn):
    ex = ctn.find("Example")
    if ex is None:
        return None
    src = ex.find("Source")
    parts = [ex.text or ""]
    for ch in ex:  # leave out the nested comparison texts
        if ch.tag not in ("Source", "ExampleCtn"):
            parts.append(text(ch))
        parts.append(ch.tail or "")
    year = (ex.get("attestation") or "").split(" ")[0]
    source = text(src) + (f" ({year})" if year else "")
    return {"text": " ".join("".join(parts).split()), "source": source}


def entries(src, root):
    """(headword with | marks, pos code, senses) for each main entry."""
    for dp, _, fs in os.walk(root):
        for f in sorted(fs):
            if not f.endswith(".xml"):
                continue
            for _, el in ET.iterparse(os.path.join(dp, f)):
                if el.tag != "DictionaryEntry":
                    continue
                hc = el.find("HeadwordCtn")
                hw = text(hc.find("Headword")) if hc is not None else ""
                if hw and el.get("style") not in SKIP_STYLES:
                    pos = next((p.get("freeValue") or p.text or "" for p in el.iter("PartOfSpeech")), "")
                    senses = []
                    groups = list(el.iter("SenseGrp"))
                    if not any(text(sg.find("Definition")) for sg in groups):
                        # many dialect words are only shown in use: one sense of examples
                        groups = [el] if el.find(".//ExampleCtn") is not None else []
                    for sg in groups:
                        d = text(sg.find("Definition"))
                        if not d and sg is not el:
                            continue
                        exs = []
                        for ctn in sg.iter("ExampleCtn"):
                            if len(exs) >= EXAMPLES_PER_SENSE or ctn.get("style") == "tekstivertailu":
                                continue
                            x = (sms_example if src == "sms" else vks_example)(ctn)
                            if x and x["text"]:
                                exs.append(x)
                        if d or exs:
                            senses.append({"kind": "def", "text": d, "examples": exs})
                    yield hw, pos.strip(), senses
                el.clear()


def lookup(sana_build, data, words):
    out = subprocess.run([sana_build, "lookup", data], input="\n".join(words) + "\n", capture_output=True,
                         text=True, check=True).stdout
    return {w: lem for w, lem in (l.split("\t") for l in out.splitlines())}


def main(vks_dir, sms_dir, data, sana_build, out_dir):
    here = os.path.dirname(os.path.abspath(__file__))
    srcs = os.path.join(here, "..", "sources")
    found = defaultdict(lambda: {"srcs": [], "pos": [], "hw": None, "senses": []})
    for src, root in (("vks", vks_dir), ("sms", sms_dir)):
        for hw, pos, senses in entries(src, root):
            w = hw.replace("|", "")
            if " " in w or w.startswith("-") or w.endswith("-") or w[:1].isupper() or len(w) <= 2:
                continue
            d = found[w]
            if src not in d["srcs"]:
                d["srcs"].append(src)
            if pos and pos not in d["pos"]:
                d["pos"].append(pos)
            d["hw"] = d["hw"] or hw
            d["senses"] += [(src, s) for s in senses]
    heads = {d["hw"].split("|")[-1] for d in found.values() if "|" in d["hw"]}
    known = lookup(sana_build, data, sorted(set(found) | heads))
    typed_files = [os.path.join(srcs, "kotus.tsv"), os.path.join(srcs, "kaikki.tsv")]
    guesser = Guesser(load(typed_files))
    # the type of each typed word, for compounds ending in it: lammas|risku is risku's type
    head_type = {}
    for p in typed_files:
        for line in open(p, encoding="utf-8-sig"):
            c = line.rstrip("\n").split("\t")
            if len(c) >= 4 and (t := first_type(c[3])):
                head_type.setdefault((c[0], word_class(c[2])), t)

    stats = defaultdict(int)
    tsv = {"vks": [], "sms": []}
    senses_out = []
    for w in sorted(found):
        d = found[w]
        if known.get(w):
            stats["known"] += 1
            continue
        codes = [p for p in d["pos"] if p in POS]
        cls = word_class(codes[0]) if codes else None
        if not cls:
            t = "99"
            stats["no inflection"] += 1
        elif "|" in d["hw"] and (t := head_type.get((d["hw"].split("|")[-1], cls))):
            stats["compound, type of its last part"] += 1
        else:
            g, conf, _ = guesser.guess(w, cls)
            # unsure: untyped, so that the build can still read it as a compound (edes+pyrkiä)
            t = g if g and conf >= CONFIDENT else ""
            stats["guessed" if t else "guess too unsure: left to the build as a compound"] += 1
        kotus_pos = ", ".join(dict.fromkeys(n.strip() for p in codes for n in POS[p][0].split(",")))
        labels = ", ".join([LABEL[s] for s in d["srcs"]] + [d["srcs"][0]])
        tsv[d["srcs"][0]].append(f"{w}\t\t{kotus_pos}\t{t}\t{labels}\n")
        tn = int(t.split("*")[0]) if t else None
        by_src = defaultdict(list)
        for s, sense in d["senses"]:
            by_src[s].append(sense)
        for s, ss in by_src.items():
            senses_out.append({"word": w, "pos": POS[codes[0]][1] if codes else "", "type": tn,
                               "senses": ss, "source": s})
        stats["with a definition"] += any(s["text"] for _, s in d["senses"])
        stats["with examples only"] += bool(d["senses"]) and not any(s["text"] for _, s in d["senses"])
    for src, lines in tsv.items():
        with open(os.path.join(out_dir, f"{src}.tsv"), "w") as f:
            f.writelines(lines)
        print(src, len(lines), "headwords")
    with open(os.path.join(out_dir, "old_senses.jsonl"), "w") as f:
        for s in senses_out:
            f.write(json.dumps(s, ensure_ascii=False) + "\n")
    for k, v in stats.items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main(*sys.argv[1:])
