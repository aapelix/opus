#!/usr/bin/env python3
"""Example sentences from Finlex statutes and Eduskunta plenary minutes (both CC BY 4.0).

  sentences.py fetch-finlex 1995 2025     download statutes (cached in raw/finlex/)
  sentences.py fetch-eduskunta 2024       download plenary minutes of one year (cached in raw/eduskunta/)
  sentences.py extract                    raw/* -> sentences.jsonl (split, filtered, deduped)
  sentences.py try finlex|eduskunta FILE  show what one file yields, and why sentences are rejected
No LLM, no machine translation: only regexes and word lists.
"""
import gzip
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

UA = "sana/0.1 (hello@aapelix.dev)"
RAW = Path("raw")
FINLEX = "https://opendata.finlex.fi/finlex/avoindata/v1"
EDUSKUNTA = "https://avoindata.eduskunta.fi/api/v1/tables/VaskiData/rows"
PER_DOC = {"finlex": 4, "eduskunta": 40}
FINLEX_LIMIT = 10

INVIS = dict.fromkeys(map(ord, "\u00ad\u200b\u200c\u200d\u2060\ufeff"))

# ───────────────────────────── download ─────────────────────────────
def get(url, accept="application/json"):
    for attempt in range(6):
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept, "Accept-Encoding": "gzip"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
                return gzip.decompress(data) if r.headers.get("Content-Encoding") == "gzip" else data
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code != 429 and e.code < 500:
                raise SystemExit(f"HTTP {e.code} for {url}")
            try:
                wait = int(e.headers.get("Retry-After", ""))
            except ValueError:
                wait = 5 * (attempt + 1)
            time.sleep(wait)
        except OSError:
            time.sleep(5 * (attempt + 1))
    raise SystemExit(f"giving up on {url}")


def fetch_finlex(y0, y1):
    d = RAW / "finlex"
    d.mkdir(parents=True, exist_ok=True)
    for year in range(y0, y1 + 1):
        last, got = None, 0
        while True:
            q = (f"{FINLEX}/akn/fi/act/statute/list?format=json&limit={FINLEX_LIMIT}&startYear={year}&endYear={year}"
                 f"&langAndVersion=fin%40&typeStatute=act")
            if last:
                q += "&lastSeen=" + urllib.parse.quote(last, safe="/@")
            page = json.loads(get(q) or b"[]")
            for it in page:
                m = re.search(r"/statute/(\d+)/(\d+)/fin@", it["akn_uri"])
                if not m:
                    continue
                out = d / f"{m[1]}_{m[2]}.xml"
                if not out.exists():
                    xml = get(f"{FINLEX}/akn/fi/act/statute/{m[1]}/{m[2]}/fin%40", "application/xml")
                    if xml:
                        out.write_bytes(xml)
                    time.sleep(0.2)
                got += 1
            if len(page) < FINLEX_LIMIT:
                break
            last = "/akn/" + page[-1]["akn_uri"].split("/akn/", 1)[1]
        print(year, got, "statutes", flush=True)


def fetch_eduskunta(year, max_miss=5):
    d = RAW / "eduskunta"
    d.mkdir(parents=True, exist_ok=True)
    n = miss = 0
    while miss < max_miss:
        n += 1
        out = d / f"PTK_{n}_{year}.xml"
        if out.exists():
            miss = 0
            continue
        q = EDUSKUNTA + "?" + urllib.parse.urlencode(
            {"perPage": 10, "page": 0, "columnName": "Eduskuntatunnus", "columnValue": f"PTK {n}/{year} vp"})
        rows = json.loads(get(q) or b"{}").get("rowData", [])
        fi = [r[1] for r in rows if "Record_fi" in r[1][:800]]  # the Finnish record, not the Swedish one
        if not fi:
            miss += 1
            continue
        miss = 0
        out.write_text(fi[-1], encoding="utf8")
        time.sleep(0.3)
    print(year, n - max_miss, "minutes")


# ───────────────────────────── XML → paragraphs ─────────────────────────────
def local(tag):
    return tag.rsplit("}", 1)[-1]

def text_of(e):
    return re.sub(r"\s+", " ", "".join(e.itertext()).translate(INVIS)).strip()


def finlex_paragraphs(root):
    """(source label, [paragraph]) of one statute. Signatures (names!) are skipped."""
    num = next((text_of(e) for e in root.iter() if local(e.tag) == "docNumber"), "")
    body = next((e for e in root.iter() if local(e.tag) == "body"), None)

    def walk(e):
        if local(e.tag) == "signature" or e.get("name") in ("signatures", "conclusions"):
            return
        if local(e.tag) == "p":
            yield text_of(e), False
            return
        for c in e:
            yield from walk(c)

    return f"Finlex, säädös {num}", (walk(body) if body is not None else [])


