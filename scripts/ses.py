#!/usr/bin/env python3
"""Kotus's Suomen etymologinen sanakirja (SES) -> etym.jsonl for `sana build-etym`.

  curl -sfLO https://kaino.kotus.fi/lataa/ses.zip && unzip ses.zip  (CC BY 4.0)
  curl -sfL 'https://kaino.kotus.fi/ses/?p=abbreviations' -o abbr.html
  ses.py <SES dir> <abbr.html> <out.jsonl>

One line per article: SSA (Suomen sanojen alkuperä), SSES (slang) or a short Kielitoimiston sanakirja note,
with the words that lead to it. Text is kept as spans, so the page can show language names and abbreviations
in full. Kind and depth are read from the markup: a loan etymology makes a loan word, cognates in the
distant related languages an inherited one, as deep as the farthest of them.
"""
import glob
import hashlib
import html
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

XLINK = "{http://www.w3.org/TR/xlink}href"
URL = "https://kaino.kotus.fi/ses/?p=article&etym_id=ETYM_"
SIGNS = {"<": "lähtöisin sanasta", "<<": "lähtöisin välillisesti sanasta", ">": "josta edelleen",
         "~": "vastaa", "=": "vastaa kaukaisemmissa sukukielissä", "|": "samaan ryhmään kuuluu myös"}
DEPTH = [
    (1, ("saame", "lappi")),
    (2, ("mordva", "mari ", "mari(", "tšeremissi", "volga")),
    (3, ("komi", "syrjääni", "udmurtti", "votjakki", "permjakki", "permiläinen")),
    (4, ("hanti", "ostjakki", "mansi", "voguli", "unkari", "ugrilainen")),
    (5, ("samojedi", "nenetsi", "enetsi", "nganasani", "selkuppi", "kamassi", "koibaali", "matori", "taigi",
         "karagassi", "uralilainen")),
]
OTHER_KINDS = [("johd", "johdos"), ("deskr", "deskriptiivinen sana"), ("onomat", "onomatopoeettinen sana"),
               ("alkuperä epäselvä", "alkuperä epäselvä"), ("alkuperä tuntematon", "alkuperä epäselvä"),
               ("kontam", "sekamuodoste"), ("lastenk", "lastenkielen sana")]
SPREAD = {"yl.": "yleinen", "melko yl.": "melko yleinen", "joks. yl.": "jokseenkin yleinen",
          "laajalti murt.": "laajalti murteissa", "paik. murt.": "paikoin murteissa", "ei murt.": "ei murteissa",
          "murt. harv.": "harvinainen murteissa", "eri tahoilla murt.": "eri puolilla murteita",
          "melko laajalti murt.": "melko laajalti murteissa", "hajat.": "hajanaisesti", "harv.": "harvinainen",
          "paik.": "paikoin", "etup.": "etupäässä", "laajalti": "laajalti", "murt.": "murteissa",
          "ja ymp.": "ja ympäristössä", "ymp.": "ympäristössä", "ei": "ei", "ym.": "ym."}
DIALECTS = {"itä": "itä", "länsi": "länsi", "kaakk": "kaakkois", "sav": "savolais", "rannikko": "rannikko",
            "koill": "koillis", "pohj": "pohjois", "lounais": "lounais", "häm": "hämäläis", "pohjal": "pohjalais",
            "peräp": "peräpohjolan ", "loun": "lounais", "ranta": "ranta", "keski": "keski", "etelä": "etelä"}


def text(el):
    return " ".join("".join(el.itertext()).split()) if el is not None else ""


def short(full):
    s = " ".join(re.sub(r"\([^)]*\)", "", full).split(" . ")[0].split(",")[0].split())
    return s or full


def etym_url(article_id):
    book, _, rest = article_id.partition("_")
    return URL + (rest if book == "NSLS" else hashlib.md5(rest.encode()).hexdigest())


def load_abbrs(path):
    page = open(path, encoding="utf-8").read()
    out = {}
    for a, b in re.findall(r"<tr>\s*<td[^>]*>(.*?)</td>\s*<td[^>]*>(.*?)</td>", page, re.S):
        a, b = (html.unescape(re.sub(r"<[^>]+>", "", x)).strip() for x in (a, b))
        if a and b and a.endswith(".") and " " not in a:
            out.setdefault(a, b)
    return out


