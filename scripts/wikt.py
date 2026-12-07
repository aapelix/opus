#!/usr/bin/env python3
"""fi.wiktionary dump -> JSONL, one record per (word, part of speech) of the Finnish section.

  wikt.py extract <dump.xml.bz2> <out.jsonl>   write the records
  wikt.py stats   <dump.xml.bz2>               label / template vocabulary (what markers exist?)
  wikt.py page    <page.wiki> [title]          parse one saved page and print it (for testing)
"""
import bz2
import html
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
    "Vastakohta": "antonyms", "Synonyymi": "synonyms", "Lähikäsitteet": "coordinate", "Osakäsitteet": "hyponyms",
    "Yhdyssanat ja sanaliitot": "compounds", "Johdannaiset": "derived",
}
# sub-headings that list phrases with an explanation
PHRASES = {"Idiomit", "Idiomi", "Idiomeja", "Sanonnat", "Sanonta", "Sananlaskut", "Fraasit"}

HEAD = re.compile(r"^(={2,6})\s*(.+?)\s*\1\s*$")
TPL = re.compile(r"\{\{[^{}]*\}\}")
LINK = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]")
BOLD = re.compile(r"'''([^']+?)'''")
SOURCE = re.compile(r"\s*\(([^()]*\d{4}[^()]*)\)\s*$")
LEAD_TPL = re.compile(r"\s*\{\{([^{}]*)\}\}")
LEAD_PAREN = re.compile(r"\s*\(''([^']+)''\)")

FORM_PREFIX = ("taivm", "fi-v-taivm", "v-taivm", "indpron-taivm", "ind.")
FORM_EXACT = {"taivutusmuoto", "rinnakkaismuoto"}
# forms that are dictionary words of their own: shown as a link to the word they come from
FORM_OF = {
    "rinnakkaismuoto": "rinnakkaismuoto sanasta", "vaiht-kirj": "toinen kirjoitusasu sanasta",
    "taivm-komp": "komparatiivi sanasta", "taivm-superl": "superlatiivi sanasta",
    "taivm-akt-pprees": "partisiippi verbistä", "taivm-akt-pperf": "partisiippi verbistä",
    "taivm-pass-pprees": "partisiippi verbistä", "taivm-pass-pperf": "partisiippi verbistä",
    "taivm-agpart": "partisiippi verbistä", "taivm-agpart-kielt": "kielteinen partisiippi verbistä",
}
NAME_LABELS = {"sukunimi", "etunimi", "lempinimi"}
FIGURATIVE = {"kuva", "kuvaannollinen", "kuvaannollisesti", "myös kuva", "kuvaannollinen merkitys"}
SCOPE = {"yleisesti", "erityisesti", "lähinnä monikossa"}
REGISTER = {
    "arkikieltä": "arkikieli", "arkikieli": "arkikieli", "arkinen": "arkikieli",
    "puhekieltä": "arkikieli", "puhekieli": "arkikieli",
    "slangia": "slangi", "slangi": "slangi",
    "vanhentunut": "vanhentunut", "vanhahtava": "vanhentunut",
    "murre": "murre", "murteellinen": "murre",
    "arkikielinen": "arkikieli", "puhekielinen": "arkikieli", "epämuodollinen": "arkikieli", "kansanomainen": "arkikieli",
    "alatyyliä": "alatyyli", "alatyyli": "alatyyli", "alatyylinen": "alatyyli",
    "ylätyyliä": "ylätyyli", "ylätyyli": "ylätyyli", "ylätyylinen": "ylätyyli", "runollinen": "ylätyyli",
    "armeijaslangia": "slangi", "armeijaslangi": "slangi", "nettislangia": "slangi", "nettislangi": "slangi",
    "huumeslangia": "slangi", "huumeslangi": "slangi", "sotilasslangia": "slangi",
    "vanha": "vanhentunut", "vanh.": "vanhentunut", "yleiskielessä vanhahtava": "vanhentunut",
    "yleiskielessä vanhentunut": "vanhentunut", "murretta": "murre", "länsimurretta": "murre",
    "usein halventava": "halventava", "yleensä halventava": "halventava", "joskus halventava": "halventava",
    "leikillinen": "leikkimielinen", "humoristinen": "leikkimielinen",
    "halventava": "halventava", "leikkimielinen": "leikkimielinen", "harvinainen": "harvinainen",
}
# templates that are part of the definition's text, not a label before it
TEXT_TPL = {"takso", "l", "termi", "anatn"}
# grammar and housekeeping templates that say nothing to a reader
NO_LABEL = {
    "+luokka", "rak", "ref", "ref-BL", "kard", "järj", "perpron", "indpron", "dempron", "refpron", "rinnkonj", "aliskonj",
    "predadv", "ym.", "tarkistettava", "esim?",
}
TERMI = re.compile(r"\{\{(?:termi\|[^|{}]*|anatn)\|([^|{}]*)[^{}]*\}\}")
EXTLINK = re.compile(r"\[https?://\S+\s*([^\]]*)\]")
REF = re.compile(r"<ref[^>/]*>(.*?)</ref>")
TAKSO = re.compile(r"\{\{takso\|([^|{}]*)(?:\|([^|{}]*))?[^{}]*\}\}")
LTPL = re.compile(r"\{\{l\|[^|{}]*\|([^|{}]*)[^{}]*\}\}")

