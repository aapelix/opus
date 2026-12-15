package thesaurus

import (
	"cmp"
	_ "embed"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

const (
	weightIdiom = 10
	weightSlang = 5
	weightPlain = 1
	maxOptions  = 12
	few         = 3
)

var keep = []string{
	"olla", "voida", "saada", "tulla", "pitää", "täytyä", "alkaa", "jäädä", "kuulua", "tehdä", "ottaa",
	"antaa", "panna", "käydä", "mennä", "asettaa", "hyvin", "niin", "itse", "vain", "myös", "yksi",
	"kaksi", "kaikki", "moni", "muu", "sama", "ensimmäinen", "esimerkki", "koko",
}

var rude = []string{
	"narttu", "ämmä", "akka", "huora", "lutka", "horo", "homo", "hintti", "neekeri", "ryssä",
	"mustalainen", "manne", "mutakuono", "vammainen", "mongoloidi", "retardi", "kana", "hurri",
	"suttura", "skitso", "syöpäinen", "vajakki", "uros", "sikiö",
	"palveluspaikka", "savu", "päänsärky", "murre", "koukku", "hellapoliisi",
}

var slots = []string{"joku", "jokin", "jku", "jkin", "jk", "jnk", "jnkn", "jtk", "jstk", "jkn", "tms", "esim"}

var slotPrefixes = []string{"jokin", "joku", "jonk", "jota", "jost", "joss", "joll", "jolt", "johon", "joksi"}

var negations = []string{
	"en", "et", "ei", "emme", "ette", "eivät", "enkä", "etkä", "eikä", "emmekä", "ettekä", "eivätkä",
	"älä", "älkää", "älköön", "älkäämme", "älkööt",
}

var doubled = []string{
	"kävellä", "juosta", "mennä", "tulla", "lähteä", "kulkea", "ajaa", "istua", "seistä", "seisoa", "maata",
	"nukkua", "syödä", "juoda", "puhua", "nauraa", "itkeä", "huutaa", "laulaa", "katsoa", "katsella", "tanssia",
	"sataa", "pudota", "kaatua", "hypätä", "lentää", "uida", "kiivetä", "odottaa", "levätä", "laiskotella",
}

var intransitive = []string{"olla", "tulla", "mennä", "nousta", "jäädä", "käydä", "alkaa", "lähteä", "päästä"}

type Choice struct {
	Text   string `json:"text"`
	Weight uint32 `json:"weight"`
}

type Piece struct {
	Text    string   `json:"text"`
	Options []Choice `json:"options"`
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
}

type Fixed struct {
	Then    []string
	Instead string
}

type Funny struct {
	Slang  map[string][]string
	Near   map[string][]string
	Idioms map[string][]Idiom
	Fixed  map[string][]Fixed
	Rude   map[string]bool
	Quips  map[string][]Quip
}

//go:embed idioms.txt
var idiomsTxt string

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

func explanations(gloss string) [][]string {
	plain := strings.ReplaceAll(strings.ReplaceAll(withoutBrackets(gloss), " tai ", ","), " eli ", ",")
	var out [][]string
	for _, c := range strings.FieldsFunc(plain, func(r rune) bool { return strings.ContainsRune(",;./:", r) }) {
		if strings.ContainsAny(c, "!?") {
			continue
		}
		if w := morph.Tokens(c); len(w) > 0 {
			out = append(out, w)
		}
	}
	slices.SortFunc(out, slices.Compare)
	return slices.CompactFunc(out, slices.Equal)
}

func insulting(s senses.Sense) bool {
	return slices.ContainsFunc(s.Register, func(r string) bool { return r == "halventava" || r == "alatyyli" })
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
	return Idiom{p, slices.Clone(then), way}, true
}

func cutFirst(s string) (string, string, bool) {
	for i := range s {
		if i > 0 {
			return s[:i], s[i:], true
		}
	}
	return s, "", s != ""
}

func NewFunny(ix *dict.Index, ss *senses.Senses, ex *corpus.Examples) *Funny {
	f := &Funny{
		Quips:  quips(ix, ex),
		Slang:  map[string][]string{},
		Near:   map[string][]string{},
		Idioms: map[string][]Idiom{},
		Fixed:  map[string][]Fixed{},
		Rude:   map[string]bool{},
	}
	for _, r := range rude {
		f.Rude[r] = true
	}
	funny := []string{"arkikieli", "slangi", "murre", "leikkimielinen", "ylätyyli", "vanhentunut"}
	seen := map[string]bool{}
	for id := range uint32(ix.Len()) {
		r, _ := ix.Rec(id)
		lemma := r.Lemma
		for _, w := range ss.Get(int(id)) {
			var defs []senses.Sense
			for _, s := range w.Senses {
				if s.Kind == "def" {
					defs = append(defs, s)
				}
			}
			if len(defs) > 0 && (insulting(defs[0]) || slices.ContainsFunc(defs[1:], func(s senses.Sense) bool {
				return slices.Contains(s.Register, "halventava")
			})) {
				f.Rude[morph.Norm(lemma)] = true
			}
			for _, s := range defs {
				if insulting(s) {
					continue
				}
				if !slices.ContainsFunc(s.Register, func(r string) bool { return slices.Contains(funny, r) }) {
					if e := explanations(s.Text); len(e) == 1 && len(e[0]) == 1 {
						own, other := morph.Norm(lemma), e[0][0]
						f.Near[own] = append(f.Near[own], other)
						f.Near[other] = append(f.Near[other], own)
					}
					continue
				}
				for _, e := range explanations(s.Text) {
					if len(e) == 1 && !slices.Contains(f.Slang[e[0]], lemma) {
						f.Slang[e[0]] = append(f.Slang[e[0]], lemma)
					}
				}
			}
			for _, i := range w.Idioms {
				k := morph.Norm(i.Phrase)
				fresh := !seen[k]
				seen[k] = true
				if !fresh || i.Phrase == "tulla mieleen" || strings.Contains(i.Gloss, "alatyyl") || strings.Contains(i.Gloss, "halvent") {
					continue
				}
				for _, e := range explanations(i.Gloss) {
					if len(e) > 3 || slices.ContainsFunc(e, func(w string) bool { return isSlot(ix, w) }) {
						continue
					}
					then := e[1:]
					if !slices.ContainsFunc(then, func(w string) bool { return posOf(ix, w) != morph.Adv }) {
						then = nil
					}
					if slices.Contains(keep, e[0]) && len(then) == 0 {
						continue
					}
					if x, ok := idiomIn(ix, i.Phrase, e[0], then, 6); ok {
						f.Idioms[e[0]] = append(f.Idioms[e[0]], x)
					}
				}
			}
		}
	}
	for _, line := range strings.Split(idiomsTxt, "\n") {
		f.learn(ix, line)
	}
	return f
}

func (f *Funny) learn(ix *dict.Index, line string) bool {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return true
	}
	if pair, ok := strings.CutPrefix(line, "~ "); ok {
		p := strings.Fields(pair)
		if len(p) != 2 || slices.ContainsFunc(p, func(w string) bool { return posOf(ix, w)&morph.Verb == 0 }) {
			return false
		}
		f.Idioms[p[0]] = append(f.Idioms[p[0]], Idiom{p, nil, WayDouble})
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
			f.Fixed[first] = append(f.Fixed[first], Fixed{words, r})
		}
		return true
	}
	l := morph.Tokens(left)
	if len(l) == 0 {
		return false
	}
	i, ok := idiomIn(ix, right, l[0], l[1:], 9)
	if !ok {
		return false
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

func (f *Funny) say(t *Thesaurus, ix *dict.Index, i Idiom, word, about string, a dict.Analysis, not string, negated bool) (string, bool) {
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
		v, ok := first(t.Inflect(ix, p[n], morph.Subst, a))
		if !ok {
			return "", false
		}
		p[n] = v
		bare := dict.Analysis{ID: a.ID, Tags: a.Tags}
		for k := n - 1; k >= 0; k-- {
			s, ok := agree(t, ix, p[k], bare)
			if !ok {
				break
			}
			p[k] = s
		}
	}
	return MatchCase(word, strings.Join(p, " ")), true
}