def eduskunta_paragraphs(root):
    """(source label, [(paragraph, spoken by the chair)]) of one plenary minutes document."""
    tunnus = date = ""
    for e in root.iter():
        for k, v in e.attrib.items():
            if k.endswith("}eduskuntaTunnus") and not tunnus:
                tunnus = v
            elif k.endswith("}laadintaPvm") and not date:
                date = v
    y, m, d = (date.split("-") + ["", "", ""])[:3]
    when = f"{int(d)}.{int(m)}.{y}" if d else ""

    def walk(e, chair):
        if local(e.tag) == "KappaleKooste":
            yield text_of(e), chair
            return
        for c in e:
            yield from walk(c, chair or local(e.tag) == "PuheenjohtajaRepliikki" or local(c.tag) == "PuheenjohtajaRepliikki")

    return f"Eduskunnan täysistunto {when} ({tunnus})", walk(root, False)


# ───────────────────────────── sentences ─────────────────────────────
ABBR = {"esim", "mm", "ns", "jne", "n", "ym", "yms", "vrt", "ks", "ts", "eli", "eaa", "tms", "nk", "ent", "prof",
        "tri", "kok", "puh", "os", "klo", "pvm", "ao", "em", "ko", "vp", "kts", "mon", "ma", "to", "pe", "la", "su"}
BOUND = re.compile(r'([.!?]["»)]?)\s+(?=[A-ZÅÄÖ"«(])')


def split_sentences(text):
    out, start = [], 0
    for m in BOUND.finditer(text):
        end = m.end(1)
        if text[m.start(1)] == ".":
            prev = re.search(r"(\w+)\.[\"»)]?$", text[start:end])
            if prev and (prev.group(1).lower() in ABBR or len(prev.group(1)) == 1):
                continue
        out.append(text[start:end].strip())
        start = m.end()
    out.append(text[start:].strip())
    return [s for s in out if s]


BAD_CHARS = re.compile(r"[0-9()\[\]§%/:;\"«»”“’‘„*#@=<>_|&€$+…]")
SWEDISH = {"och", "att", "jag", "på", "för", "är", "det", "vi", "ni", "som", "med", "ledamöter", "ärade", "inte",
           "av", "om", "den", "en", "ett", "har", "kommer", "till", "ska", "skall"}
BOILER = ("tulee voimaan", "kumotaan", "voimaantulo")


def reject(s, least=6):
    """Reason a sentence is unusable as a dictionary example, or None. Deterministic, no model."""
    words = s.split()
    if not least <= len(words) <= 20:
        return "length"
    if not s[0].isupper() or s[-1] not in ".!?":
        return "shape"
    if BAD_CHARS.search(s) or ".." in s:
        return "symbols/digits"
    if any(w[:1].isupper() for w in words[1:]):
        return "proper name"
    low = [w.strip(".,!?").lower() for w in words]
    if sum(w in SWEDISH for w in low) >= 2 or "å" in s.lower():
        return "not finnish"
    if any(b in s.lower() for b in BOILER):
        return "boilerplate"
    return None


def sentences_of(paragraphs, source, kind, why=None, skip_chair=False):
    out = []
    for para, chair in paragraphs:
        for s in split_sentences(para):
            r = reject(s) or ("chair" if skip_chair and chair else None)
            if r:
                if why is not None:
                    why[r] += 1
                continue
            out.append({"text": s, "source": source, "kind": kind, "chair": chair})
    return out


def load(kind, path):
    root = ET.parse(path).getroot() if kind == "finlex" else ET.fromstring(Path(path).read_text(encoding="utf8"))
    src, paras = (finlex_paragraphs if kind == "finlex" else eduskunta_paragraphs)(root)
    return src, list(paras)


def extract(out="sentences.jsonl"):
    seen, stats, why = set(), Counter(), Counter()
    with open(out, "w", encoding="utf8") as f:
        for kind in ("finlex", "eduskunta"):
            for p in sorted((RAW / kind).glob("*.xml")):
                try:
                    src, paras = load(kind, p)
                except ET.ParseError:
                    stats["unparsable"] += 1
                    continue
                kept = 0
                for rec in sentences_of(paras, src, kind, why):
                    key = rec["text"].lower()
                    if key in seen or kept >= PER_DOC[kind]:
                        continue
                    seen.add(key)
                    kept += 1
                    stats[kind] += 1
                    f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    print(dict(stats))
    print("rejected:", dict(why))


if __name__ == "__main__":
    cmd, *a = sys.argv[1:]
    if cmd == "fetch-finlex":
        fetch_finlex(int(a[0]), int(a[1]))
    elif cmd == "fetch-eduskunta":
        fetch_eduskunta(int(a[0]))
    elif cmd == "extract":
        extract()
    elif cmd == "try":
        src, paras = load(a[0], a[1])
        why = Counter()
        got = sentences_of(paras, src, a[0], why)
        print(src, "-", len(got), "sentences kept; rejected:", dict(why))
        for r in got:
            print(("[chair] " if r["chair"] else "") + r["text"])
    elif cmd == "clean":
        n = k = 0
        with open(a[0], encoding="utf8") as f, open(a[1], "w", encoding="utf8") as o:
            for line in f:
                r = json.loads(line)
                n += 1
                r["text"] = r["text"].translate(INVIS)
                if not reject(r["text"]):
                    o.write(json.dumps(r, ensure_ascii=False) + "\n")
                    k += 1
        print(n, "->", k)
