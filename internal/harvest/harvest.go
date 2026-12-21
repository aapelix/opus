package harvest

import (
	"bufio"
	"cmp"
	"encoding/json/v2"
	"math"
	"os"
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

type sentence struct {
	Text   string `json:"text"`
	Source string `json:"source"`
	Kind   string `json:"kind"`
	Chair  bool   `json:"chair"`
	URL    string `json:"url"`
}

var ranks = []string{"kivi", "sananlasku", "eduskunta", "wikipedia", "kirja", "finlex"}

func rank(kind string) int {
	if i := slices.Index(ranks, kind); i >= 0 {
		return i
	}
	return len(ranks)
}

func isOld(kind string) bool { return kind == "kivi" || kind == "sananlasku" || kind == "kirja" }

const (
	perSense      = 8
	perUnknown    = 12
	perUndefined  = 5
	pool          = 40
	lesson        = 8
	article       = 4
	recognised    = 0.7
	recognisedOld = 0.5
)

type Stats struct {
	Sentences, Finnish, Lemmas, WeakOnly, WithSense, WithoutSense int
	Test                                                          string
}

type kept struct {
	text, original, source, url string
	rank                        int
	bag                         []uint32
}

type cand struct {
	score   int
	id      int
	weak    bool
	surface string
	ids     []uint32
}

type found struct {
	lemma   string
	weak    bool
	surface string
	ids     []uint32
}

type line struct {
	Lemma    string `json:"lemma"`
	Original string `json:"original,omitempty"`
	Sense    string `json:"sense,omitempty"`
	Source   string `json:"source"`
	Text     string `json:"text"`
	URL      string `json:"url,omitempty"`
}

func EachLine(paths []string, f func([]byte) error) error {
	for _, p := range paths {
		file, err := os.Open(p)
		if err != nil {
			return err
		}
		s := bufio.NewScanner(file)
		s.Buffer(make([]byte, 1<<20), 1<<28)
		for s.Scan() {
			if err := f(s.Bytes()); err != nil {
				file.Close()
				return err
			}
		}
		file.Close()
		if err := s.Err(); err != nil {
			return err
		}
	}
	return nil
}

func Run(ix *dict.Index, ss *senses.Senses, inputs []string, out string) (Stats, error) {
	var st Stats
	var all []kept
	best := map[string][][]cand{}
	lem := NewLemmas(ix)
	g := NewGrammar(ix)
	err := EachLine(inputs, func(b []byte) error {
		var s sentence
		if err := json.Unmarshal(b, &s); err != nil {
			return err
		}
		st.Sentences++
		old := isOld(s.Kind)
		original := ""
		if s.Kind == "sananlasku" || s.Kind == "kirja" {
			modern := Modernise(ix, s.Text, s.Kind == "kirja")
			if modern != strings.NewReplacer("w", "v", "W", "V").Replace(s.Text) {
				original = s.Text
			}
			s.Text = modern
		}
		toks := morph.Tokens(s.Text)
		known := 0
		var lemmas []found
		for pos, t := range toks {
			ids := ix.Lookup(t)
			weak, names := false, true
			if len(ids) == 0 {
				for _, st := range dict.PossessiveStems(t) {
					if f := ix.Lookup(st); len(f) > 0 {
						ids = f
						break
					}
				}
			}
			if len(ids) == 0 && old {
				ids = Resolve(ix, Word(ix, t))
			}
			if len(ids) == 0 {
				parts := ix.SplitCompound(t)
				if parts == nil {
					continue
				}
				weak = true
				ids = slices.DeleteFunc(ix.Lookup(parts[len(parts)-1]), func(i uint32) bool {
					r, ok := ix.Rec(i)
					return !ok || dict.IsVerb(r) || utf8.RuneCountInString(r.Lemma) < 5
				})
				names = pos > 0 && len(ids) > 0
			}
			known++
			if !names {
				continue
			}
			lemma, one := "", true
			for _, i := range ids {
				if r, ok := ix.Rec(i); ok {
					if lemma != "" && r.Lemma != lemma {
						one = false
					}
					lemma = r.Lemma
				}
			}
			if one && lemma != "" {
				lemmas = append(lemmas, found{lemma, weak, t, ids})
			}
		}
		least := float32(recognised)
		if old {
			least = recognisedOld
		}
		if len(toks) == 0 || float32(known)/float32(len(toks)) < least {
			return nil
		}
		slices.SortFunc(lemmas, func(a, b found) int {
			return cmp.Or(strings.Compare(a.lemma, b.lemma), b2i(a.weak)-b2i(b.weak),
				strings.Compare(a.surface, b.surface), slices.Compare(a.ids, b.ids))
		})
		lemmas = slices.CompactFunc(lemmas, func(a, b found) bool { return a.lemma == b.lemma })
		words := len(strings.Fields(s.Text))
		score := 100 - abs(words-11)*3
		if s.Chair {
			score -= 30
		}
		id := len(all)
		if id%lesson == 0 {
			g.Read(s.Text)
		}
		r := rank(s.Kind)
		all = append(all, kept{s.Text, original, s.Source, s.URL, r, lem.Bag(s.Text)})
		for _, l := range lemmas {
			pools := best[l.lemma]
			if pools == nil {
				pools = make([][]cand, len(ranks)+1)
				best[l.lemma] = pools
			}
			v := pools[r]
			sc := score
			if l.weak {
				sc -= 12
			}
			if len(v) == pool && v[pool-1].score >= sc {
				continue
			}
			v = append(v, cand{sc, id, l.weak, l.surface, l.ids})
			slices.SortStableFunc(v, func(a, b cand) int { return cmp.Or(cmp.Compare(b.score, a.score), cmp.Compare(a.id, b.id)) })
			pools[r] = v[:min(len(v), pool)]
		}
		return nil
	})
	if err != nil {
		return st, err
	}
	st.Finnish, st.Lemmas = len(all), len(best)

	bags := make([][]uint32, 0, len(all))
	for _, k := range all {
		bags = append(bags, k.bag)
	}
	for id := range ix.Len() {
		for _, w := range ss.Get(id) {
			for _, s := range w.Senses {
				if s.Kind == "def" {
					bags = append(bags, lem.Bag(w.Word+" "+s.Text))
				}
			}
		}
	}
	space := Train(ix.Len(), bags)
	bags = nil
	model, test := Learn(ix, ss, space, lem)
	st.Test = test
	articles := map[string][]int{}
	for i, k := range all {
		if k.rank == rank("wikipedia") {
			articles[k.source] = append(articles[k.source], i)
		}
	}

	f, err := os.Create(out)
	if err != nil {
		return st, err
	}
	defer f.Close()
	w := bufio.NewWriterSize(f, 1<<20)
	keys := make([]string, 0, len(best))
	for k := range best {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	type placed struct {
		c     *cand
		sense int
		p     float32
	}
	for _, lemma := range keys {
		pools := best[lemma]
		target := uint32(math.MaxUint32)
		if ids := ix.ByLemma(lemma); len(ids) > 0 {
			target = ids[0]
		}
		defs := Definitions(ix, ss, lemma)
		sbags := SenseBags(space, lem, target, defs)
		count := make([]int, len(defs))
		unknown := 0
		weakOnly := true
		for _, p := range pools {
			for _, c := range p {
				weakOnly = weakOnly && c.weak
			}
		}
		if weakOnly {
			st.WeakOnly++
		}
		var sayings [][]uint32
		for _, id := range ix.ByLemma(lemma) {
			for _, x := range ss.Get(int(id)) {
				for _, i := range x.Idioms {
					b := slices.DeleteFunc(lem.Bag(i.Phrase), func(w uint32) bool { return w == target || !space.Tells(w) })
					if len(b) > 0 {
						sayings = append(sayings, b)
					}
				}
			}
		}
		var ps []placed
		for _, p := range pools {
			for ci := range p {
				c := &p[ci]
				k := &all[c.id]
				fits := candidates(ix, g, defs, c, k.text)
				said := slices.ContainsFunc(sayings, func(s []uint32) bool {
					for _, w := range s {
						if _, ok := slices.BinarySearch(k.bag, w); !ok {
							return false
						}
					}
					return true
				})
				if isName(lemma, c.surface, k.text) {
					continue
				}
				if len(defs) > 1 && said {
					fits = nil
				}
				chosen, prob, ok := 0, float32(0), false
				switch len(fits) {
				case 0:
				case 1:
					chosen, prob, ok = 0, float32(math.Inf(1)), true
				default:
					var art *Context
					if a := articles[k.source]; len(a) >= article {
						var bag []uint32
						for _, i := range a {
							bag = append(bag, all[i].bag...)
						}
						bag = append(bag, lem.Bag(k.source)...)
						slices.Sort(bag)
						art = ContextOfBag(space, target, slices.Compact(bag))
					}
					ctx := NewContext(space, lem, target, k.text)
					some := make([]*SenseBag, len(fits))
					for i, fi := range fits {
						some[i] = &sbags[fi]
					}
					chosen, prob, ok = model.Choose(space, some, ctx, art, target, k.rank > rank("sananlasku"))
				}
				if ok {
					ps = append(ps, placed{c, fits[chosen], prob})
				} else {
					ps = append(ps, placed{c, -1, 0})
				}
			}
		}
		slices.SortStableFunc(ps, func(a, b placed) int {
			return cmp.Or(cmp.Compare(all[a.c.id].rank, all[b.c.id].rank), cmp.Compare(b.p, a.p))
		})
		for _, p := range ps {
			k := &all[p.c.id]
			n, limit := &unknown, perUnknown
			switch {
			case p.sense >= 0:
				n, limit = &count[p.sense], perSense
			case len(defs) == 0:
				limit = perUndefined
			}
			if *n >= limit {
				continue
			}
			*n++
			l := line{Lemma: lemma, Original: k.original, Source: k.source, Text: highlight(k.text, p.c.surface), URL: k.url}
			if p.sense >= 0 {
				st.WithSense++
				l.Sense = sbags[p.sense].Key
			} else {
				st.WithoutSense++
			}
			if err := json.MarshalWrite(w, l); err != nil {
				return st, err
			}
			w.WriteByte('\n')
		}
	}
	if err := w.Flush(); err != nil {
		return st, err
	}
	return st, f.Close()
}

func candidates(ix *dict.Index, g *Grammar, defs []Def, c *cand, text string) []int {
	var fits []int
	for i, d := range defs {
		if slices.ContainsFunc(d.Under, func(e uint32) bool { return slices.Contains(c.ids, e) }) {
			fits = append(fits, i)
		}
	}
	defined := func(id uint32) bool {
		return slices.ContainsFunc(defs, func(d Def) bool { return slices.Contains(d.Under, id) })
	}
	entries := make([]Entry, len(c.ids))
	for i, id := range c.ids {
		var all uint8
		for _, d := range defs {
			if slices.Contains(d.Under, id) {
				all |= d.Classes
			}
		}
		if all == 0 {
			if r, ok := ix.Rec(id); ok {
				all = Classes(r.Pos)
			}
		}
		entries[i] = Entry{id, all}
	}
	var classes []uint8
	for _, e := range entries {
		classes = append(classes, e.Classes)
	}
	for _, i := range fits {
		classes = append(classes, defs[i].Classes)
	}
	class := uint8(math.MaxUint8)
	if slices.ContainsFunc(classes, func(x uint8) bool { return x != classes[0] }) && !slices.Contains(classes, 0) {
		x, ok := g.Class(text, c.surface, entries)
		if !ok {
			return nil
		}
		class = x
		entry := func(id uint32) bool {
			return slices.ContainsFunc(entries, func(e Entry) bool { return e.ID == id && e.Classes&class != 0 })
		}
		fits = slices.DeleteFunc(fits, func(i int) bool {
			return defs[i].Classes&class == 0 || !slices.ContainsFunc(defs[i].Under, entry)
		})
	}
	narrows := func(i int) bool {
		t := strings.ToLower(strings.TrimLeft(defs[i].Sense.Text, "("))
		return strings.HasPrefix(t, "erityisesti ") || strings.HasPrefix(t, "etenkin ") || strings.HasPrefix(t, "varsinkin ")
	}
	before := slices.Clone(fits)
	fits = slices.DeleteFunc(fits, func(i int) bool { return i != 0 && narrows(i) && slices.Contains(before, i-1) })
	if slices.ContainsFunc(entries, func(e Entry) bool { return !defined(e.ID) && (class == math.MaxUint8 || e.Classes&class != 0) }) {
		return nil
	}
	return fits
}

func isName(lemma, surface, text string) bool {
	if morph.StartsUpper(lemma) {
		return false
	}
	sep := func(c rune) bool { return !(morph.IsAlpha(c) || c == '-') }
	at := 0
	for at <= len(text) {
		end := strings.IndexFunc(text[at:], sep)
		if end < 0 {
			end = len(text) - at
		}
		w := text[at : at+end]
		if morph.Norm(strings.Trim(w, "-")) == surface {
			before := strings.TrimRightFunc(text[:at], morph.IsSpace)
			last, ok := morph.LastRune(before)
			return morph.StartsUpper(strings.Trim(w, "-")) && ok && (alnum(last) || strings.ContainsRune(",;)", last))
		}
		if at+end >= len(text) {
			break
		}
		_, size := utf8.DecodeRuneInString(text[at+end:])
		at += end + size
	}
	return false
}

func highlight(text, surface string) string {
	start := -1
	var spans [][2]int
	step := func(i int, c rune) {
		word := morph.IsAlpha(c) || c == '-'
		if start < 0 && word {
			start = i
		} else if start >= 0 && !word {
			spans = append(spans, [2]int{start, i})
			start = -1
		}
	}
	for i, c := range text {
		step(i, c)
	}
	step(len(text), ' ')
	for _, s := range spans {
		w := text[s[0]:s[1]]
		t := strings.Trim(w, "-")
		if t != "" && morph.Norm(t) == surface {
			at := s[0] + len(w) - len(strings.TrimLeft(w, "-"))
			return text[:at] + "**" + t + "**" + text[at+len(t):]
		}
	}
	return text
}

func abs(x int) int {
	if x < 0 {
		return -x
	}
	return x
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}