class Spans:
    def __init__(self, abbrs, keep_lang_text):
        self.abbrs = abbrs
        self.keep = keep_lang_text
        self.out = []
        forms = set(abbrs) | {a[0].upper() + a[1:] for a in abbrs}
        token = "|".join(re.escape(a) for a in sorted(forms, key=len, reverse=True))
        self.re = re.compile(rf"(?<![\w.-])({token})(?=[\s,;:)]|$)|(<<|<|>|~)(?=\s|\*|$)")

    def add(self, kind, t, title=""):
        if not t:
            return
        if kind == "" and self.out and self.out[-1]["k"] == "":
            self.out[-1]["t"] += t
            return
        s = {"k": kind, "t": t}
        if title and title != t:
            s["title"] = title
        self.out.append(s)

    def plain(self, s):
        s = re.sub(r"\s+", " ", s)
        at = 0
        for m in self.re.finditer(s):
            self.add("", s[at:m.start()])
            if m.group(1):
                a = m.group(1)
                full = self.abbrs.get(a) or self.abbrs.get(a[0].lower() + a[1:], "")
                self.add("abbr", a, full)
            else:
                self.add("sign", m.group(2), SIGNS[m.group(2)])
            at = m.end()
        self.add("", s[at:])

    def walk(self, el):
        self.plain(el.text or "")
        prev = None
        for ch in el:
            if prev is not None and not prev.tail:
                self.add("", ", " if ch.tag == prev.tag == "WordCtn" else " ")
            prev = ch
            if ch.tag == "Language":
                full = ch.get("fullName") or ""
                t = text(ch)
                self.add("lang", t if self.keep or not full else short(full), full)
            elif ch.tag in ("Word", "i", "Derivation", "Variant"):
                self.add("word", text(ch))
            elif ch.tag == "Definition":
                d = text(ch)
                self.add("gloss", d, "sama merkitys" if d == "id." else "")
            elif ch.tag in ("GeographicalUsage", "Source"):
                self.add("abbr", text(ch), ch.get("fullName") or "")
            elif ch.tag == "Attestation":
                self.add("", text(ch))
            elif ch.tag in ("Ptr", "SeeAlso"):
                self.add("word", text(ch))
            elif ch.tag in ("Reference", "ReferenceBlock"):
                pass
            else:
                self.walk(ch)
            self.plain(ch.tail or "")
        return self

    def done(self):
        out = self.out
        if out and out[0]["k"] == "":
            out[0]["t"] = out[0]["t"].lstrip()
        if out and out[-1]["k"] == "":
            out[-1]["t"] = out[-1]["t"].rstrip()
        return [s for s in out if s["t"]]


def spans(el, abbrs, keep=False):
    return Spans(abbrs, keep).walk(el).done()


def plain_of(sp):
    return "".join(s["t"] for s in sp)


def first_of(ft, abbrs):
    if ft is None:
        return []
    for t in ft.iter("FreeTopic"):
        if t.get("type") == "attestation":
            items = []
            for ch in t.iter():
                if ch.tag == "Source":
                    items.append([ch, ""])
                elif ch.tag == "Attestation":
                    if items and not items[-1][1]:
                        items[-1][1] = text(ch)
                    else:
                        items.append([None, text(ch)])
            out = Spans(abbrs, False)
            for i, (src, year) in enumerate(items):
                if i:
                    out.add("", ", ")
                if src is not None:
                    full = src.get("fullName") or ""
                    out.add("abbr", short(full) if full else text(src), full)
                    if year:
                        out.add("", " ")
                out.add("", year)
            return out.done()
    return []