func (f *Funny) offer(t *Thesaurus, ix *dict.Index, lemma, word string, pos uint16, a dict.Analysis, synonym string, weight uint32, options *[]Choice) {
	ns := morph.Norm(synonym)
	if f.Rude[ns] || strings.IndexFunc(synonym, func(c rune) bool { return morph.IsUpper(c) || c == '-' }) >= 0 || strings.HasSuffix(ns, lemma) {
		return
	}
	if s, ok := first(t.Inflect(ix, synonym, pos, a)); ok && morph.Norm(s) != morph.Norm(word) {
		add(options, MatchCase(word, s), weight)
	}
}

type Swap struct {
	From, To int
	Options  []Choice
}

func (f *Funny) Swaps(t *Thesaurus, ix *dict.Index, ex *corpus.Examples, text string) []Swap {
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
		end := b
		var options []Choice
		for _, x := range f.Fixed[morph.Norm(word)] {
			to, ok := follows(x.Then)
			if !ok || to < end {
				continue
			}
			if to > end {
				options = options[:0]
				end = to
			}
			s := MatchCase(word, x.Instead)
			if strings.HasPrefix(text[to:], ",") || !strings.HasPrefix(text[to:], " ") {
				s = strings.TrimRight(s, ",")
			}
			add(&options, s, weightIdiom)
		}
		found := cache[word]
		var lemma string
		var readings []dict.Analysis
		if tag, ok := toBe(morph.Norm(word)); ok {
			lemma, readings = "olla", []dict.Analysis{{Tags: []morph.Tag{{Form: tag}}}}
		} else if l, rs, ok := likeliest(ix, ex, found); ok {
			lemma, readings = l, rs
		} else {
			if len(options) > 0 {
				out = append(out, Swap{a, end, options})
				done = end
			}
			continue
		}
		from, to := clauseAround(text, spans, k)
		finite := false
		for j := from; j < to && !finite; j++ {
			if j == k {
				continue
			}
			for _, x := range at(j) {
				if r, ok := ix.Rec(x.ID); ok && r.Pos&morph.Neg != 0 {
					finite = true
				}
				if !slices.ContainsFunc(x.Tags, func(t morph.Tag) bool {
					return t.Case != "" || !hasAnyPrefix(t.Form, "pres.", "past.", "cond.", "pot.", "imp.")
				}) {
					finite = true
				}
			}
		}
		joined := false
		if k > from {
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
						joined = !slices.ContainsFunc(verbs, func(x dict.Analysis) bool {
							return !slices.Equal(x.Tags, []morph.Tag{{Form: "inf1"}})
						})
						break
					}
				}
			}
		}
		not, negated := "", false
		for j := k - 1; j >= from; j-- {
			w := morph.Norm(text[spans[j][0]:spans[j][1]])
			neg := slices.Contains(negations, w) || slices.ContainsFunc(at(j), func(x dict.Analysis) bool {
				r, ok := ix.Rec(x.ID)
				return ok && r.Pos&morph.Neg != 0
			})
			if neg {
				not, negated = w, true
				break
			}
		}
		for i := range readings {
			readings[i] = settle(readings[i], finite || joined)
		}
		predicate := k+1 >= len(spans)
		if !predicate {
			n := spans[k+1]
			switch text[n[0]:n[1]] {
			case "ja", "mutta", "koska", "kun", "että", "eikä", "tai":
				predicate = true
			default:
				predicate = text[b:n[0]] != " "
			}
		}
		for _, i := range f.Idioms[lemma] {
			if i.Way == WaySimile && !predicate {
				continue
			}
			to, ok := follows(i.Then)
			if !ok || to < end {
				continue
			}
			for _, r := range readings {
				if s, ok := f.say(t, ix, i, word, lemma, r, not, negated); ok {
					if to > end {
						options = options[:0]
						end = to
					}
					if at := strings.LastIndexByte(s, ' '); i.Way == WayDouble && at >= 0 {
						if slices.Contains(doubled, i.Phrase[0]) {
							add(&options, s, weightSlang)
						}
						s = MatchCase(word, s[at+1:])
					}
					add(&options, s, weightIdiom)
					break
				}
			}
		}
		if end == b && !slices.Contains(keep, lemma) {
			for _, r := range readings {
				var pos uint16
				if rec, ok := ix.Rec(r.ID); ok {
					pos = rec.Pos
				}
				if pos&morph.Adj != 0 && len(ix.AllForms(r.ID)) < 2 {
					continue
				}
				for _, s := range f.Slang[lemma] {
					f.offer(t, ix, lemma, word, pos, r, s, weightSlang, &options)
				}
				for _, s := range t.Synonyms[r.ID] {
					f.offer(t, ix, lemma, word, pos, r, s, weightPlain, &options)
				}
				for _, s := range f.Near[lemma] {
					f.offer(t, ix, lemma, word, pos, r, s, weightPlain, &options)
				}
				if len(options) < few {
					for _, s := range append(slices.Clip(t.Synonyms[r.ID]), f.Slang[lemma]...) {
						var further []string
						for _, id := range ix.ByLemma(s) {
							further = append(further, t.Synonyms[id]...)
						}
						further = append(further, f.Slang[morph.Norm(s)]...)
						for _, x := range further {
							if len(options) < few {
								f.offer(t, ix, lemma, word, pos, r, x, weightPlain, &options)
							}
						}
					}
				}
			}
		}
		orig := morph.Norm(text[a:end])
		options = slices.DeleteFunc(options, func(o Choice) bool { return morph.Norm(o.Text) == orig })
		slices.SortStableFunc(options, func(x, y Choice) int { return cmp.Compare(y.Weight, x.Weight) })
		options = options[:min(len(options), maxOptions)]
		if len(options) > 0 {
			out = append(out, Swap{a, end, options})
			done = end
		}
	}
	return out
}

