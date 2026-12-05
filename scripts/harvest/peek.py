import collections
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1]).getroot()
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 30
loc = lambda t: t.rsplit("}", 1)[-1]

print("tags:", collections.Counter(loc(e.tag) for e in root.iter()).most_common(40))
shown = 0
def walk(e, path):
    global shown
    if shown >= limit:
        return
    path = path + [loc(e.tag)]
    txt = (e.text or "").strip()
    if len(txt) > 40:
        print("/".join(path[-5:]), "→", txt[:220])
        shown += 1
    for c in e:
        walk(c, path)
walk(root, [])
