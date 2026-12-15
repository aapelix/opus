package suggest

import (
	"cmp"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

const (
	Max     = 8
	crowded = 500
)

type Words struct {
	Weight []uint16
	Top    map[string][]uint32
}

type candidate struct {
	exact  bool
	weight uint16
	runes  int
	key    string
	id     uint32
}

func order(a, b candidate) int {
	if a.exact != b.exact {
		if a.exact {
			return -1
		}
		return 1
	}
	return cmp.Or(cmp.Compare(b.weight, a.weight), cmp.Compare(a.runes, b.runes),
		strings.Compare(a.key, b.key), cmp.Compare(a.id, b.id))
}

func weigh(r dict.Rec, wikt []senses.Wikt, examples int) uint16 {
	n := examples
	if r.Source == morph.Kotus {
		n += 5
	}
	for _, w := range wikt {
		n += 2 * len(w.Idioms)
		for _, x := range w.Related {
			n += len(x.Words)
		}
	}
	return uint16(min(n, 1<<16-1))
}

func Build(ix *dict.Index, ss *senses.Senses, ex *corpus.Examples) *Words {
	s := &Words{Weight: make([]uint16, ix.Len()), Top: map[string][]uint32{}}
	for id := range uint32(ix.Len()) {
		r, ok := ix.Rec(id)
		if !ok {
			continue
		}
		from, to := ex.Range(r.Lemma)
		s.Weight[id] = weigh(r, ss.Get(int(id)), to-from)
	}
	count := map[string]int{}
	ix.Complete("", func(key []byte, _ uint32) {
		k := string(key)
		for n := 2; n <= morph.Runes(k); n++ {
			count[morph.TakeRunes(k, n)]++
		}
	})
	for p, n := range count {
		if n > crowded {
			s.Top[p] = s.search(ix, p)
		}
	}
	return s
}

func (s *Words) weight(ix *dict.Index, id uint32, key string) uint16 {
	var w uint16
	for ; int(id) < len(s.Weight); id++ {
		r, ok := ix.Rec(id)
		if !ok || morph.Norm(r.Lemma) != key {
			break
		}
		w = max(w, s.Weight[id])
	}
	return w
}

func (s *Words) search(ix *dict.Index, prefix string) []uint32 {
	var found []candidate
	ix.Complete(prefix, func(key []byte, id uint32) {
		k := string(key)
		found = append(found, candidate{k == prefix, s.weight(ix, id, k), morph.Runes(k), k, id})
	})
	slices.SortFunc(found, order)
	out := make([]uint32, min(len(found), Max))
	for i := range out {
		out[i] = found[i].id
	}
	return out
}

func (s *Words) For(ix *dict.Index, q string) []string {
	key := morph.Norm(q)
	if morph.Runes(key) < 2 {
		return nil
	}
	ids, ok := s.Top[key]
	if !ok {
		ids = s.search(ix, key)
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if r, ok := ix.Rec(id); ok {
			out = append(out, r.Lemma)
		}
	}
	return out
}
