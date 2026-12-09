#!/usr/bin/env python3
"""Guess a word's Kotus inflection type (e.g. "9*A") from its ending, learnt from typed words.

  guess_type.py eval  <typed.tsv>...            accuracy on held-out Kotus words and on
                                                Wiktionary's dialectal/archaic words
  guess_type.py guess <typed.tsv>... -- <words>  words: lines of "word<TAB>v|n", prints
                                                "word<TAB>type<TAB>confidence"

typed.tsv files are in the Kotus format (sources/kotus.tsv, sources/kaikki.tsv).
"""
import random
import re
import sys
from collections import Counter, defaultdict

MAX_SUFFIX = 7
MIN_SEEN = 2  # an ending must be seen this often to count
VOWELS = "aeiouyäöå"
DIPHTHONG = re.compile(r"[aeiouyäö]{1,2}")


def syllables(w):
    """Rough syllable count: vowel runs, a run of three or more being two syllables."""
    n = 0
    for run in re.findall(f"[{VOWELS}]+", w):
        n += 1 if len(run) <= 2 and (len(run) < 2 or run[0] == run[1] or run in DIPHS) else 2
    return n


DIPHS = {"ai", "ei", "oi", "ui", "yi", "äi", "öi", "au", "eu", "iu", "ou", "ey", "iy", "äy", "öy",
         "ie", "uo", "yö"}


def word_class(pos):
    """'v' for verbs, 'n' for nouns and adjectives, None for words that do not inflect."""
    p = pos.lower()
    if "verbi" in p or p.startswith("v."):
        return "v"
    if any(x in p for x in ("substantiivi", "adjektiivi", "numeraali", "pronomini")) or p.split(",")[0].strip() in (
            "s.", "a.", "n.", "lukus.", "pron."):
        return "n"
    return None


def first_type(infl):
    """'7*E, (5)' -> '7*E'; '(9)' -> '9'; '' or 99+ -> None."""
    m = re.match(r"\s*\(?\s*(?:mon\.\s*)?(\d+)(\*\(?([A-M])\)?)?", infl)
    if not m or not 1 <= int(m.group(1)) <= 78:
        return None
    return m.group(1) + (f"*{m.group(3)}" if m.group(3) else "")


def load(paths):
    rows = []
    for p in paths:
        for line in open(p, encoding="utf-8-sig"):
            c = line.rstrip("\n").split("\t")
            if len(c) < 4 or c[0] == "Hakusana":
                continue
            word, cls, t = c[0].strip().lower(), word_class(c[2]), first_type(c[3])
            if cls and t and " " not in word:
                rows.append((word, cls, t, c[4] if len(c) > 4 else ""))
    return rows


class Guesser:
    def __init__(self, rows):
        # (class, syllable bucket or None, ending) -> Counter of types
        self.seen = defaultdict(Counter)
        for w, cls, t, _ in rows:
            for k in range(1, min(MAX_SUFFIX, len(w)) + 1):
                end = w[-k:]
                self.seen[(cls, None, end)][t] += 1
                self.seen[(cls, min(syllables(w), 4), end)][t] += 1

    def guess(self, word, cls):
        """(type, confidence, longest ending used): every ending votes with its type shares,
        weighted by its length, the syllable-specific count twice as much as the general one."""
        w = word.lower()
        syl = min(syllables(w), 4)
        score, deepest = Counter(), 0
        for k in range(1, min(MAX_SUFFIX, len(w)) + 1):
            for key, weight in (((cls, syl, w[-k:]), 1.0), ((cls, None, w[-k:]), 0.5)):
                c = self.seen.get(key)
                if c and (total := sum(c.values())) >= MIN_SEEN:
                    for t, n in c.items():
                        score[t] += weight * k * n / total
                    deepest = k
        if not score:
            return None, 0.0, 0
        t, s = score.most_common(1)[0]
        return t, s / sum(score.values()), deepest


def report(name, guesser, test):
    buckets = [(0.8, "≥80%"), (0.6, "60–80%"), (0.4, "40–60%"), (0.0, "<40%")]
    stats = {b: [0, 0] for b, _ in buckets}
    for w, cls, t, _ in test:
        g, conf, _ = guesser.guess(w, cls)
        b = next(b for b, _ in buckets if conf >= b)
        stats[b][0] += 1
        stats[b][1] += g == t
    total = sum(s[0] for s in stats.values())
    right = sum(s[1] for s in stats.values())
    print(f"{name}: {right}/{total} right ({100 * right / total:.1f}%)")
    for b, label in buckets:
        n, r = stats[b]
        if n:
            print(f"  confidence {label:>7}: {n:>6} words ({100 * n / total:4.1f}%), {100 * r / n:5.1f}% right")


def evaluate(paths):
    rows = load(paths)
    kotus = [r for r in rows if not r[3]]
    extra = [r for r in rows if r[3]]
    random.seed(1)
    random.shuffle(kotus)
    held = kotus[: len(kotus) // 10]
    held_words = {r[0] for r in held}
    old = [r for r in extra if any(x in r[3] for x in ("vanh.", "murt.", "run."))]
    old_words = {r[0] for r in old}
    train = [r for r in rows if r[0] not in held_words and r[0] not in old_words]
    g = Guesser(train)
    report("held-out Kotus words", g, held)
    report("Wiktionary's dialectal/archaic words", g, old)
    wrong = Counter()
    for w, cls, t, _ in old:
        got = g.guess(w, cls)[0]
        if got != t:
            wrong[(t, got)] += 1
    print("most common mistakes on those (right -> guessed):",
          ", ".join(f"{a}->{b} ×{n}" for (a, b), n in wrong.most_common(12)))


def guess(paths, words_path):
    g = Guesser(load(paths))
    for line in open(words_path):
        w, cls = line.rstrip("\n").split("\t")
        t, conf, _ = g.guess(w, cls)
        print(f"{w}\t{t or ''}\t{conf:.2f}")


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == "eval":
        evaluate(args)
    elif cmd == "guess":
        i = args.index("--")
        guess(args[:i], args[i + 1])
