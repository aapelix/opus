#!/usr/bin/env python3
"""YSO, the General Finnish Ontology -> yso.jsonl, which `sana export` reads.

  curl -sfL 'https://api.finto.fi/rest/v1/yso/data?format=text/turtle' -o yso.ttl  (CC BY 4.0)
  yso.py <yso.ttl> <out.jsonl>

One line per concept, sorted by name: its name in the singular, its other names, which lead to it but
don't all mean the same, its names in Swedish and English, its definition, and the names of the wider,
narrower and related concepts. A name can have a note in parentheses that tells it from others.
"""
import json
import re
import sys

TOKEN = re.compile(r'"((?:[^"\\]|\\.)*)"(?:@([\w-]+)|\^\^\S+)?|<[^>]*>|[;,.](?=\s|$)|[^\s;,]+')
ESCAPE = re.compile(r"\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)")
PLAIN = {"n": " ", "t": " ", "r": ""}
OF_USE = {"skos:Concept", "ysometa:Concept"}  # deprecated ones lack the second
RELATIONS = {"wider": "skos:broader", "narrower": "skos:narrower", "related": "skos:related"}


def unescape(s):
    return ESCAPE.sub(lambda m: chr(int(m[1][1:], 16)) if m[1][0] in "uU" and len(m[1]) > 1 else PLAIN.get(m[1], m[1]), s)


def blocks(path):
    """blocks gives the subject of each block of a Turtle file, and the values of its properties: (text, language)."""
    for block in re.split(r"\n\s*\n", open(path, encoding="utf8").read()):
        subject, props, name = None, {}, None
        for m in TOKEN.finditer(block):
            t = m[0]
            if subject is None:
                subject = t
            elif t == ";":
                name = None
            elif t in ",.":
                continue
            elif name is None:
                name = t
            else:
                props.setdefault(name, []).append((unescape(m[1]), m[2]) if m[1] is not None else (t, None))
        if subject:
            yield subject, props


def main(path, out):
    all_ = {s: p for s, p in blocks(path) if s.startswith("yso:p") and OF_USE <= {t for t, _ in p.get("a", [])}}

    def names(p, prop, lang="fi"):
        return [" ".join(t.split()) for t, l in p.get(prop, []) if l == lang]

    def name(p):
        return next(iter(names(p, "ysometa:singularPrefLabel") or names(p, "skos:prefLabel")), "")

    n = 0
    with open(out, "w", encoding="utf8") as f:
        for subject, p in sorted(all_.items(), key=lambda x: (name(x[1]), x[0])):
            own = name(p)
            if not own:
                continue
            plural = names(p, "skos:prefLabel")
            others = names(p, "ysometa:singularAltLabel") + names(p, "skos:altLabel")
            row = {"id": subject[4:], "name": own, "other": [w for w in dict.fromkeys(others) if w not in (own, *plural)],
                   "sv": names(p, "skos:prefLabel", "sv")[:1], "en": names(p, "skos:prefLabel", "en")[:1],
                   "text": " ".join(names(p, "skos:definition"))}
            for key, prop in RELATIONS.items():
                row[key] = sorted({name(all_[t]) for t, _ in p.get(prop, []) if t in all_} - {"", own})
            f.write(json.dumps({k: v for k, v in row.items() if v}, ensure_ascii=False) + "\n")
            n += 1
    print(n, "concepts")


if __name__ == "__main__":
    main(*sys.argv[1:])
