package thesaurus

import (
	"cmp"
	_ "embed"
	"regexp"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

const maxOptions = 48

var slots = []string{"joku", "jokin", "jku", "jkin", "jk", "jnk", "jnkn", "jtk", "jstk", "jkn", "tms", "esim"}

var slotPrefixes = []string{"jokin", "joku", "jonk", "jota", "jost", "joss", "joll", "jolt", "johon", "joksi"}

var negations = []string{
	"en", "et", "ei", "emme", "ette", "eivät", "enkä", "etkä", "eikä", "emmekä", "ettekä", "eivätkä",
	"älä", "älkää", "älköön", "älkäämme", "älkööt",
}

var intransitive = []string{"olla", "tulla", "mennä", "nousta", "jäädä", "käydä", "alkaa", "lähteä", "päästä", "juosta", "hiihtää", "kävellä", "painella", "painua", "kulkea", "seistä", "istua", "nukkua", "maata"}

type Piece struct {
	Text    string   `json:"text"`
	Options []string `json:"options"`
	At      int      `json:"at"`
}

type Way uint8

const (
	WayVerb Way = iota
	WayNoun
	WaySimile
	WayDouble
	WayFixed
)

type Idiom struct {
	Phrase, Then []string
	Way          Way
	Like         string
	Rude         bool
}

type Fixed struct {
	Then    []string
	Instead string
	Rude    bool
}

type Lexicon struct {
	Idioms map[string][]Idiom
	Fixed  map[string][]Fixed
}

type Funny struct {
	Shared Lexicon
	Dark   Lexicon
	Styles map[string]Lexicon
}

//go:embed idioms.txt
var idiomsTxt string

//go:embed dark.txt
var darkTxt string

//go:embed wrong.txt
var wrongTxt string

var tied = func() map[string][]string {
	out := map[string][]string{}
	for line := range strings.Lines(wrongTxt) {
		if w := strings.Fields(line); len(w) > 1 {
			out[w[0]] = w[1:]
		}
	}
	return out
}()

var rude = regexp.MustCompile(`(?i)pers[ei]|pask|pieru|piere|\bkus|helvet|perkel|saatan|jumalaut|turpa|\bpiru|munassa`)

func simile(i Idiom) bool {
	return slices.Contains(i.Phrase, "kuin") || slices.Contains(i.Phrase, "niin")
}

func isSlot(ix *dict.Index, w string) bool {
	if slices.Contains(slots, w) {
		return true
	}
	for _, p := range slotPrefixes {
		if strings.HasPrefix(w, p) {
			return true
		}
	}
	for _, id := range ix.Lookup(w) {
		if r, ok := ix.Rec(id); ok && slices.Contains(slots, r.Lemma) {
			return true
		}
	}
	return false
}

func posOf(ix *dict.Index, lemma string) uint16 {
	var p uint16
	for _, id := range ix.ByLemma(lemma) {
		if r, ok := ix.Rec(id); ok {
			p |= r.Pos
		}
	}
	return p
}

func withoutBrackets(s string) string {
	var b strings.Builder
	depth := 0
	for _, c := range s {
		if c == '(' {
			depth++
		}
		if depth <= 0 {
			b.WriteRune(c)
		}
		if c == ')' {
			depth--
		}
	}
	return b.String()
}

func idiomIn(ix *dict.Index, phrase, about string, then []string, longest int) (Idiom, bool) {
	if len(ix.ByLemma(about)) == 0 {
		return Idiom{}, false
	}
	phrase = withoutBrackets(phrase)
	if strings.ContainsAny(phrase, "[~/,!?:\".…") {
		return Idiom{}, false
	}
	p := strings.Fields(phrase)
	if len(p) < 1 || len(p) > longest || slices.ContainsFunc(p, func(w string) bool { return isSlot(ix, morph.Norm(w)) }) {
		return Idiom{}, false
	}
	if _, rest, _ := cutFirst(p[0]); strings.IndexFunc(rest, morph.IsUpper) < 0 {
		p[0] = morph.Norm(p[0])
	}
	pos, first, last := posOf(ix, about), posOf(ix, p[0]), posOf(ix, p[len(p)-1])
	if last == 0 {
		_, base := compound(ix, p[len(p)-1])
		last = posOf(ix, base)
	}
	var way Way
	switch {
	case pos&morph.Verb != 0:
		if first&morph.Verb == 0 {
			return Idiom{}, false
		}
		way = WayVerb
	case len(then) > 0:
		return Idiom{}, false
	case p[0] == about && len(p) > 1 && p[1] == "kuin":
		way = WaySimile
	case len(p) > 1 && p[1] == "kuin":
		return Idiom{}, false
	case pos&morph.Adj != 0 && (last&morph.Adj != 0 || participle(ix, p[len(p)-1])):
		way = WayNoun
	case pos == morph.Subst:
		if last&morph.Subst == 0 || first&morph.Verb != 0 {
			return Idiom{}, false
		}
		way = WayNoun
	case pos == morph.Adv:
		if first&(morph.Verb|morph.Neg) != 0 || p[0] == "ei" {
			return Idiom{}, false
		}
		way = WayFixed
	default:
		return Idiom{}, false
	}
	return Idiom{Phrase: p, Then: slices.Clone(then), Way: way}, true
}

func compound(ix *dict.Index, w string) (string, string) {
	if posOf(ix, w) != 0 {
		return "", w
	}
	for i := range w {
		if i > 2 && len(w)-i > 3 && posOf(ix, w[i:])&(morph.Subst|morph.Adj) != 0 {
			return w[:i], w[i:]
		}
	}
	return "", w
}

func participle(ix *dict.Index, w string) bool {
	return slices.ContainsFunc(ix.Analyse(w), func(a dict.Analysis) bool {
		return slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return strings.HasPrefix(t.Form, "pcp") && t.Case == "nom.sg" })
	})
}

