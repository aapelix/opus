package thesaurus

import (
	"cmp"
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

const (
	maxSynonyms = 12
	maxIdioms   = 5
	maxExamples = 3
	maxClause   = 4
)

type Clause struct {
	Words  [][]string
	Headed bool
}

type Saying struct {
	Phrase, Gloss, Lemma string
	Clauses              []Clause
}

type Thesaurus struct {
	Synonyms map[uint32][]string
	Sayings  []Saying
	Meaning  map[string][][2]int32
	OfWord   map[string][]int32
}

type Synonym struct {
	Lemma    string   `json:"lemma"`
	Forms    []string `json:"forms"`
	Register []string `json:"register"`
}

type Reading struct {
	Lemma    string    `json:"lemma"`
	Def      string    `json:"def"`
	Synonyms []Synonym `json:"synonyms"`
}

type IdiomHit struct {
	Phrase string `json:"phrase"`
	Gloss  string `json:"gloss"`
	Lemma  string `json:"lemma"`
}

type ExampleHit struct {
	Text   string `json:"text"`
	Source string `json:"source"`
	URL    string `json:"url,omitempty"`
}

type Suggestions struct {
	Readings []Reading    `json:"readings"`
	Idioms   []IdiomHit   `json:"idioms"`
	Sayings  []IdiomHit   `json:"sayings"`
	Examples []ExampleHit `json:"examples"`
}

type Mark struct {
	Start    int  `json:"start"`
	End      int  `json:"end"`
	Synonyms bool `json:"synonyms"`
	Idioms   bool `json:"idioms"`
}

func IsEmptyWord(ix *dict.Index, id uint32) bool {
	r, ok := ix.Rec(id)
	return !ok || r.Pos&(morph.Pron|morph.Conj|morph.Neg|morph.Prep|morph.Postp) != 0 ||
		r.Lemma == "olla" || r.Lemma == "jokin" || r.Lemma == "joku"
}

func lemmas(ix *dict.Index, word string) []string {
	as := ix.Analyse(word)
	var out []string
	for _, a := range as {
		if IsEmptyWord(ix, a.ID) {
			return nil
		}
	}
	for _, a := range as {
		if r, ok := ix.Rec(a.ID); ok {
			out = append(out, morph.Norm(r.Lemma))
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func overlaps(a, b []string) bool {
	for _, x := range a {
		if slices.Contains(b, x) {
			return true
		}
	}
	return false
}

func clauses(ix *dict.Index, gloss string) []Clause {
	var plain strings.Builder
	depth := 0
	for _, c := range gloss {
		switch {
		case c == '(':
			depth++
		case c == ')':
			depth--
		case depth <= 0:
			plain.WriteRune(c)
		}
	}
	p := strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(plain.String(), " tai ", ","), " eli ", ","), " ja ", ",")
	var out []Clause
	for _, c := range strings.FieldsFunc(p, func(r rune) bool { return strings.ContainsRune(",;.:/", r) }) {
		words := morph.Tokens(c)
		skip := false
		for _, w := range words {
			switch w {
			case "sanotaan", "käytetään", "joka", "jossa", "jota", "kun":
				skip = true
			}
		}
		if skip {
			continue
		}
		var sets [][]string
		first := ""
		for _, w := range words {
			if l := lemmas(ix, w); len(l) > 0 {
				if len(sets) == 0 {
					first = w
				}
				sets = append(sets, l)
			}
		}
		if len(sets) >= 1 && len(sets) <= maxClause {
			out = append(out, Clause{sets, slices.Contains(sets[0], first)})
		}
	}
	return out
}

func Words(text string) [][2]int {
	var out [][2]int
	start := -1
	visit := func(i int, c rune) {
		word := morph.IsAlpha(c) || c == '-'
		switch {
		case start < 0 && word && c != '-':
			start = i
		case start >= 0 && !word:
			out = append(out, [2]int{start, start + len(strings.TrimRight(text[start:i], "-"))})
			start = -1
		}
	}
	for i, c := range text {
		visit(i, c)
	}
	visit(len(text), ' ')
	return out
}

func MatchCase(original, s string) string {
	letters, lower := 0, false
	for _, c := range original {
		if morph.IsAlpha(c) {
			letters++
		}
		if morph.IsLower(c) {
			lower = true
		}
	}
	if letters > 1 && !lower {
		return strings.ToUpper(s)
	}
	if morph.StartsUpper(original) {
		return morph.UpperFirst(s)
	}
	return s
}

func New(ix *dict.Index, ss *senses.Senses) *Thesaurus {
	t := &Thesaurus{
		Synonyms: map[uint32][]string{},
		Meaning:  map[string][][2]int32{},
		OfWord:   map[string][]int32{},
	}
	seen := map[string]int{}
	type rev struct {
		id    uint32
		lemma string
	}
	var reverse []rev
	for id := range uint32(ix.Len()) {
		r, _ := ix.Rec(id)
		lemma := r.Lemma
		for _, w := range ss.Get(int(id)) {
			for _, rel := range w.Related {
				if rel.Kind != "Synonyymit" {
					continue
				}
				for _, s := range rel.Words {
					s = strings.TrimSpace(s)
					if s == "" || strings.ContainsAny(s, ":&([{/~") {
						continue
					}
					t.Synonyms[id] = append(t.Synonyms[id], s)
					for _, o := range ix.ByLemma(s) {
						reverse = append(reverse, rev{o, lemma})
					}
				}
			}
			for _, i := range w.Idioms {
				if strings.Contains(i.Phrase, "~") {
					continue
				}
				key := morph.Norm(i.Phrase)
				at, ok := seen[key]
				if !ok {
					at = len(t.Sayings)
					seen[key] = at
					cs := clauses(ix, i.Gloss)
					for k, c := range cs {
						for _, set := range c.Words {
							for _, l := range set {
								t.Meaning[l] = append(t.Meaning[l], [2]int32{int32(at), int32(k)})
							}
						}
					}
					t.Sayings = append(t.Sayings, Saying{i.Phrase, i.Gloss, lemma, cs})
				}
				nl := morph.Norm(lemma)
				if !slices.Contains(t.OfWord[nl], int32(at)) {
					t.OfWord[nl] = append(t.OfWord[nl], int32(at))
				}
			}
		}
	}
	for _, r := range reverse {
		t.Synonyms[r.id] = append(t.Synonyms[r.id], r.lemma)
	}
	return t
}

func (t *Thesaurus) Inflect(ix *dict.Index, synonym string, pos uint16, a dict.Analysis) []string {
	pre, ids := "", ix.ByLemma(synonym)
	if len(ids) == 0 {
		parts := ix.PartsOfUnknown(synonym)
		if len(parts) == 0 {
			return nil
		}
		last := parts[len(parts)-1]
		p, ok := strings.CutSuffix(synonym, last.Lemma)
		if !ok {
			return nil
		}
		pre, ids = p, ix.ByLemma(last.Lemma)
	}
	var out []string
	for _, id := range ids {
		r, ok := ix.Rec(id)
		if !ok || r.Pos != 0 && pos != 0 && r.Pos&pos == 0 {
			continue
		}
		all := ix.AllForms(id)
		for _, tag := range a.Tags {
			i := slices.IndexFunc(all, func(x morph.Tagged) bool { return x.Tag == tag })
			if i < 0 {
				continue
			}
			s, ok := morph.Spell(all, all[i].Tag, all[i].Text, a.Endings)
			if !ok {
				continue
			}
			s = pre + s
			if len(out) < 3 && !slices.Contains(out, s) {
				out = append(out, s)
			}
		}
	}
	return out
}

func firstDef(ws []senses.Wikt) (senses.Sense, bool) {
	for _, w := range ws {
		for _, s := range w.Senses {
			if s.Kind == "def" && s.Text != "" {
				return s, true
			}
		}
	}
	return senses.Sense{}, false
}

func (t *Thesaurus) Readings(ix *dict.Index, ss *senses.Senses, word string) []Reading {
	var out []Reading
	nw := morph.Norm(word)
	for _, a := range ix.Analyse(word) {
		if IsEmptyWord(ix, a.ID) {
			continue
		}
		r, ok := ix.Rec(a.ID)
		if !ok {
			continue
		}
		var syns []Synonym
		for _, s := range t.Synonyms[a.ID] {
			if morph.Norm(s) == morph.Norm(r.Lemma) || slices.ContainsFunc(syns, func(x Synonym) bool { return x.Lemma == s }) {
				continue
			}
			var forms []string
			for _, f := range t.Inflect(ix, s, r.Pos, a) {
				if morph.Norm(f) != nw {
					forms = append(forms, MatchCase(word, f))
				}
			}
			if len(forms) == 0 {
				continue
			}
			var all []senses.Wikt
			for _, id := range ix.ByLemma(s) {
				all = append(all, ss.Get(int(id))...)
			}
			reg := []string{}
			if d, ok := firstDef(all); ok && d.Register != nil {
				reg = d.Register
			}
			syns = append(syns, Synonym{s, forms, reg})
		}
		slices.SortStableFunc(syns, func(a, b Synonym) int { return cmp.Compare(b2i(len(a.Register) > 0), b2i(len(b.Register) > 0)) })
		syns = syns[:min(len(syns), maxSynonyms)]
		def := ""
		if d, ok := firstDef(ss.Get(int(a.ID))); ok {
			def = d.Text
		}
		if syns == nil {
			syns = []Synonym{}
		}
		if slices.ContainsFunc(out, func(o Reading) bool {
			return o.Lemma == r.Lemma && o.Def == def && sameSynonyms(o.Synonyms, syns)
		}) {
			continue
		}
		out = append(out, Reading{r.Lemma, def, syns})
	}
	slices.SortStableFunc(out, func(a, b Reading) int { return cmp.Compare(b2i(len(a.Synonyms) == 0), b2i(len(b.Synonyms) == 0)) })
	return out
}

func sameSynonyms(a, b []Synonym) bool {
	return slices.EqualFunc(a, b, func(x, y Synonym) bool {
		return x.Lemma == y.Lemma && slices.Equal(x.Forms, y.Forms) && slices.Equal(x.Register, y.Register)
	})
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (t *Thesaurus) meaningOf(word []string, sentence [][]string) []int {
	type hit struct{ missing, words, i int }
	var found []hit
	said := func(c []string) bool {
		for _, s := range sentence {
			if overlaps(s, c) {
				return true
			}
		}
		return false
	}
	for _, l := range word {
		for _, ik := range t.Meaning[l] {
			i, k := int(ik[0]), int(ik[1])
			c := t.Sayings[i].Clauses[k]
			missing := 0
			for _, w := range c.Words {
				if !said(w) {
					missing++
				}
			}
			close := missing == 1 && len(c.Words) == 2 && c.Headed && overlaps(c.Words[0], word)
			if missing == 0 || close {
				found = append(found, hit{missing, -len(c.Words), i})
			}
		}
	}
	slices.SortFunc(found, func(a, b hit) int {
		return cmp.Or(cmp.Compare(a.missing, b.missing), cmp.Compare(a.words, b.words), cmp.Compare(a.i, b.i))
	})
	var out []int
	for _, f := range found {
		if !slices.Contains(out, f.i) {
			out = append(out, f.i)
		}
	}
	return out[:min(len(out), maxIdioms)]
}

func splitInclusive(text, seps string) []string {
	var out []string
	from := 0
	for i, c := range text {
		if strings.ContainsRune(seps, c) {
			to := i + utf8.RuneLen(c)
			out = append(out, text[from:to])
			from = to
		}
	}
	if from < len(text) {
		out = append(out, text[from:])
	}
	return out
}

func utf16Len(s string) int {
	n := 0
	for _, c := range s {
		if c >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

func (t *Thesaurus) Marks(ix *dict.Index, ss *senses.Senses, text string) []Mark {
	out := []Mark{}
	type entry struct {
		synonyms bool
		lemmas   []string
	}
	cache := map[string]entry{}
	at, at16 := 0, 0
	for _, sentence := range splitInclusive(text, ".!?\n") {
		spans := Words(sentence)
		for _, s := range spans {
			w := sentence[s[0]:s[1]]
			if _, ok := cache[w]; !ok {
				rs := t.Readings(ix, ss, w)
				syn := slices.ContainsFunc(rs, func(r Reading) bool { return len(r.Synonyms) > 0 })
				cache[w] = entry{syn, lemmas(ix, w)}
			}
		}
		bags := make([][]string, len(spans))
		for i, s := range spans {
			bags[i] = cache[sentence[s[0]:s[1]]].lemmas
		}
		from := at
		for i, s := range spans {
			w := sentence[s[0]:s[1]]
			syn := cache[w].synonyms
			idioms := len(t.meaningOf(bags[i], bags)) > 0
			at16 += utf16Len(text[at : from+s[0]])
			start := at16
			at16 += utf16Len(w)
			at = from + s[1]
			if syn || idioms {
				out = append(out, Mark{start, at16, syn, idioms})
			}
		}
		end := from + len(sentence)
		at16 += utf16Len(text[at:end])
		at = end
	}
	return out
}

func (t *Thesaurus) Suggest(ix *dict.Index, ss *senses.Senses, ex *corpus.Examples, sentence, word string) Suggestions {
	var bags [][]string
	for _, s := range Words(sentence) {
		bags = append(bags, lemmas(ix, sentence[s[0]:s[1]]))
	}
	own := lemmas(ix, word)
	hit := func(i int) IdiomHit {
		s := t.Sayings[i]
		return IdiomHit{s.Phrase, s.Gloss, s.Lemma}
	}
	readings := t.Readings(ix, ss, word)
	meant := t.meaningOf(own, bags)
	var names []string
	for _, r := range readings {
		if n := morph.Norm(r.Lemma); !slices.Contains(names, n) {
			names = append(names, n)
		}
	}
	var sayings []int
	for _, n := range names {
		for _, i := range t.OfWord[n] {
			if len(sayings) < maxIdioms && !slices.Contains(meant, int(i)) && !slices.Contains(sayings, int(i)) {
				sayings = append(sayings, int(i))
			}
		}
	}
	around := map[string]bool{}
	for _, b := range bags {
		for _, l := range b {
			if !slices.Contains(own, l) {
				around[l] = true
			}
		}
	}
	type scored struct {
		common int
		x      corpus.Ex
	}
	var xs []scored
	known := map[string][]string{}
	for _, n := range names {
		for _, x := range ex.Get(n) {
			common := 0
			for _, w := range morph.Tokens(x.Text) {
				ls, ok := known[w]
				if !ok {
					ls = lemmas(ix, w)
					known[w] = ls
				}
				if slices.ContainsFunc(ls, func(l string) bool { return around[l] }) {
					common++
				}
			}
			xs = append(xs, scored{common, x})
		}
	}
	slices.SortStableFunc(xs, func(a, b scored) int { return cmp.Compare(b.common, a.common) })
	s := Suggestions{Readings: readings, Idioms: []IdiomHit{}, Sayings: []IdiomHit{}, Examples: []ExampleHit{}}
	if s.Readings == nil {
		s.Readings = []Reading{}
	}
	for _, i := range meant {
		s.Idioms = append(s.Idioms, hit(i))
	}
	for _, i := range sayings {
		s.Sayings = append(s.Sayings, hit(i))
	}
	for _, x := range xs[:min(len(xs), maxExamples)] {
		s.Examples = append(s.Examples, ExampleHit{x.x.Text, x.x.Source, x.x.URL})
	}
	return s
}
