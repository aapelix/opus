package harvest

import (
	"cmp"
	"math"
	"math/bits"
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/thesaurus"
)

const (
	Noun      uint8 = 1
	Adjective uint8 = 2
	Action    uint8 = 4
	Number    uint8 = 8
	Particle  uint8 = 16
)

var allClasses = [...]uint8{Noun, Adjective, Action, Number, Particle}

const (
	lead = 3.0
	seen = 150
)

func Classes(pos uint16) uint8 {
	var c uint8
	for _, m := range [...]struct {
		mask  uint16
		class uint8
	}{
		{morph.Subst | morph.Abbr, Noun},
		{morph.Adj, Adjective},
		{morph.Verb | morph.Neg, Action},
		{morph.Num, Number},
		{morph.Adv | morph.Interj | morph.Pron | morph.Conj | morph.Prep | morph.Postp, Particle},
	} {
		if pos&m.mask != 0 {
			c |= m.class
		}
	}
	return c
}

type shape = uint32

const (
	shapeStart shape = iota
	shapeEnd
	shapeComma
	shapeUnknown
	shapeName
	shapeDigits
)

type reading struct {
	id    uint32
	class uint8
	form  uint32
}

type gword struct {
	shape    shape
	readings []reading
}

type seenKey struct {
	class uint8
	form  uint32
	place uint8
	shape shape
}

type totalKey struct {
	class uint8
	form  uint32
}

type Grammar struct {
	ix    *dict.Index
	names map[string]uint32
	words map[string]*gword
	seen  map[seenKey]uint32
	total map[totalKey]uint32
}

func NewGrammar(ix *dict.Index) *Grammar {
	return &Grammar{ix, map[string]uint32{}, map[string]*gword{}, map[seenKey]uint32{}, map[totalKey]uint32{}}
}

func alnum(c rune) bool { return morph.IsAlpha(c) || unicode.IsNumber(c) }

func pieces(text string) []string {
	var out []string
	start := -1
	add := func(s string) {
		if s != "" {
			out = append(out, s)
		}
	}
	step := func(i int, c rune) {
		word := alnum(c) || c == '-'
		switch {
		case start < 0 && word:
			start = i
		case start >= 0 && !word:
			add(strings.Trim(text[start:i], "-"))
			start = -1
		}
		if strings.ContainsRune(",;:()–—.!?\"”", c) {
			add(text[i : i+utf8.RuneLen(c)])
		}
	}
	for i, c := range text {
		step(i, c)
	}
	step(len(text), ' ')
	return out
}

func (g *Grammar) name(s string) uint32 {
	if n, ok := g.names[s]; ok {
		return n
	}
	n := uint32(len(g.names)) + 10
	g.names[s] = n
	return n
}

func (g *Grammar) word(w string) *gword {
	key := morph.Norm(w)
	if x, ok := g.words[key]; ok {
		return x
	}
	var readings []reading
	var parts []string
	empty := false
	for _, a := range g.ix.Analyse(key) {
		r, _ := g.ix.Rec(a.ID)
		tags := make([]string, len(a.Tags))
		for i, t := range a.Tags {
			tags[i] = t.Form + t.Case
		}
		slices.Sort(tags)
		form := strings.Join(slices.Compact(tags), "/")
		if a.Endings.Possessive != "" {
			form += "+own"
		}
		class := Classes(r.Pos)
		empty = empty || thesaurus.IsEmptyWord(g.ix, a.ID)
		parts = append(parts, strconv.Itoa(int(class))+" "+form)
		l := r.Lemma
		ordinal := class == Number && (strings.HasSuffix(l, "s") && !strings.HasSuffix(l, "yks") && l != "kaks" ||
			strings.HasSuffix(l, "nen") || strings.HasSuffix(l, "ka"))
		if ordinal {
			class = 0
		}
		readings = append(readings, reading{a.ID, class, g.name(form)})
	}
	slices.Sort(parts)
	parts = slices.Compact(parts)
	var s shape
	switch {
	case empty:
		s = g.name(key)
	case len(parts) > 0 && len(parts) <= 3:
		s = g.name(strings.Join(parts, "|"))
	default:
		s = shapeUnknown
	}
	x := &gword{s, readings}
	g.words[key] = x
	return x
}