func cutFirst(s string) (string, string, bool) {
	for i := range s {
		if i > 0 {
			return s[:i], s[i:], true
		}
	}
	return s, "", s != ""
}

func newLexicon(ix *dict.Index, lines []string) Lexicon {
	l := Lexicon{map[string][]Idiom{}, map[string][]Fixed{}}
	for _, line := range lines {
		l.learn(ix, line)
	}
	return l
}

func NewFunny(ix *dict.Index) *Funny {
	parts := strings.Split(idiomsTxt, "\n[")
	f := &Funny{
		Shared: newLexicon(ix, strings.Split(parts[0], "\n")),
		Dark:   newLexicon(ix, strings.Split(darkTxt, "\n")),
		Styles: map[string]Lexicon{},
	}
	for _, part := range parts[1:] {
		name, words, _ := strings.Cut(part, "]")
		f.Styles[name] = newLexicon(ix, strings.Split(words, "\n"))
	}
	return f
}

func (f *Lexicon) learn(ix *dict.Index, line string) bool {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return true
	}
	if pair, ok := strings.CutPrefix(line, "~ "); ok {
		p := strings.Fields(pair)
		if len(p) != 2 || slices.ContainsFunc(p, func(w string) bool { return posOf(ix, w)&morph.Verb == 0 }) {
			return false
		}
		f.Idioms[p[0]] = append(f.Idioms[p[0]], Idiom{Phrase: p, Way: WayDouble})
		return true
	}
	left, right, ok := strings.Cut(line, " | ")
	if !ok {
		return false
	}
	if l, ok := strings.CutPrefix(left, "= "); ok {
		type person struct{ ei, own string }
		persons := []person{{"en", "ni"}, {"et", "si"}, {"ei", ""}, {"emme", "mme"}, {"ette", "nne"}, {"eivät", ""}}
		switch {
		case strings.Contains(l, "EI3"):
			persons = persons[2:3]
		case strings.Contains(l, "EI"):
		default:
			persons = []person{{}}
		}
		for _, p := range persons {
			words := strings.Fields(strings.ReplaceAll(strings.ReplaceAll(l, "EI3", p.ei), "EI", p.ei))
			first := ""
			if len(words) > 0 {
				first, words = words[0], words[1:]
			}
			r := strings.ReplaceAll(strings.ReplaceAll(right, "EI3", p.ei), "EI", p.ei)
			if p.own != "" {
				said := strings.Split(r, " ")
				for i, w := range said {
					if s, ok := inPerson(ix, w, p.own); ok {
						said[i] = s
					}
				}
				r = strings.Join(said, " ")
			}
			if words == nil {
				words = []string{}
			}
			f.Fixed[first] = append(f.Fixed[first], Fixed{words, r, rude.MatchString(r)})
		}
		return true
	}
	l := morph.Tokens(left)
	if len(l) == 0 {
		return false
	}
	word, like, borrowed := strings.Cut(right, "=")
	if borrowed {
		right = like
	}
	i, ok := idiomIn(ix, right, l[0], l[1:], 9)
	if !ok {
		return false
	}
	i.Rude = rude.MatchString(line)
	if borrowed {
		i.Phrase, i.Like = []string{word}, like
	}
	f.Idioms[l[0]] = append(f.Idioms[l[0]], i)
	return true
}

