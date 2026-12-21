// Package spell finds misspelled words in Finnish text, with the dictionary
// and no AI.
package spell

import (
	"cmp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/thesaurus"
)

// Issue is a part of a text that seems wrong. Start and End count UTF-16
// code units, as JavaScript counts them. Kind is "typo" for a word not in the
// dictionary, "case" for a name written in lower case and "repeat" for a word
// written twice, where the one fix, "", drops the second.
type Issue struct {
	Start int      `json:"start"`
	End   int      `json:"end"`
	Kind  string   `json:"kind"`
	Fixes []string `json:"fixes"`
}

const (
	maxFixes = 5
	// maxFixed is how many different unknown words of a text get fixes.
	maxFixed = 40
	// sure is the most a fix of a capitalised word may cost for the word to
	// count as a typo and not a name.
	sure = 2
)

// common are words the dictionary lacks: forms of the negative verb and
// abbreviations, which may stand with or without a full stop.
var common = func() map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields("en et ei emme ette eivät älä älköön älkäämme älkää älkööt") {
		for _, c := range []string{"", "kä", "kö", "hän", "pä", "köhän", "kään"} {
			out[w+c] = true
		}
	}
	for _, w := range strings.Fields("esim jne mm ym yms ks kts ns nk vrt ts tms jms em ao ko huom vs klo puh os ry oy oyj tri prof dos eaa jaa ekr jkr kpl krs alk lk vt ma ti ke to pe la su jäl") {
		out[w] = true
	}
	return out
}()

type checker struct {
	ix     *dict.Index
	weight []uint16
	known  map[string]bool
	fixes  map[string][]fix
}

type fix struct {
	word   string
	cost   int
	weight uint16
}

// Check finds the issues of a text, in order. weight ranks words by how
// common they are, by dictionary id.
func Check(ix *dict.Index, weight []uint16, text string) []Issue {
	c := &checker{ix: ix, weight: weight, known: map[string]bool{}, fixes: map[string][]fix{}}
	out := []Issue{}
	units := counter(text)
	add := func(from, to int, kind string, fixes []string) {
		out = append(out, Issue{units(from), units(to), kind, fixes})
	}
	last, lastEnd := "", 0
	for _, w := range thesaurus.Words(text) {
		word := text[w[0]:w[1]]
		key := morph.Norm(word)
		if key == last && strings.TrimFunc(text[lastEnd:w[0]], unicode.IsSpace) == "" && !strings.Contains(text[lastEnd:w[0]], "\n") && c.isKnown(key) {
			add(lastEnd, w[1], "repeat", []string{""})
			lastEnd = w[1]
			continue
		}
		last, lastEnd = key, w[1]
		if glued(text, w[0], w[1]) {
			continue
		}
		for _, p := range parts(c, word, key) {
			from, to := w[0]+p[0], w[0]+p[1]
			if kind, fixes := c.check(text, from, to); kind != "" {
				add(from, to, kind, fixes)
			}
		}
	}
	return out
}

// counter returns a function that turns byte offsets of text into UTF-16
// offsets.
func counter(text string) func(int) int {
	at, units := 0, 0
	return func(to int) int {
		if to < at {
			at, units = 0, 0
		}
		for at < to {
			r, n := utf8.DecodeRuneInString(text[at:])
			at += n
			units += utf16.RuneLen(r)
		}
		return units
	}
}

// parts splits a hyphenated word not in the dictionary into its parts, so
// each part is checked on its own.
func parts(c *checker, word, key string) [][2]int {
	if !strings.Contains(word, "-") || c.isKnown(key) {
		return [][2]int{{0, len(word)}}
	}
	var out [][2]int
	from := 0
	for i, r := range word + "-" {
		if r == '-' {
			if i > from {
				out = append(out, [2]int{from, i})
			}
			from = i + 1
		}
	}
	return out
}

