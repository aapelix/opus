import bz2
import re
import sys
import xml.etree.ElementTree as ET

kotus_path, dump, *titles = sys.argv[1:]
kotus = {l.split('\t')[0].strip().lower() for l in open(kotus_path, encoding='utf8').readlines()[1:]}
want = set(titles)
found = real = 0
for _, el in ET.iterparse(bz2.open(dump), events=('end',)):
    if el.tag.endswith('}page'):
        title = el.findtext('{*}title') or ''
        rev = el.find('{*}revision/{*}text')
        text = (rev.text or '') if rev is not None else ''
        if title in want:
            open(f'sample_{title}.wiki', 'w', encoding='utf8').write(text)
        if title.lower() in kotus and '==Suomi==' in text:
            found += 1
            sec = re.split(r'\n==[^=]', text.split('==Suomi==', 1)[1], maxsplit=1)[0]
            defs = [re.sub(r"\{\{[^}]*\}\}|\[\[|\]\]|'''|''", '', l[2:]).strip()
                    for l in sec.splitlines() if l.startswith('# ')]
            if any(len(d) > 12 for d in defs):
                real += 1
        el.clear()
print(f"{found} on fi.wiktionary, {real} with a real-looking definition")