func first(v []string) (string, bool) {
	if len(v) == 0 {
		return "", false
	}
	return v[0], true
}

func say(t *Thesaurus, ix *dict.Index, i Idiom, word, about string, a dict.Analysis, not string, negated bool) (string, bool) {
	if i.Like != "" {
		model, own := i.Like, i.Phrase[0]
		i.Phrase, i.Like = []string{model}, ""
		s, ok := say(t, ix, i, morph.Norm(word), about, a, not, negated)
		for model != "" && own != "" && model[len(model)-1] == own[len(own)-1] && len(model) > 1 {
			model, own = model[:len(model)-1], own[:len(own)-1]
		}
		rest, fits := strings.CutPrefix(s, model)
		return MatchCase(word, own+rest), ok && fits
	}
	p := slices.Clone(i.Phrase)
	if (i.Way == WayVerb || i.Way == WayDouble) && strings.HasPrefix(a.Tags[0].Form, "pcp") && a.Tags[0].Case != "" {
		return "", false
	}
	switch i.Way {
	case WayDouble:
		second, ok := first(t.Inflect(ix, p[1], morph.Verb, a))
		if !ok {
			return "", false
		}
		if personal(a.Tags[0].Form) {
			p[1] = second
		} else {
			p = []string{second}
		}
	case WaySimile:
		p[0] = morph.Norm(word)
	case WayVerb:
		verb := p[0]
		if verb == about {
			p[0] = morph.Norm(word)
		} else {
			v, ok := first(t.Inflect(ix, verb, morph.Verb, a))
			if !ok {
				return "", false
			}
			switch {
			case v == "olee":
				v = "on"
			case v == "olevat" && a.Tags[0].Form == "pres.3pl":
				v = "ovat"
			}
			p[0] = v
		}
		if !slices.Contains(intransitive, verb) {
			c := objectCase(a.Tags[0].Form, negated)
			nominal := func(w string) bool {
				for _, x := range ix.Analyse(w) {
					if slices.ContainsFunc(x.Tags, func(t morph.Tag) bool { return strings.HasPrefix(t.Form, "pcp") }) {
						return true
					}
					if r, ok := ix.Rec(x.ID); ok && r.Pos&(morph.Subst|morph.Adj) != 0 {
						return true
					}
				}
				return false
			}
			var fresh []string
			for k := 1; k < len(p); k++ {
				o, ok := asObject(ix, p[k], c)
				if !ok {
					break
				}
				fresh = append(fresh, o.form)
				if o.noun {
					if o.genitive && k+1 < len(p) && nominal(p[k+1]) {
						fresh = nil
					}
					break
				}
			}
			for k, s := range fresh {
				p[k+1] = s
			}
		}
		for k := 2; k < len(p); k++ {
			if p[k-1] == "ja" && posOf(ix, p[k])&morph.Verb != 0 {
				v, ok := first(t.Inflect(ix, p[k], morph.Verb, a))
				if !ok {
					return "", false
				}
				p[k] = v
			}
		}
		var person string
		if negated {
			switch morph.TrimSuffixAll(not, "kä") {
			case "en":
				person = "1sg"
			case "et", "älä":
				person = "2sg"
			case "emme", "älkäämme":
				person = "1pl"
			case "ette", "älkää":
				person = "2pl"
			default:
				person = "3"
			}
		} else {
			tag := a.Tags[0].Form
			person = tag[strings.LastIndexByte(tag, '.')+1:]
		}
		own := map[string]string{"1sg": "ni", "2sg": "si", "1pl": "mme", "2pl": "nne"}[person]
		if own != "" {
			for k := 1; k < len(p); k++ {
				if s, ok := inPerson(ix, p[k], own); ok {
					p[k] = s
				}
			}
		}
	case WayNoun:
		n := len(p) - 1
		if n > 0 && a.Endings.Possessive != "" && len(a.Tags) > 1 {
			return "", false
		}
		start, base := compound(ix, p[n])
		v, ok := first(t.Inflect(ix, base, morph.Subst, a))
		if posOf(ix, base)&morph.Subst == 0 {
			v, ok = agree(t, ix, base, a)
		}
		if !ok {
			return "", false
		}
		p[n] = start + v
		bare := dict.Analysis{ID: a.ID, Tags: a.Tags}
		for k := n - 1; k >= 0; k-- {
			start, base := "", p[k]
			s, ok := agree(t, ix, base, bare)
			if !ok {
				start, base = compound(ix, p[k])
				s, ok = agree(t, ix, base, bare)
			}
			if !ok {
				if strings.HasSuffix(base, "nen") {
					return "", false
				}
				continue
			}
			p[k] = start + s
		}
	}
	return MatchCase(word, strings.Join(p, " ")), true
}