// check returns what is wrong with the word text[from:to], if anything.
func (c *checker) check(text string, from, to int) (string, []string) {
	word := text[from:to]
	if morph.Runes(word) < 2 || upperInside(word) || foreign(word) {
		return "", nil
	}
	key := morph.Norm(word)
	capital := morph.StartsUpper(word)
	if c.isKnown(key) {
		if name, ok := c.name(key); ok && !capital {
			return "case", []string{name}
		}
		return "", nil
	}
	if capital && !sentenceStart(text, from) {
		return "", nil
	}
	fixes := c.fixesOf(key)
	if slices.ContainsFunc(fixes, func(f fix) bool { return strings.ReplaceAll(f.word, "-", "") == key }) {
		return "", nil
	}
	if capital && (len(fixes) == 0 || fixes[0].cost > sure) {
		return "", nil
	}
	out := make([]string, len(fixes))
	for i, f := range fixes {
		out[i] = thesaurus.MatchCase(word, f.word)
	}
	return "typo", out
}

// isKnown reports whether w is a word: a form in the dictionary, one with a
// possessive suffix or clitic, a compound of these, or a regular variant of
// one.
func (c *checker) isKnown(w string) bool {
	known, ok := c.known[w]
	if !ok {
		known = c.listed(w) || slices.ContainsFunc(variants(w), c.listed)
		c.known[w] = known
	}
	return known
}

func (c *checker) listed(w string) bool {
	return common[w] || len(c.ix.LookupAll(w)) > 0 || len(c.ix.Analyse(w)) > 0 || c.ix.Compound(w) || c.ix.Unlisted(w)
}

var (
	clitics = strings.Fields("kin kaan kään ko kö han hän pa pä")
	// swaps are endings and the endings of the forms they are variants of.
	swaps = [][2]string{
		{"ten", "ien"}, {"itten", "iden"}, {"eja", "eita"}, {"ejä", "eitä"},
		{"ain", "akin"}, {"äin", "äkin"}, {"ine", "issa"}, {"ine", "issä"},
		{"ta", "taan"}, {"tä", "tään"}, {"kse", ""}, {"sti", "n"},
	}
)

// variants returns the forms w may be a variant of, or have an ending the
// dictionary does not analyse on: "kielten" gives "kielien", "ollessaan"
// gives "ollessa" and "ei käytetä" gives "käytetään".
func variants(w string) []string {
	bases := []string{w}
	for _, c := range clitics {
		if s, ok := strings.CutSuffix(w, c); ok && morph.Runes(s) > 2 {
			bases = append(bases, s)
		}
	}
	for _, b := range bases {
		for _, s := range dict.PossessiveStems(b) {
			if morph.Runes(s) > 2 {
				bases = append(bases, s)
			}
		}
		if r := []rune(b); len(r) > 4 && r[len(r)-1] == 'n' && r[len(r)-2] == r[len(r)-3] && strings.ContainsRune("aeiouyäö", r[len(r)-2]) {
			bases = append(bases, string(r[:len(r)-2]))
		}
	}
	out := bases[1:]
	for _, b := range bases {
		for _, s := range swaps {
			if x, ok := strings.CutSuffix(b, s[0]); ok && morph.Runes(x) > 2 {
				out = append(out, x+s[1])
			}
		}
	}
	return out
}

// name returns w written as a name, if it is only ever a form of a name:
// "Helsingissä" for "helsingissä", "EU" for "eu".
func (c *checker) name(w string) (string, bool) {
	ids := c.ix.LookupAll(w)
	upper := true
	for _, id := range ids {
		r, ok := c.ix.Rec(id)
		if !ok || !morph.StartsUpper(r.Lemma) {
			return "", false
		}
		upper = upper && upperInside(r.Lemma)
	}
	if len(ids) == 0 {
		return "", false
	}
	if upper {
		return strings.ToUpper(w), true
	}
	return morph.UpperFirst(w), true
}