def spread_of(ft, abbrs):
    if ft is None:
        return []
    for t in ft.iter("FreeTopic"):
        if t.get("type") != "dialectdistr":
            continue
        out = Spans(abbrs, False)
        raw = t.text or ""
        parts = [(raw, None)]
        for ch in t:
            parts.append((None, ch))
            parts.append((ch.tail or "", None))
        for s, ch in parts:
            if ch is not None:
                if ch.tag == "GeographicalUsage":
                    prev = next((x for x in reversed(out.out) if x["t"].strip()), None)
                    if prev and prev["k"] == "place":
                        while out.out and out.out[-1]["k"] == "" and not out.out[-1]["t"].strip():
                            out.out.pop()
                        out.add("", ", ")
                    out.add("place", short(ch.get("fullName") or "") or text(ch), ch.get("fullName") or "")
                else:
                    out.walk(ch)
                continue
            for piece in re.split(r"(,|;)", s):
                p = piece.strip()
                if p in (",", ";"):
                    out.add("", p + " ")
                    continue
                if not p:
                    out.add("", piece)
                    continue
                if p in SPREAD:
                    out.add("", " " + SPREAD[p] + " ")
                    continue
                m = re.fullmatch(r"(paik\.|etup\.|laajalti|ositt\.)?\s*([a-zäö]+)murt\.", p)
                if m and m.group(2) in DIALECTS:
                    pre = SPREAD.get(m.group(1) or "", m.group(1) or "")
                    out.add("", f" {pre} {DIALECTS[m.group(2)]}murteissa ".replace("  ", " "))
                    continue
                out.plain(" " + piece + " ")
        sp = out.done()
        for s in sp:
            if s["k"] == "":
                s["t"] = re.sub(r"\s+([,;])", r"\1", re.sub(r"\s+", " ", s["t"]))
        if sp and sp[0]["k"] == "":
            sp[0]["t"] = sp[0]["t"].lstrip()
        return [s for s in sp if s["t"]]
    return []


def depth_of(langs):
    d = 0
    for full in langs:
        f = full.lower()
        for level, keys in DEPTH:
            if any(k in f for k in keys):
                d = max(d, level)
    return d


def cognates(block, abbrs):
    out = []
    for c in block.findall("Cognate"):
        langs = c.findall("Language")
        if not langs:
            continue
        words = []
        for wc in c.findall("WordCtn"):
            w = wc.find("Word")
            if w is None:
                continue
            d = wc.find("Definition")
            g = text(d) if d is not None and d.get("type") != "id" else ""
            words.append({"w": text(w), "g": g})
        if not words:
            continue
        out.append({"lang": ", ".join(short(l.get("fullName") or text(l)) for l in langs),
                    "full": ", ".join(l.get("fullName") or text(l) for l in langs),
                    "words": words,
                    "doubt": any(l.get("question") == "1" for l in langs) or c.get("question") == "1"})
    return out


def chain_of(ety):
    lead = (ety.text or "").strip().lstrip("?").strip()
    if not lead.startswith("<"):
        return []
    groups, cur, between = [], None, ""
    for ch in ety:
        if ch.tag == "Language":
            if cur is None or cur["words"]:
                cur = {"langs": [], "full": [], "words": [], "before": between}
                groups.append(cur)
                between = ""
            cur["langs"].append(short(ch.get("fullName") or text(ch)))
            cur["full"].append(ch.get("fullName") or text(ch))
        elif ch.tag == "Word" and cur is not None:
            star = "*" if between.rstrip().endswith("*") else ""
            cur["words"].append({"w": star + text(ch), "g": ""})
            cur["mid"] = cur.get("mid", "") + between
            between = ""
        elif ch.tag == "Definition" and cur is not None and cur["words"]:
            d = text(ch)
            if d != "id.":
                cur["words"][-1]["g"] = d
        between += ch.tail or ""
    out = []
    for i, g in enumerate(groups):
        if not g["words"]:
            continue
        if i == 0 or re.search(r"<|sanasta|lähtöisin|alk\.", g["before"] + g.get("mid", "")):
            out.append({"lang": ", ".join(g["langs"]), "full": ", ".join(g["full"]), "words": g["words"][:2],
                        "doubt": False})
    return list(reversed(out))


def kind_of_other(story_text):
    t = story_text.lower()
    for key, kind in OTHER_KINDS:
        if t.startswith(key):
            return kind
    return ""