stats_labels = Counter()
stats_dropped = Counter()
stats_samples = defaultdict(list)


def clean(s: str, keep_bold=False) -> str:
    s = TAKSO.sub(lambda m: m.group(1) + (" " + m.group(2) if m.group(2) and m.group(2) != "*" else ""), s)
    s = LTPL.sub(r"\1", s)
    s = TERMI.sub(r"\1", s)
    s = re.sub(r"<br\s*/?>", " ", s)
    while TPL.search(s):
        s = TPL.sub("", s)
    s = LINK.sub(r"\1", s)
    s = BOLD.sub(r"**\1**" if keep_bold else r"\1", s)
    s = s.replace("''", "")
    s = re.sub(r"<ref[^>]*>.*?</ref>|<[^>]+>", "", s)
    s = EXTLINK.sub(r"\1", s)
    s = html.unescape(s).replace("\u00ad", "")
    s = re.sub(r"\(\s*\)", "", s)
    s = re.sub(r"\s+([,;])(?=\s|$)", r"\1", s)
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


def whole_lines(sec: str):
    """Lines, with templates and references that run over several lines joined into one by NUL."""
    out, buf = [], ""
    for line in re.sub(r"<!--.*?-->", "", sec, flags=re.S).splitlines():
        # an unclosed template must not swallow the next definition
        if buf and (line.startswith("#") or HEAD.match(line) or buf.count("\0") > 60):
            out.append(buf)
            buf = ""
        buf = buf + "\0" + line if buf else line
        refs = len(re.findall(r"<ref(?![^>]*/>)[ >]", buf)) - buf.count("</ref>")
        if buf.count("{{") <= buf.count("}}") and refs <= 0:
            out.append(buf)
            buf = ""
    return out + ([buf] if buf else [])


def take_source(raw: str):
    """(source, rest) of an example line: a reference, or a trailing parenthesis with a year."""
    src = None
    m = REF.search(raw)
    if m:
        tpl = re.match(r"\s*\{\{\s*(Kirjaviite|Lehtiviite|Verkkoviite)\s*\|(.*)\}\}", m.group(1), re.I)
        if tpl:
            f = {}
            for p in LINK.sub(r"\1", tpl.group(2)).split("|"):
                k, _, v = p.partition("=")
                f[k.strip().lower()] = clean(v)
            who, year = f.get("tekijä"), f.get("vuosi") or f.get("ajankohta")
            work = f.get("nimeke") or f.get("otsikko")
            src = ", ".join(x for x in (who, work, f.get("julkaisu"), year) if x) or None
        else:
            t = clean(m.group(1))
            src = t.rstrip(".") if 0 < len(t) <= 120 else None
    raw = REF.sub("", raw)
    m = SOURCE.search(raw)
    if m:
        src, raw = clean(m.group(1)), raw[: m.start()]
    return src, raw


SEP = re.compile(r"\s+[-‒–—―=]+\s+|(?<='')\s*[‒–—―=:]\s*")