// weightOf says how common w is: of a compound, how common its last part is.
func (c *checker) weightOf(w string) uint16 {
	for i := range w {
		ids := c.ix.LookupAll(w[i:])
		if len(ids) == 0 && morph.Runes(w[i:]) > 4 {
			continue
		}
		var out uint16
		for _, id := range ids {
			if int(id) < len(c.weight) {
				out = max(out, c.weight[id])
			}
		}
		return out
	}
	return 0
}

// fixesOf returns the words w may have been meant as, best first.
func (c *checker) fixesOf(w string) []fix {
	if f, ok := c.fixes[w]; ok {
		return f
	}
	if len(c.fixes) >= maxFixed {
		return nil
	}
	n := morph.Runes(w)
	most := 4
	if n <= 3 {
		most = 2
	} else if n <= 6 {
		most = 3
	}
	seen := map[string]bool{w: true}
	var found []fix
	try := func(s string, limit int) {
		if seen[s] {
			return
		}
		seen[s] = true
		d := cost(w, s)
		if s == w+"t" && (strings.HasSuffix(w, "u") || strings.HasSuffix(w, "y")) {
			d = 1
		}
		if d <= limit {
			found = append(found, fix{s, d, c.weightOf(s)})
		}
	}
	d := 1
	if n >= 4 {
		d = 2
	}
	for _, s := range c.ix.Near(w, d) {
		try(s, most)
	}
	for _, s := range accents(w) {
		if len(c.ix.LookupAll(s)) > 0 {
			try(s, 2*n)
		}
	}
	if n >= 8 && !slices.ContainsFunc(found, func(f fix) bool { return f.cost <= sure }) {
		for _, s := range c.compounds(w) {
			try(s, most)
		}
	}
	slices.SortFunc(found, func(a, b fix) int {
		return cmp.Or(cmp.Compare(a.cost, b.cost), cmp.Compare(b.weight, a.weight), strings.Compare(a.word, b.word))
	})
	found = found[:min(len(found), maxFixes)]
	for i, f := range found {
		if name, ok := c.name(f.word); ok {
			found[i].word = name
		}
	}
	c.fixes[w] = found
	return found
}

// compounds returns compounds one edit from w, made by fixing one end of it
// where the other end is right.
func (c *checker) compounds(w string) []string {
	var out []string
	for i := range w {
		front, head := w[:i], w[i:]
		if morph.Runes(front) < 3 || morph.Runes(head) < 4 {
			continue
		}
		if len(c.ix.LookupAll(front)) > 0 {
			for _, s := range c.ix.Near(head, 1) {
				if c.ix.Compound(front + s) {
					out = append(out, front+s)
				}
			}
		}
		if len(c.ix.LookupAll(head)) > 0 {
			for _, s := range c.ix.Near(front, 1) {
				if c.ix.Compound(s + head) {
					out = append(out, s+head)
				}
			}
		}
	}
	return out
}

// accents returns w with each a, o, ä and ö in turn swapped for its pair, as
// when typed on a keyboard without ä and ö.
func accents(w string) []string {
	pair := map[rune]rune{'a': 'ä', 'ä': 'a', 'o': 'ö', 'ö': 'o'}
	r := []rune(w)
	var at []int
	for i, x := range r {
		if _, ok := pair[x]; ok {
			at = append(at, i)
		}
	}
	if len(at) == 0 || len(at) > 8 {
		return nil
	}
	var out []string
	for mask := 1; mask < 1<<len(at); mask++ {
		s := slices.Clone(r)
		for b, i := range at {
			if mask&(1<<b) != 0 {
				s[i] = pair[s[i]]
			}
		}
		out = append(out, string(s))
	}
	return out
}

