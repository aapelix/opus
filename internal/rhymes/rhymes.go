package rhymes

import (
	"cmp"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

const (
	common  = 3
	maxEach = 100
)

type Rhymes struct {
	IDs       []uint32
	Syllables []string
	Heads     []uint8
	Common    []bool
	One, Two  map[string][]uint32
}

type Group struct {
	Syllables int      `json:"syllables"`
	Words     []string `json:"words"`
}

func rime(s string) (string, bool) {
	i := strings.IndexFunc(s, morph.SyllableVowel)
	if i < 0 {
		return "", false
	}
	return s[i:], true
}

func key(s []string, n int) (string, bool) {
	if n > len(s) || n == 0 {
		return "", false
	}
	tail := s[len(s)-n:]
	r, ok := rime(tail[0])
	if !ok {
		return "", false
	}
	var b strings.Builder
	b.WriteString(r)
	for _, x := range tail[1:] {
		b.WriteString("·")
		b.WriteString(x)
	}
	return b.String(), true
}

func rhyming(a, b []string) int {
	same := 0
	for same < len(a) && same < len(b) && a[len(a)-1-same] == b[len(b)-1-same] {
		same++
	}
	i := same + 1
	if i > len(a) || i > len(b) {
		return 0
	}
	ea, oka := rime(a[len(a)-i])
	eb, okb := rime(b[len(b)-i])
	if oka && okb && ea == eb {
		return i
	}
	return 0
}

var clean = strings.NewReplacer("-", "", "'", "", "’", "", " ", "")

func read(ix *dict.Index, id uint32) ([]string, int, bool) {
	s, head := ix.SyllablesAndHead(id)
	if s == nil {
		return nil, 0, false
	}
	out := make([]string, len(s))
	for i, x := range s {
		out[i] = clean.Replace(morph.Norm(x))
	}
	return out, head, true
}

func Build(ix *dict.Index, ex *corpus.Examples) *Rhymes {
	r := &Rhymes{One: map[string][]uint32{}, Two: map[string][]uint32{}}
	seen := map[string]bool{}
	for id := range uint32(ix.Len()) {
		rec, ok := ix.Rec(id)
		if !ok || morph.IsPrefix(rec.Lemma) || strings.Contains(rec.Lemma, " ") {
			continue
		}
		nl := morph.Norm(rec.Lemma)
		if seen[nl] {
			continue
		}
		seen[nl] = true
		s, head, ok := read(ix, id)
		if !ok {
			continue
		}
		n := min(len(s), 2)
		k, ok := key(s, n)
		if !ok {
			continue
		}
		at := uint32(len(r.IDs))
		if n == 1 {
			r.One[k] = append(r.One[k], at)
		} else {
			r.Two[k] = append(r.Two[k], at)
		}
		from, to := ex.Range(rec.Lemma)
		r.IDs = append(r.IDs, id)
		r.Syllables = append(r.Syllables, strings.Join(s, "·"))
		r.Heads = append(r.Heads, uint8(head))
		r.Common = append(r.Common, to-from >= common)
	}
	return r
}

func (r *Rhymes) Of(ix *dict.Index, id uint32) []Group {
	s, head, ok := read(ix, id)
	if !ok {
		return []Group{}
	}
	type hit struct {
		n, w  int
		syl   []string
		len   int
		lemma string
	}
	var found []hit
	var lists [][]uint32
	if k, ok := key(s, 2); ok {
		lists = append(lists, r.Two[k])
	}
	if k, ok := key(s, 1); ok && head == 1 {
		lists = append(lists, r.One[k])
	}
	for _, l := range lists {
		for _, w := range l {
			syl := strings.Split(r.Syllables[w], "·")
			n := rhyming(s, syl)
			wh := int(r.Heads[w])
			compound := wh < len(syl)
			if n > 0 && (!compound || n > wh && wh != head) {
				lemma := ""
				if rec, ok := ix.Rec(r.IDs[w]); ok {
					lemma = morph.Norm(rec.Lemma)
				}
				found = append(found, hit{n, int(w), syl, len(syl), lemma})
			}
		}
	}
	type nl struct {
		n int
		l string
	}
	all := map[nl]bool{}
	for _, f := range found {
		all[nl{f.n, f.lemma}] = true
	}
	found = slices.DeleteFunc(found, func(f hit) bool {
		k := 0
		for i := range f.lemma {
			if k < 3 {
				k++
				continue
			}
			if all[nl{f.n, f.lemma[i:]}] && len(ix.Lookup(f.lemma[:i])) > 0 {
				return true
			}
		}
		return false
	})
	diff := func(a int) int {
		if a > len(s) {
			return a - len(s)
		}
		return len(s) - a
	}
	slices.SortStableFunc(found, func(a, b hit) int {
		return cmp.Or(cmp.Compare(b.n, a.n), cmp.Compare(b2i(!r.Common[a.w]), b2i(!r.Common[b.w])),
			cmp.Compare(diff(a.len), diff(b.len)), cmp.Compare(r.IDs[a.w], r.IDs[b.w]))
	})
	out := []Group{}
	for i := 0; i < len(found); {
		j := i
		for j < len(found) && found[j].n == found[i].n {
			j++
		}
		g := Group{Syllables: found[i].n, Words: []string{}}
		for _, f := range found[i:min(j, i+maxEach)] {
			if rec, ok := ix.Rec(r.IDs[f.w]); ok {
				g.Words = append(g.Words, rec.Lemma)
			}
		}
		out = append(out, g)
		i = j
	}
	return out
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}