func hasAnyPrefix(s string, ps ...string) bool {
	for _, p := range ps {
		if strings.HasPrefix(s, p) {
			return true
		}
	}
	return false
}

func (f *Funny) Rewrite(t *Thesaurus, ix *dict.Index, ex *corpus.Examples, text string, seed uint64) []Piece {
	return newTeller(t, f.Quips, ix, ex, seed).tell(text, f.Swaps(t, ix, ex, text))
}

var toBeTags = map[string]string{
	"olen": "pres.1sg", "olet": "pres.2sg", "on": "pres.3sg", "olemme": "pres.1pl", "olette": "pres.2pl",
	"ovat": "pres.3pl", "olin": "past.1sg", "olit": "past.2sg", "oli": "past.3sg", "olimme": "past.1pl",
	"olitte": "past.2pl", "olivat": "past.3pl", "olisin": "cond.1sg", "olisit": "cond.2sg",
	"olisi": "cond.3sg", "olisimme": "cond.1pl", "olisivat": "cond.3pl",
}

func toBe(w string) (string, bool) {
	t, ok := toBeTags[w]
	return t, ok
}

func add(options *[]Choice, text string, weight uint32) {
	if !slices.ContainsFunc(*options, func(o Choice) bool { return o.Text == text }) {
		*options = append(*options, Choice{text, weight})
	}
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
