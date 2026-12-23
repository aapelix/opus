#!/usr/bin/env python3
"""Picks the most common Finnish names for the random generator.

usage: names.py <etunimitilasto.xlsx> <sukunimitilasto.xlsx> <kunnat.csv> <names.txt>

The names are from the Digital and Population Data Services Agency
(https://www.avoindata.fi/data/fi/dataset/none) and the municipalities from
the national code server (https://koodistot.suomi.fi, jhs/kunta_1), both under
CC BY 4.0.
"""

import csv
import re
import sys
import textwrap
import xml.etree.ElementTree as xml
import zipfile

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
FIRST = 500
LAST = 1000


def text(node):
    return "".join(t.text or "" for t in node.iter(NS + "t"))


def column(path, sheet):
    """Gives the first column of a sheet, without its title."""
    with zipfile.ZipFile(path) as z:
        shared = [text(s) for s in xml.fromstring(z.read("xl/sharedStrings.xml")).iter(NS + "si")]
        names = [s.get("name") for s in xml.fromstring(z.read("xl/workbook.xml")).iter(NS + "sheet")]
        root = xml.fromstring(z.read(f"xl/worksheets/sheet{names.index(sheet) + 1}.xml"))
    cells = [next(row.iter(NS + "c")) for row in root.iter(NS + "row")]
    return [shared[int(c.find(NS + "v").text)] if c.get("t") == "s" else text(c) for c in cells][1:]


def main(first, last, places, out):
    fits = re.compile(r"[A-ZÅÄÖ][a-zåäö]+(-[A-ZÅÄÖ][a-zåäö]+)?").fullmatch
    with open(places, encoding="utf-8-sig") as f:
        towns = sorted(row["PREFLABEL_FI"].removesuffix("n kunta") for row in csv.DictReader(f))
    lists = {
        "mies": [n for n in column(first, "Miehet ens") if fits(n)][:FIRST],
        "nainen": [n for n in column(first, "Naiset ens") if fits(n)][:FIRST],
        "sukunimi": [n for n in column(last, "Nimet") if fits(n)][:LAST],
        "kunta": [n for n in towns if fits(n)],
    }
    with open(out, "w", encoding="utf-8") as f:
        f.write("# Common names, the most common first, and all municipalities. scripts/names.py makes this file.\n")
        for name, words in lists.items():
            f.write(f"\n[{name}]\n{textwrap.fill(' '.join(words), 120, break_on_hyphens=False)}\n")


if __name__ == "__main__":
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(*sys.argv[1:])