func (g *Grammar) shape(p []string, at int) shape {
	if at < 0 {
		return shapeStart
	}
	if at >= len(p) {
		return shapeEnd
	}
	w := p[at]
	c, _ := utf8.DecodeRuneInString(w)
	if !alnum(c) {
		if strings.ContainsRune(".!?", c) {
			return shapeEnd
		}
		return shapeComma
	}
	if unicode.IsNumber(c) {
		return shapeDigits
	}
	s := g.word(w).shape
	if morph.IsUpper(c) && at > 0 {
		return shapeName
	}
	return s
}

func (g *Grammar) around(p []string, at int) [4]shape {
	return [4]shape{g.shape(p, at-2), g.shape(p, at-1), g.shape(p, at+1), g.shape(p, at+2)}
}

func (g *Grammar) Read(text string) {
	p := pieces(text)
	for at, w := range p {
		c, _ := utf8.DecodeRuneInString(w)
		if !morph.IsAlpha(c) || at > 0 && morph.IsUpper(c) {
			continue
		}
		r := g.word(w).readings
		if len(r) == 0 {
			continue
		}
		class, form := r[0].class, r[0].form
		if bits.OnesCount8(class) != 1 || slices.ContainsFunc(r, func(x reading) bool { return x.class != class || x.form != form }) {
			continue
		}
		for place, s := range g.around(p, at) {
			g.seen[seenKey{class, form, uint8(place), s}]++
		}
		g.total[totalKey{class, form}]++
	}
}

type Entry struct {
	ID      uint32
	Classes uint8
}

func (g *Grammar) Class(text, surface string, entries []Entry) (uint8, bool) {
	p := pieces(text)
	at := slices.IndexFunc(p, func(w string) bool { return morph.Norm(w) == surface })
	if at < 0 {
		return 0, false
	}
	around := g.around(p, at)
	readings := g.word(surface).readings
	type score struct {
		s     float32
		class uint8
	}
	var scores []score
	for _, class := range allClasses {
		best, has := float32(0), false
		for _, e := range entries {
			i := slices.IndexFunc(readings, func(r reading) bool { return r.id == e.ID })
			if i < 0 || e.Classes&class == 0 {
				continue
			}
			form := readings[i].form
			total := g.total[totalKey{class, form}]
			if total < seen {
				return 0, false
			}
			var s float32
			for place, sh := range around {
				weight := float32(0.5)
				if place == 1 || place == 2 {
					weight = 1
				}
				n := float32(g.seen[seenKey{class, form, uint8(place), sh}])
				s += weight * ln((n+0.3)/(float32(total)+300))
			}
			if !has || s > best {
				best = s
			}
			has = true
		}
		if has {
			scores = append(scores, score{best, class})
		}
	}
	slices.SortStableFunc(scores, func(a, b score) int { return cmp.Compare(b.s, a.s) })
	var class uint8
	switch {
	case len(scores) == 1:
		return scores[0].class, true
	case len(scores) >= 2 && scores[0].s-scores[1].s >= lead:
		class = scores[0].class
	default:
		return 0, false
	}
	counts := slices.ContainsFunc(scores, func(s score) bool { return s.class == Number })
	if !counts || (class == Number) == g.counted(p, at) {
		return class, true
	}
	return 0, false
}

func (g *Grammar) counted(p []string, at int) bool {
	isNumber := func(i int) bool {
		if i < 0 || i >= len(p) {
			return false
		}
		w := p[i]
		if c, _ := utf8.DecodeRuneInString(w); unicode.IsNumber(c) {
			return true
		}
		for _, id := range g.ix.Lookup(w) {
			if r, ok := g.ix.Rec(id); ok && r.Pos&morph.Num != 0 {
				return true
			}
		}
		return false
	}
	partitive := func(w string) bool {
		for _, a := range g.ix.Analyse(w) {
			for _, t := range a.Tags {
				if t.Form == "par.sg" || t.Case == "par.sg" {
					return true
				}
			}
		}
		return false
	}
	return at+1 < len(p) && partitive(p[at+1]) || isNumber(at+1) || at > 0 && isNumber(at-1)
}

func ln(x float32) float32 { return float32(math.Log(float64(x))) }