// cost is how far apart a and b are, in half edits. Doubling or undoubling a
// letter, or mixing up a and ä or o and ö, costs one; adding, dropping,
// changing or swapping a letter costs two.
func cost(a, b string) int {
	x, y := []rune(a), []rune(b)
	gap := func(s []rune, i int) int {
		if i > 0 && s[i-1] == s[i] || i+1 < len(s) && s[i+1] == s[i] {
			return 1
		}
		return 2
	}
	d := make([][]int, len(x)+1)
	for i := range d {
		d[i] = make([]int, len(y)+1)
		if i > 0 {
			d[i][0] = d[i-1][0] + gap(x, i-1)
		}
	}
	for j := 1; j <= len(y); j++ {
		d[0][j] = d[0][j-1] + gap(y, j-1)
	}
	for i := 1; i <= len(x); i++ {
		for j := 1; j <= len(y); j++ {
			change := 2
			switch {
			case x[i-1] == y[j-1]:
				change = 0
			case pairs(x[i-1], y[j-1]):
				change = 1
			}
			d[i][j] = min(d[i-1][j-1]+change, d[i-1][j]+gap(x, i-1), d[i][j-1]+gap(y, j-1))
			if i > 1 && j > 1 && x[i-1] == y[j-2] && x[i-2] == y[j-1] {
				d[i][j] = min(d[i][j], d[i-2][j-2]+2)
			}
		}
	}
	return d[len(x)][len(y)]
}

func pairs(a, b rune) bool {
	return a == 'a' && b == 'ä' || a == 'ä' && b == 'a' || a == 'o' && b == 'ö' || a == 'ö' && b == 'o'
}

// foreign reports whether word has a letter Finnish is not written with.
func foreign(word string) bool {
	return strings.IndexFunc(strings.ToLower(word), func(r rune) bool {
		return morph.IsAlpha(r) && !strings.ContainsRune("abcdefghijklmnopqrstuvwxyzåäöšž", r)
	}) >= 0
}

// upperInside reports whether word has a capital after its first letter, as
// acronyms and brand names do.
func upperInside(word string) bool {
	_, n := utf8.DecodeRuneInString(word)
	return strings.IndexFunc(word[n:], morph.IsUpper) >= 0
}

// sentenceStart reports whether the word at text[at:] starts a sentence or a
// line, so a capital tells nothing of it being a name.
func sentenceStart(text string, at int) bool {
	for at > 0 {
		r, n := utf8.DecodeLastRuneInString(text[:at])
		at -= n
		switch {
		case r == '\n' || strings.ContainsRune(".!?…:", r):
			return true
		case !unicode.IsSpace(r) && !strings.ContainsRune("\"'«»“”„‘’()[]–—-*•", r):
			return false
		}
	}
	return true
}

// glued reports whether the word text[from:to] is part of something else,
// such as a link, an email address, a number or a word with a foreign ending
// like "show'n".
func glued(text string, from, to int) bool {
	start, end := from, to
	for start > 0 {
		r, n := utf8.DecodeLastRuneInString(text[:start])
		if unicode.IsSpace(r) {
			break
		}
		start -= n
	}
	for end < len(text) {
		r, n := utf8.DecodeRuneInString(text[end:])
		if unicode.IsSpace(r) {
			break
		}
		end += n
	}
	chunk := text[start:end]
	if strings.Contains(chunk, "://") || strings.Contains(chunk, "@") || strings.Contains(strings.ToLower(chunk), "www.") {
		return true
	}
	before, n := utf8.DecodeLastRuneInString(text[:from])
	beyond, _ := utf8.DecodeLastRuneInString(text[:from-n])
	after, m := utf8.DecodeRuneInString(text[to:])
	past, _ := utf8.DecodeRuneInString(text[to+m:])
	return touching(before, beyond) || touching(after, past)
}

// touching reports whether r, next to a word, joins it to more text, as a
// digit does, or a full stop or colon with a letter or digit beyond it.
func touching(r, beyond rune) bool {
	if unicode.IsDigit(r) || strings.ContainsRune("/\\_#&=+%$€", r) || r == '-' && (unicode.IsSpace(beyond) || beyond == ',') {
		return true
	}
	return strings.ContainsRune(".:'’", r) && (morph.IsAlpha(beyond) || unicode.IsDigit(beyond))
}