def ssa_article(e, abbrs):
    aid = e.get("id")
    hc = e.find(".//HeadwordCtn")
    head = text(hc.find("Headword"))
    m = re.search(r"(\d+)$", aid)
    art = {"id": aid, "book": "SSA", "head": head, "hom": int(m.group(1)) if m else 0, "url": etym_url(aid),
           "kind": "", "doubt": False, "depth": -1, "chain": [], "story": [], "first": [], "since": "",
           "spread": [], "derived": [], "near": [], "far": [], "notes": [], "gloss": ""}
    wi = hc.find("FreeTopic")
    art["first"] = first_of(wi, abbrs)
    art["spread"] = spread_of(wi, abbrs)
    words = [head]
    for v in hc.iter("Variant"):
        words.append(text(v))
    for db in e.iter("DerivationBlock"):
        kids = list(db)
        for i, ch in enumerate(kids):
            if ch.tag != "Derivation":
                continue
            info = kids[i + 1] if i + 1 < len(kids) and kids[i + 1].tag == "FreeTopic" else None
            note = Spans(abbrs, False)
            if info is not None:
                for t in info.iter("FreeTopic"):
                    if t.get("type") == "explanation":
                        note.plain(text(t) + " ")
            note = note.done()
            d = {"word": text(ch), "first": first_of(info, abbrs), "note": note}
            if d["word"].startswith("-") or d["word"].endswith("-"):
                continue
            art["derived"].append(d)
            words.append(d["word"])
    far_langs = []
    far_doubt = False
    loan = None
    done = set()

    def tell(el):
        done.add(id(el))
        sp = spans(el, abbrs)
        if plain_of(sp).strip(" .—–-"):
            art["story"].append(sp)

    for box in e.findall("div") or [e]:
        told = False
        for ch in box.iter():
            if ch.tag == "Etymology":
                tell(ch)
                told = True
                if ch.get("type") == "loan" and loan is None:
                    loan = ch
            elif ch.tag == "CognateBlock" and id(ch) not in done:
                for x in ch.iter():
                    done.add(id(x))
                if told and art["story"]:
                    art["story"][-1] = art["story"][-1] + [{"k": "", "t": " "}] + spans(ch, abbrs)
                    continue
                cs = cognates(ch, abbrs)
                if ch.get("relation") == "distant":
                    art["far"] += cs
                    far_doubt = far_doubt or ch.get("question") == "1"
                    far_langs += [l.get("fullName") or "" for c in ch.findall("Cognate") for l in c.findall("Language")]
                else:
                    art["near"] += cs
                for fc in ch.iter("FreeComment"):
                    if fc.get("type") == "cognategrpinfo":
                        tell(fc)
    if loan is not None:
        art["kind"] = "lainasana"
        art["chain"] = chain_of(loan)
        lead = (loan.text or "").strip()
        art["doubt"] = lead.startswith("?") or not art["chain"]
    elif art["far"]:
        art["kind"] = "perintösana"
        art["depth"] = depth_of(far_langs)
        art["doubt"] = far_doubt
    else:
        first = next((s for s in (e.iter("Etymology")) if s.get("type") == "other"), None)
        art["kind"] = kind_of_other(plain_of(spans(first, abbrs))) if first is not None else ""
        if not art["kind"] and art["near"] and not art["story"]:
            art["kind"] = "itämerensuomalainen sana"
            art["depth"] = 0
    return art, words


def sses_article(e, abbrs):
    aid = e.get("id")
    hc = e.find("HeadwordCtn")
    head = text(hc.find("Headword"))
    hn = hc.find("HomographNumber")
    art = {"id": aid, "book": "SSES", "head": head, "hom": int(text(hn) or 0) if hn is not None else 0,
           "url": etym_url(aid), "kind": "", "doubt": False, "depth": -1, "chain": [], "story": [], "first": [],
           "since": text(hc.find("Attestation")), "spread": [], "derived": [], "near": [], "far": [],
           "notes": [], "gloss": text(hc.find("Definition"))}
    words = [head]
    for v in e.iter("Variant"):
        words.append(text(v))
    for dc in e.iter("DerivationCtn"):
        gloss = text(dc.find("Definition"))
        d = {"word": text(dc.find("Derivation")), "first": [], "note": [{"k": "gloss", "t": gloss}] if gloss else [],
             "since": text(dc.find("Attestation"))}
        art["derived"].append(d)
        words.append(d["word"])
    loan = None
    for ety in e.iter("Etymology"):
        sp = spans(ety, abbrs)
        if plain_of(sp).strip():
            art["story"].append(sp)
        if ety.get("type") in ("loan", "indirectloan") and loan is None:
            loan = ety
    if loan is not None:
        art["kind"] = "lainasana"
        art["chain"] = chain_of(loan)
        art["doubt"] = loan.get("doubt") not in (None, "0")
    else:
        art["kind"] = kind_of_other(plain_of(art["story"][0])) if art["story"] else ""
    return art, words