type Swap struct {
	From, To int
	Lemma    string
	Options  []string
	Keys     []string
	own      int
	dark     int
	deed     bool
}

func (s *Swap) add(text, key string) {
	if !slices.Contains(s.Options, text) && len(s.Options) < maxOptions {
		s.Options, s.Keys = append(s.Options, text), append(s.Keys, key)
	}
}

func (s *Swap) clear() { s.Options, s.Keys = nil, nil }

func swaps(t *Thesaurus, ix *dict.Index, ex *corpus.Examples, own, rest []Lexicon, dark Lexicon, clean bool, text string, known map[int]string) []Swap {
	var out []Swap
	done := 0
	spans := Words(text)
	cache := map[string][]dict.Analysis{}
	for _, s := range spans {
		w := text[s[0]:s[1]]
		if _, ok := cache[w]; !ok {
			cache[w] = ix.Analyse(w)
		}
	}
	at := func(j int) []dict.Analysis { return cache[text[spans[j][0]:spans[j][1]]] }
	for k, s := range spans {
		a, b := s[0], s[1]
		if a < done {
			continue
		}
		word := text[a:b]
		starts := k == 0 || strings.ContainsAny(text[spans[k-1][1]:a], ".!?\n:\"”")
		if morph.StartsUpper(word) && !starts && strings.IndexFunc(word, morph.IsLower) >= 0 {
			continue
		}
		if starts && slices.Contains(topics[morph.Norm(word)], "nimi") || counted(ix, text[b:]) || k > 0 && instructive(at(k-1), at(k)) {
			continue
		}
		follows := func(then []string) (int, bool) {
			if k+1+len(then) > len(spans) {
				return 0, false
			}
			next := spans[k+1 : k+1+len(then)]
			to := b
			if len(next) > 0 {
				to = next[len(next)-1][1]
			}
			for i, s := range next {
				if morph.Norm(text[s[0]:s[1]]) != then[i] {
					return 0, false
				}
			}
			return to, !strings.ContainsAny(text[a:to], ".,;!?\n")
		}
		swap := Swap{From: a, To: b, Lemma: morph.Norm(word)}
		measured := k > 0 && slices.Contains([]string{"liian", "kovin", "niin", "yhtä", "näin"}, morph.Norm(text[spans[k-1][0]:spans[k-1][1]]))
		fixed := func(l Lexicon) {
			if measured {
				return
			}
			for _, x := range l.Fixed[morph.Norm(word)] {
				to, ok := follows(x.Then)
				if !ok || to < swap.To || clean && x.Rude {
					continue
				}
				if to > swap.To {
					swap.clear()
					swap.To = to
				}
				s := MatchCase(word, x.Instead)
				if strings.HasPrefix(text[to:], ",") || !strings.HasPrefix(text[to:], " ") {
					s = strings.TrimRight(s, ",")
				}
				swap.add(s, x.Instead)
			}
		}
		idioms := func(Lexicon) {}
		if lemma, readings, ok := meant(ix, ex, word, at(k)); ok {
			swap.Lemma = lemma
			rec, found := ix.Rec(readings[0].ID)
			swap.deed = found && dict.IsVerb(rec)
			ctx := around(ix, text, spans, k, at)
			if bound := tied[lemma]; bound != nil {
				_, end := clauseAround(text, spans, k)
				if slices.ContainsFunc(spans[k+1:max(end, k+1)], func(s [2]int) bool { return slices.Contains(bound, morph.Norm(text[s[0]:s[1]])) }) {
					continue
				}
			}
			for i := range readings {
				readings[i] = settle(readings[i], ctx.finite)
				if tag, ok := known[a]; ok && slices.Contains(readings[i].Tags, morph.Tag{Form: tag}) {
					readings[i].Tags = []morph.Tag{{Form: tag}}
				}
				if readings[i].Endings.Possessive != "" && len(readings[i].Tags) > 1 {
					if tag := role(ix, text, spans, k, at); slices.Contains(readings[i].Tags, tag) {
						readings[i].Tags = []morph.Tag{tag}
					}
				}
			}
			idioms = func(l Lexicon) {
				for _, i := range l.Idioms[lemma] {
					to, ok := follows(i.Then)
					if !ok || to < swap.To || clean && i.Rude {
						continue
					}
					if simile(i) && (!closes(text[to:]) || ctx.not != "") || i.Way == WayNoun && len(i.Phrase) > 1 && k > 0 && posOf(ix, lemma)&morph.Adj != 0 && adverb(ix, at(k-1)) || i.Way == WaySimile && (!ctx.being || k > 0 && adverb(ix, at(k-1))) {
						continue
					}
					for _, r := range readings {
						s, ok := say(t, ix, i, word, lemma, r, ctx.not, ctx.not != "")
						if !ok {
							continue
						}
						if to > swap.To {
							swap.clear()
							swap.To = to
						}
						if at := strings.LastIndexByte(s, ' '); i.Way == WayDouble && at >= 0 {
							s = MatchCase(word, s[at+1:])
						}
						swap.add(s, strings.Join(i.Phrase, " "))
						break
					}
				}
			}
		}
		for _, l := range own {
			fixed(l)
			idioms(l)
		}
		swap.own = len(swap.Options)
		fixed(dark)
		idioms(dark)
		swap.dark = len(swap.Options) - swap.own
		for _, l := range rest {
			fixed(l)
			idioms(l)
		}
		orig := morph.Norm(text[a:swap.To])
		if i := slices.IndexFunc(swap.Options, func(o string) bool { return morph.Norm(o) == orig }); i >= 0 {
			swap.Options, swap.Keys = slices.Delete(swap.Options, i, i+1), slices.Delete(swap.Keys, i, i+1)
			if i < swap.own {
				swap.own--
			}
		}
		swap.own = min(swap.own, len(swap.Options))
		if len(swap.Options) > 0 {
			out = append(out, swap)
			done = swap.To
		}
	}
	return out
}

