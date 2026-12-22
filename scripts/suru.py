#!/usr/bin/env python3
"""Kotus's Suomi–ruotsi-suursanakirja -> sv.jsonl, which `sana export` reads.

  curl -sfLO https://kaino.kotus.fi/lataa/suru.zip && unzip suru.zip -d suru  (CC BY 4.0)
  curl -sfL 'https://kaino.kotus.fi/suomi-ruotsi/?p=help&sp=2' -o suru/help.html
  suru.py <suru dir> <help.html> <out.jsonl>

One line per article, with its senses as spans, as ses.py has them: "sv" is Swedish, "abbr" has the
abbreviation in full as its title. Short forms such as "jklle" and "ngn" are written out. Left out are
the numbers of the inflection types and links to Kotus's translation models.
"""
import glob
import html
import json
import re
import sys
import xml.etree.ElementTree as ET

NOTES = {"RangeOfApplication", "GeographicalUsage", "Register", "PartOfSpeech", "GrammaticalNote", "label"}
SKIP = {"Subcategorisation", "SeeAlso", "Hyphenation"}
SHORT = {"ngn": "någon", "ngns": "någons", "ngt": "något", "ngts": "någots", "ngra": "några", "jdk": "joidenkin"}
PLAIN = re.compile(r"\s+([,;:)])")


def load_abbrs(path):
    """The Finnish and Swedish abbreviations, both explained in Finnish."""
    page = open(path, encoding="utf-8").read()
    page = page[page.index("Suomenkieliset lyhenteet"):]
    out = []
    for table, column in zip(re.findall(r"<table.*?</table>", page, re.S), (1, 2)):
        rows = [re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", r, re.S) for r in re.findall(r"<tr.*?</tr>", table, re.S)]
        rows = [[" ".join(html.unescape(re.sub(r"<[^>]+>", "", c)).split()) for c in r] for r in rows]
        out.append({r[0]: r[column] for r in rows if len(r) > column and r[0] and r[column]})
    fi, sv = out
    SHORT.update({k: v for k, v in fi.items() if re.fullmatch(r"j[a-z]+", k) and v.startswith("jo") and " " not in v})
    return fi, sv


class Spans:
    def __init__(self):
        self.out = []

    def add(self, k, t, title=""):
        if self.out and self.out[-1]["k"] == k and not title and "title" not in self.out[-1]:
            self.out[-1]["t"] += t
        elif t:
            self.out.append({"k": k, "t": t} | ({"title": title} if title else {}))

    def space(self):
        if self.out and not self.out[-1]["t"].endswith((" ", "(")):
            self.add("", " ")

    def text(self, k, t):
        t = re.sub(r"\w+", lambda m: SHORT.get(m[0], m[0]), re.sub(r"\s+", " ", t))
        self.add(k, t if k else re.sub(r"\bt\. ", "tai ", t))

    def note(self, t, abbrs):
        """note adds text whose abbreviations have titles."""
        for part in re.split(r"([\w-]+)", re.sub(r"\s+", " ", t)):
            full = next((a[part] for a in abbrs if part in a), "")
            if full and part not in SHORT and full != part:
                self.add("abbr", part, full)
            else:
                self.text("", part)

    def done(self):
        """done tidies the spaces and what the last mark leaves open."""
        while self.out and not self.out[-1]["t"].strip(" ,;"):
            self.out.pop()
        for s in self.out:
            s["t"] = PLAIN.sub(r"\1", s["t"])
        if self.out:
            self.out[0]["t"] = self.out[0]["t"].lstrip()
            self.out[-1]["t"] = self.out[-1]["t"].rstrip(" ,;")
        return self.out


def swedish(el, inflected):
    """The text of a translation. A bar shows where the endings after it go."""
    out = el.text or ""
    for ch in el:
        if ch.tag == "Hyphen":
            out += "|" if inflected else ""
        elif ch.tag not in SKIP:
            out += swedish(ch, inflected)
        out += ch.tail or ""
    return out


def walk(s, el, abbrs):
    """walk adds what is in a DefinitionCtn, TranslationCtn or ExampleCtn."""
    s.space()
    s.text("", (el.text or "").strip())
    inflected = el.find("InflectionCtn") is not None
    for ch in el:
        s.space()
        if ch.tag == "Translation":
            t = " ".join(swedish(ch, inflected).split())
            word = t.rstrip(" ,;")
            s.text("sv", word)
            s.add("", t[len(word):])
        elif ch.tag in NOTES:
            t = "".join(ch.itertext()).strip()
            if not t.startswith("(tavujako"):
                s.note(t, abbrs)
        elif ch.tag == "InflectionCtn":
            walk(s, ch, abbrs)
        elif ch.tag not in SKIP:
            s.text("", "".join(ch.itertext()).strip())
        s.text("", (ch.tail or "").rstrip())


def example(block, abbrs):
    fi, sv = Spans(), Spans()
    for ch in block:
        if ch.tag == "ExampleCtn":
            walk(fi, ch, abbrs)
        elif ch.tag == "TranslationCtn" and "".join(ch.itertext()).strip():
            if sv.out:
                sv.out = sv.done()
                sv.add("", "; ")
            walk(sv, ch, abbrs)
    return {"fi": fi.done(), "sv": sv.done()}


def sense(el, before, abbrs):
    """One SenseGrp, or the whole article if it has none. before is what the last one left."""
    s = Spans()
    s.out = before
    for i, block in enumerate(el.findall("TranslationBlock")):
        if i and s.out and s.out[-1]["t"].rstrip()[-1:] not in tuple(",;:("):
            s.add("", ";")
        for ch in block:
            walk(s, ch, abbrs)
    examples = [example(b, abbrs) for b in el.findall("div/ExampleBlock") + el.findall("ExampleBlock")]
    return {"text": s.done(), "examples": [x for x in examples if x["fi"] and x["sv"]]}


def article(d, abbrs):
    style = Spans()
    for r in d.findall("HeadwordCtn/Register"):
        style.note("".join(r.itertext()).strip(" ;,"), abbrs[::-1])
        style.add("", " ")
    senses, before = [], style.out
    for el in [d] + d.findall("SenseGrp"):
        got = sense(el, before, abbrs)
        before = []
        if any(x["k"] == "sv" for x in got["text"]) or got["examples"]:
            senses.append(got)
        elif got["text"]:
            before = got["text"] + [{"k": "", "t": " "}]
    see = [p.get("word") or "".join(p.itertext()) for p in d.iter("Ptr")]
    see = [re.sub(r" \d+( [a-z])?$", "", w.strip()) for w in see if "käännösmalli" not in w]
    return {"id": d.get("id"), "words": [" ".join("".join(h.itertext()).split()) for h in d.iter("Headword")],
            "senses": senses, "see": list(dict.fromkeys(w for w in see if w and not w.startswith("-")))}


if __name__ == "__main__":
    folder, helped, out = sys.argv[1:]
    fi, sv = load_abbrs(helped)
    n = examples = 0
    with open(out, "w", encoding="utf-8") as f:
        for path in sorted(glob.glob(folder + "/SuRu-*.xml")):
            for d in ET.parse(path).getroot().iter("DictionaryEntry"):
                a = article(d, (fi, sv))
                if a["senses"] or a["see"]:
                    f.write(json.dumps(a, ensure_ascii=False, separators=(",", ":")) + "\n")
                    n += 1
                    examples += sum(len(s["examples"]) for s in a["senses"])
    print(n, "articles,", examples, "examples")