def nsls(e, abbrs):
    hc = e.find("HeadwordCtn")
    head = text(hc.find("Headword"))
    gloss = text(hc.find("Definition"))
    art = None
    ec = e.find("EtymologyCtn")
    if ec is not None and ec.find("Etymology") is not None:
        aid = e.get("id")
        ety = ec.find("Etymology")
        paras = ety.findall("p") or [ety]
        story = [sp for sp in (spans(p, abbrs, keep=True) for p in paras) if sp]
        label = text(ec.find("label/Source"))
        kind = label
        if label.endswith("lainasana"):
            kind = "lainasana"
        art = {"id": aid, "book": "KS", "head": head, "hom": int(hc.find("Headword").get("homographNumber") or 0),
               "url": etym_url(aid), "kind": kind, "label": label, "doubt": False, "depth": -1, "chain": [],
               "story": story, "first": [], "since": "", "spread": [], "derived": [], "near": [], "far": [],
               "notes": [], "gloss": gloss, "credit": text(ec.find("Source[@style='author']"))}
    targets = []
    for ptr in e.iter("Ptr"):
        href = ptr.get(XLINK) or ""
        if href.startswith("KSSA_"):
            href = "SSA_" + href[5:]
        if href.startswith(("SSA_", "SSES_")):
            targets.append(href)
    return head, gloss, art, targets


def notes(e, abbrs):
    out = []
    for ec in e.iter("EtymologyCtn"):
        ety = ec.find("Etymology")
        if ety is None:
            continue
        sp = spans(ety, abbrs, keep=True)
        if sp:
            out.append({"text": sp, "source": text(ec.find("Source"))})
    return out


def main(ses, abbr_html, out_path):
    abbrs = load_abbrs(abbr_html)
    arts = {}
    words = defaultdict(dict)
    refs = []

    def link(word, aid, gloss=""):
        word = word.strip()
        if not word or word.startswith("-") or word.endswith("-"):
            return
        prev = words[word].get(aid)
        if prev is None or (gloss and not prev):
            words[word][aid] = gloss

    for f in sorted(glob.glob(os.path.join(ses, "SSA", "*.xml"))):
        for e in ET.parse(f).iter("DictionaryEntry"):
            if e.get("style") == "ref":
                head = text(e.find(".//Headword"))
                for p in e.iter("Ptr"):
                    if (p.get(XLINK) or "").startswith("SSA_"):
                        refs.append((head, p.get(XLINK)))
                continue
            art, ws = ssa_article(e, abbrs)
            arts[art["id"]] = art
            for w in ws:
                link(w, art["id"])
    for e in ET.parse(os.path.join(ses, "SSES", "sses.xml")).iter("DictionaryEntry"):
        if e.find("HeadwordCtn") is None:
            continue
        art, ws = sses_article(e, abbrs)
        arts[art["id"]] = art
        for w in ws:
            link(w, art["id"], art["gloss"] if w == art["head"] else "")
    extra = os.path.join(ses, "Täydennysaineisto")
    for f in sorted(glob.glob(os.path.join(extra, "*kommentit.xml"))):
        for e in ET.parse(f).iter("DictionaryEntry"):
            aid = "SSA_" + e.get("id", "").removeprefix("KSSA_")
            if aid in arts:
                arts[aid]["notes"] += notes(e, abbrs)
    for f in sorted(glob.glob(os.path.join(extra, "etymJulk*.xml"))):
        for e in ET.parse(f).iter("DictionaryEntry"):
            head, gloss, art, targets = nsls(e, abbrs)
            if art:
                arts[art["id"]] = art
                link(head, art["id"], gloss)
            for t in targets:
                if t in arts:
                    link(head, t, gloss if arts[t]["head"] == head else "")
    for head, t in refs:
        if t in arts:
            link(head, t)

    used = defaultdict(list)
    for w, by in words.items():
        for aid, gloss in by.items():
            used[aid].append({"word": w, "gloss": gloss})
    stats = defaultdict(int)
    with open(out_path, "w", encoding="utf-8") as out:
        for aid, art in arts.items():
            if aid not in used:
                continue
            art["words"] = used[aid]
            stats[art["book"]] += 1
            stats[art["kind"] or "(no kind)"] += 1
            out.write(json.dumps(art, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(len(arts), "articles,", len(words), "words")
    for k, v in sorted(stats.items(), key=lambda x: -x[1]):
        print(f"  {k}: {v}")


if __name__ == "__main__":
    main(*sys.argv[1:])