func role(ix *dict.Index, text string, spans [][2]int, k int, at func(int) []dict.Analysis) morph.Tag {
	if k+1 < len(spans) && text[spans[k][1]:spans[k+1][0]] == " " {
		next := at(k + 1)
		word := morph.Norm(text[spans[k+1][0]:spans[k+1][1]])
		is := func(person string) bool {
			if tag, ok := toBe(word); ok {
				return strings.HasSuffix(tag, person)
			}
			return slices.ContainsFunc(next, func(a dict.Analysis) bool {
				return slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return finiteTag(t) && strings.HasSuffix(t.Form, person) })
			})
		}
		switch {
		case word == "ei" || is(".3sg"):
			return morph.Tag{Form: "nom.sg"}
		case word == "eivät" || is(".3pl"):
			return morph.Tag{Form: "nom.pl"}
		case slices.ContainsFunc(next, func(a dict.Analysis) bool {
			r, ok := ix.Rec(a.ID)
			return ok && r.Pos&(morph.Postp|morph.Subst) != 0
		}):
			return morph.Tag{Form: "gen.sg"}
		}
	}
	from, _ := clauseAround(text, spans, k)
	for j := k - 1; j >= from; j-- {
		if tag, ok := certain(at(j)); ok {
			if strings.HasSuffix(tag, ".1sg") || strings.HasSuffix(tag, ".1pl") {
				return morph.Tag{Form: "gen.sg"}
			}
			return morph.Tag{Form: "nom.sg"}
		}
	}
	return morph.Tag{}
}

func meant(ix *dict.Index, ex *corpus.Examples, word string, found []dict.Analysis) (string, []dict.Analysis, bool) {
	if tag, ok := toBe(morph.Norm(word)); ok {
		return "olla", []dict.Analysis{{Tags: []morph.Tag{{Form: tag}}}}, true
	}
	return likeliest(ix, ex, found)
}