def split_phrase(body: str):
    """(phrase, gloss) of an idiom line: bold phrase, dash, gloss; with any dash or none."""
    body = html.unescape(body)
    m = SEP.search(body)
    if m and clean(body[: m.start()]):
        phrase, gloss = body[: m.start()], body[m.end():]
    else:
        m = re.match(r"^('{2,5})(.+?)\1(?!')[,.]?\s+(\[{0,2}\w.*)$", body)
        # bold, "tai", bold is two phrases, and markup around one word is not a phrase
        if m and "''" not in m.group(3) and " " in m.group(2) and not re.match(r"(tai|eli|t\.)\s", m.group(3)):
            phrase, gloss = m.group(2), m.group(3)
        else:
            phrase, gloss = body, ""
    return clean(phrase).rstrip(" .,:"), clean(gloss)


def split_labels(raw: str):
    labels, targs = [], {}
    while True:
        m = LEAD_TPL.match(raw)
        if m:
            parts = m.group(1).split("|")
            if parts[0] in TEXT_TPL:
                return labels, raw, targs
            if parts[0] in ("yhteys", "taivm") and len(parts) > 1:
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
    form = next((l for l in labels if l in FORM_OF), None)
    if form and not text and len(targs.get(form, [])) > 1:
        return {"kind": "deriv", "text": "", "sub": nested, "examples": [], "tpl": FORM_OF[form], "base": targs[form][1]}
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
        dom = [l for l in labels if l not in REGISTER and l not in SCOPE and l not in FIGURATIVE
               and l not in NO_LABEL]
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
        # a derivation with nothing to link to says nothing
        if kind == "deriv" and not sense.get("base"):
            stats_dropped[raw[:40]] += 1
            return None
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
    entries, cur, sub, kohta, quote = [], None, None, None, None
    for line in whole_lines(sec):
        h = HEAD.match(line)
        if h:
            level, name = len(h.group(1)), h.group(2)
            if level == 3:
                if name.startswith("Etymologia"):
                    cur = None
                    continue
                cur = {"word": title, "pos": POS.get(name, name.lower()), "type": None, "senses": [],
                       "related": {}, "idioms": [], "quotes": [], "en": {}}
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
                cur["type"] = kotus_type(s.split("\0")[0])
            s = s.replace("\0", " ")
            m = re.match(r"^(#+)([:*]?)\s*(.*)$", s)
            if not m or m.group(1) not in ("#", "##"):
                continue
            hashes, kind, raw = m.groups()
            if kind == "":
                sense = make_sense(raw, len(hashes) > 1)
                if sense:
                    cur["senses"].append(sense)
            elif cur["senses"]:
                src, raw = take_source(raw)
                ex = clean(raw, keep_bold=True)
                if ex:
                    cur["senses"][-1]["examples"].append({"text": ex, "source": src, "quote": kind == "*"})
            continue

        s = s.replace("\0", " ")
        if sub == "Lainaukset":
            m = re.match(r"\{\{lainaus\|(.*)\}\}", s)
            if m:
                args = [clean(x) for x in LINK.sub(r"\1", m.group(1)).split("|")]
                args = [x for x in args if x and "=" not in x]
                year, work = args[0] if args else "", args[1].rstrip(".") if len(args) > 1 else ""
                quote = {"text": "", "source": work if year in work else f"{work}, {year}".strip(", ")}
            elif s.startswith("{{lainaus-päättyy"):
                if quote and 0 < len(quote["text"]) <= 600:
                    cur["quotes"].append(quote)
                quote = None
            elif quote is not None:
                t = clean(re.sub(r"^[#*:]+|\[\d+\]", "", s), keep_bold=True)
                quote["text"] = f"{quote['text']} {t}".strip()
        elif sub == "Käännökset":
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
            m = re.match(r"\*?\s*\{\{yhdyssanat\s*\|[^|{}]*\|([^{}]*)\}\}", s)
            if m:
                ws = [w for w in LINK.sub(r"\1", m.group(1)).split("|") if w.strip() and "=" not in w]
            if not ws:
                ws = LTPL.findall(s)
            cur["related"].setdefault(RELATED[sub], []).extend(ws)
        elif sub in PHRASES and s[0] in "*#:":
            mm = re.match(r"^([*#:]+)\s*(.*)$", s)
            marks, body = mm.group(1), mm.group(2)
            if marks == "*":
                phrase, gloss = split_phrase(REF.sub("", body))
                if phrase:
                    cur["idioms"].append({"phrase": phrase, "gloss": gloss, "examples": []})
            elif cur["idioms"]:
                last = cur["idioms"][-1]
                if ":" in marks:
                    src, body = take_source(body)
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
