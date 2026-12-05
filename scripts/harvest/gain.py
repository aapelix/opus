import json

have = set()
for l in open("../fiwikt.jsonl"):
    e = json.loads(l)
    if any(s["kind"] == "def" and s["examples"] for s in e["senses"]): have.add(e["word"].lower())
new = {json.loads(l)["lemma"].lower() for l in open("../../data/examples.jsonl")}
kot = {l.split("\t")[0].strip().lower() for l in open("../../sources/kotus.tsv").readlines()[1:]}
print(len(kot), "Kotus lemmas;", len(have & kot), "have a Wiktionary example;",
      len(new & kot), "get a corpus sentence;", len((new & kot) - have), "gain their first example")