func counted(ix *dict.Index, rest string) bool {
	rest, ok := strings.CutPrefix(rest, " ")
	if !ok || rest == "" {
		return false
	}
	if rest[0] >= '0' && rest[0] <= '9' {
		return true
	}
	w := Words(rest)
	if len(w) == 0 || w[0][0] != 0 {
		return false
	}
	return slices.ContainsFunc(ix.Analyse(rest[:w[0][1]]), func(a dict.Analysis) bool {
		r, ok := ix.Rec(a.ID)
		return ok && r.Pos&morph.Num != 0 && r.Pos&(morph.Pron|morph.Subst) == 0
	})
}

func instructive(before, now []dict.Analysis) bool {
	plural := func(found []dict.Analysis) bool {
		return slices.ContainsFunc(found, func(a dict.Analysis) bool {
			return slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form == "ins.pl" || t.Case == "ins.pl" })
		})
	}
	return plural(before) && plural(now)
}

func adverb(ix *dict.Index, found []dict.Analysis) bool {
	return slices.ContainsFunc(found, func(a dict.Analysis) bool {
		r, ok := ix.Rec(a.ID)
		return ok && r.Pos&morph.Adv != 0
	})
}

type context struct {
	finite, being bool
	not           string
}

func around(ix *dict.Index, text string, spans [][2]int, k int, at func(int) []dict.Analysis) context {
	from, to := clauseAround(text, spans, k)
	var c context
	for j := from; j < to && !c.finite; j++ {
		if j == k {
			continue
		}
		for _, x := range at(j) {
			r, ok := ix.Rec(x.ID)
			if ok && r.Pos&morph.Neg != 0 || !slices.ContainsFunc(x.Tags, func(t morph.Tag) bool {
				return t.Case != "" || !hasAnyPrefix(t.Form, "pres.", "past.", "cond.", "pot.", "imp.")
			}) {
				c.finite = true
			}
		}
	}
	if k > from && !c.finite {
		switch morph.Norm(text[spans[k-1][0]:spans[k-1][1]]) {
		case "ja", "tai", "sekä":
			for j := k - 2; j >= from; j-- {
				var verbs []dict.Analysis
				for _, x := range at(j) {
					if r, ok := ix.Rec(x.ID); ok && dict.IsVerb(r) {
						verbs = append(verbs, x)
					}
				}
				if len(verbs) > 0 {
					c.finite = !slices.ContainsFunc(verbs, func(x dict.Analysis) bool {
						return !slices.Equal(x.Tags, []morph.Tag{{Form: "inf1"}})
					})
					break
				}
			}
		}
	}
	for j := k - 1; j >= from; j-- {
		w := morph.Norm(text[spans[j][0]:spans[j][1]])
		if slices.Contains(negations, w) {
			c.not = w
			break
		}
	}
	for j := from; j < k; j++ {
		if _, ok := toBe(morph.Norm(text[spans[j][0]:spans[j][1]])); ok {
			c.being = true
		}
	}
	return c
}

func closes(rest string) bool {
	if rest == "" || strings.IndexByte(".!?;\n", rest[0]) >= 0 {
		return true
	}
	rest, ok := strings.CutPrefix(rest, ",")
	return hasAnyPrefix(rest, " ja ", " mutta ") || ok && !hasAnyPrefix(rest, " että ", " koska ", " joka ", " jotka ")
}

func hasAnyPrefix(s string, ps ...string) bool {
	for _, p := range ps {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

var toBeTags = map[string]string{
	"olen": "pres.1sg", "olet": "pres.2sg", "on": "pres.3sg", "olemme": "pres.1pl", "olette": "pres.2pl",
	"ovat": "pres.3pl", "olin": "past.1sg", "olit": "past.2sg", "oli": "past.3sg", "olimme": "past.1pl",
	"olitte": "past.2pl", "olivat": "past.3pl", "olisin": "cond.1sg", "olisit": "cond.2sg",
	"olisi": "cond.3sg", "olisimme": "cond.1pl", "olisitte": "cond.2pl", "olisivat": "cond.3pl",
	"ollaan": "pres.pass", "oltiin": "past.pass",
}

func toBe(w string) (string, bool) {
	t, ok := toBeTags[w]
	return t, ok
}

func inPerson(ix *dict.Index, w, possessive string) (string, bool) {
	if verb, ok := strings.CutSuffix(w, "kseen"); ok {
		for _, a := range ix.Analyse(verb) {
			if slices.Contains(a.Tags, morph.Tag{Form: "inf1"}) {
				return verb + "kse" + possessive, true
			}
		}
	}
	if slices.ContainsFunc(ix.Analyse(w), func(a dict.Analysis) bool { return a.Endings.Possessive == "" }) {
		return "", false
	}
	ps := ix.AnalysePossessive(w, "")
	i := slices.IndexFunc(ps, func(a dict.Analysis) bool { return a.Endings.Possessive == "nsa" })
	if i < 0 {
		return "", false
	}
	a := ps[i]
	all := ix.AllForms(a.ID)
	j := slices.IndexFunc(all, func(x morph.Tagged) bool { return x.Tag == a.Tags[0] })
	if j < 0 {
		return "", false
	}
	e := a.Endings
	e.Possessive = possessive
	return morph.Spell(all, all[j].Tag, all[j].Text, e)
}

func agree(t *Thesaurus, ix *dict.Index, w string, a dict.Analysis) (string, bool) {
	if len(a.Tags) == 0 {
		return "", false
	}
	c := a.Tags[0].Form
	pos := posOf(ix, w)
	if pos&(morph.Adj|morph.Pron) != 0 {
		return first(t.Inflect(ix, w, pos&(morph.Adj|morph.Pron), a))
	}
	if pos != 0 {
		return "", false
	}
	found := ix.Analyse(w)
	if strings.HasSuffix(w, "mpi") && len(found) == 0 && len(ix.Lookup(w)) > 0 {
		for _, x := range morph.Forms(ix.Tables, w, morph.Spec{TN: 16, AV: 'H'}) {
			if x.Tag == c {
				return x.Text, true
			}
		}
		return "", false
	}
	for _, x := range found {
		i := slices.IndexFunc(x.Tags, func(t morph.Tag) bool { return strings.HasPrefix(t.Form, "pcp") && t.Case == "nom.sg" })
		if i < 0 {
			continue
		}
		pcp := x.Tags[i]
		for _, y := range ix.AllForms(x.ID) {
			if y.Tag.Form == pcp.Form && y.Tag.Case == c {
				return y.Text, true
			}
		}
	}
	return "", false
}

func personal(tag string) bool {
	return hasAnyPrefix(tag, "pres.", "past.", "cond.", "pot.") && !strings.HasSuffix(tag, "pass")
}

func objectCase(tag string, negated bool) string {
	switch {
	case negated || tag == "pcp.neg" || tag == "inf3.abe":
		return "par"
	case strings.Contains(tag, "pass") || tag == "imp.2sg" || tag == "imp.1pl" || tag == "imp.2pl":
		return "nom"
	}
	return "gen"
}

var objectCases = []string{"nom.sg", "gen.sg", "par.sg", "nom.pl", "gen.pl", "par.pl"}

type object struct {
	form           string
	noun, genitive bool
}

func asObject(ix *dict.Index, w, c string) (object, bool) {
	to := func(number string) (string, bool) {
		cc := c
		if c == "gen" && number == "pl" {
			cc = "nom"
		}
		t := cc + "." + number
		return t, slices.Contains(objectCases, t)
	}
	for _, end := range [...]string{"mpi", "mman", "mmän"} {
		stem, ok := strings.CutSuffix(w, end)
		if !ok || len(ix.Analyse(w)) > 0 || len(ix.Lookup(w)) == 0 {
			continue
		}
		tag, ok := to("sg")
		for _, x := range morph.Forms(ix.Tables, stem+"mpi", morph.Spec{TN: 16, AV: 'H'}) {
			if ok && x.Tag == tag {
				return object{x.Text, false, end != "mpi"}, true
			}
		}
		return object{}, false
	}
	found := ix.Analyse(w)
	for _, r := range found {
		if rec, ok := ix.Rec(r.ID); ok && rec.Pos&(morph.Adv|morph.Prep|morph.Postp) != 0 {
			return object{}, false
		}
	}
	tagOf := func(t morph.Tag) string {
		if t.Case == "" {
			return t.Form
		}
		return t.Case
	}
	gen, nom := false, false
	for _, r := range found {
		for _, t := range r.Tags {
			s := tagOf(t)
			gen = gen || s == "gen.sg"
			nom = nom || strings.HasPrefix(s, "nom.")
		}
	}
	genitive := gen && !nom
	for _, r := range found {
		rec, ok := ix.Rec(r.ID)
		if !ok {
			continue
		}
		for _, tag := range r.Tags {
			pcp := strings.HasPrefix(tag.Form, "pcp")
			form := tag.Form
			if pcp {
				form = tag.Case
			}
			if !pcp && rec.Pos&(morph.Subst|morph.Adj) == 0 || form != "nom.sg" && form != "gen.sg" && form != "nom.pl" {
				continue
			}
			nt, ok := to(form[4:])
			if !ok {
				continue
			}
			newTag := morph.Tag{Form: nt}
			if pcp {
				newTag = morph.Tag{Form: tag.Form, Case: nt}
			}
			all := ix.AllForms(r.ID)
			i := slices.IndexFunc(all, func(x morph.Tagged) bool { return x.Tag == newTag })
			if i < 0 {
				continue
			}
			s, ok := morph.Spell(all, newTag, all[i].Text, r.Endings)
			if !ok {
				return object{}, false
			}
			return object{s, !pcp && rec.Pos&morph.Adj == 0, genitive}, true
		}
	}
	return object{}, false
}

func clauseAround(text string, spans [][2]int, k int) (int, int) {
	broken := func(i int) bool { return strings.ContainsAny(text[spans[i][1]:spans[i+1][0]], ",.!?;:\n") }
	from, to := k, k
	for from > 0 && !broken(from-1) {
		from--
	}
	for to+1 < len(spans) && !broken(to) {
		to++
	}
	return from, to + 1
}

func settle(a dict.Analysis, finite bool) dict.Analysis {
	tags := slices.Clone(a.Tags)
	slices.SortStableFunc(tags, func(x, y morph.Tag) int {
		return cmp.Compare(b2i(strings.HasPrefix(x.Form, "pot.")), b2i(strings.HasPrefix(y.Form, "pot.")))
	})
	if slices.Contains(tags, morph.Tag{Form: "inf1"}) && slices.Contains(tags, morph.Tag{Form: "pres.3sg"}) {
		slices.SortStableFunc(tags, func(x, y morph.Tag) int {
			return cmp.Compare(b2i((x.Form == "inf1") != finite), b2i((y.Form == "inf1") != finite))
		})
	}
	a.Tags = tags
	return a
}

func likeliest(ix *dict.Index, ex *corpus.Examples, found []dict.Analysis) (string, []dict.Analysis, bool) {
	for _, a := range found {
		if IsEmptyWord(ix, a.ID) {
			return "", nil, false
		}
	}
	rare := func(a dict.Analysis) bool {
		return !slices.ContainsFunc(a.Tags, func(t morph.Tag) bool {
			return !(t.Form == "ins.pl" || t.Case == "ins.pl" || strings.HasPrefix(t.Form, "pot."))
		})
	}
	var common []dict.Analysis
	for _, a := range found {
		if !rare(a) {
			common = append(common, a)
		}
	}
	if len(common) == 0 {
		return "", nil, false
	}
	type count struct {
		n int
		l string
	}
	var by []count
	lemmaOf := func(r dict.Rec) string { return strings.ReplaceAll(morph.Norm(r.Lemma), "seistä", "seisoa") }
	for _, a := range common {
		r, ok := ix.Rec(a.ID)
		if !ok {
			continue
		}
		l := lemmaOf(r)
		if !slices.ContainsFunc(by, func(c count) bool { return c.l == l }) {
			from, to := ex.Range(l)
			by = append(by, count{to - from, l})
		}
	}
	slices.SortFunc(by, func(a, b count) int { return cmp.Or(cmp.Compare(b.n, a.n), strings.Compare(b.l, a.l)) })
	if len(by) == 0 || len(by) > 1 && by[0].n < 2*by[1].n+1 {
		return "", nil, false
	}
	lemma := by[0].l
	var readings []dict.Analysis
	for _, a := range common {
		if r, ok := ix.Rec(a.ID); ok && lemmaOf(r) == lemma {
			readings = append(readings, a)
		}
	}
	slices.SortStableFunc(readings, func(x, y dict.Analysis) int {
		rx, _ := ix.Rec(x.ID)
		ry, _ := ix.Rec(y.ID)
		return cmp.Compare(b2i(!dict.IsVerb(rx)), b2i(!dict.IsVerb(ry)))
	})
	return lemma, readings, true
}
