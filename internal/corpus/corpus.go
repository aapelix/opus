package corpus

import (
	"bufio"
	"encoding/json/v2"
	"os"
	"slices"
	"sort"
	"strings"

	"sana/internal/blob"
	"sana/internal/dict"
	"sana/internal/morph"
)

type Ex struct {
	Text     string `json:"text"`
	Original string `json:"original,omitempty"`
	Source   string `json:"source"`
	URL      string `json:"url,omitempty"`
	Sense    string `json:"sense,omitempty"`
}

type Examples struct {
	b                        *blob.Blob
	nLemmas, nEx             int
	first, keys, lemmas, exs int
}

func parse(b *blob.Blob) *Examples {
	e := &Examples{b: b, nLemmas: b.U32(0), nEx: b.U32(4)}
	e.first = 16
	e.keys = e.first + 4*(e.nLemmas+1)
	e.lemmas = b.U32(12)
	e.exs = e.lemmas + 4*e.nLemmas
	return e
}

func Hot(b []byte) int { return blob.Of(b).U32(8) }

func Open(path string) (*Examples, error) {
	b, err := dict.Map(path)
	if err != nil {
		return nil, err
	}
	return parse(blob.Of(b)), nil
}

func FromBlob(b *blob.Blob) *Examples { return parse(b) }

func (e *Examples) Len() int { return e.nEx }

func (e *Examples) key(i int) string {
	s, _ := e.b.Str(e.b.U32(e.keys + 4*i))
	return s
}

func (e *Examples) Lemma(i int) string {
	s, _ := e.b.Str(e.b.U32(e.lemmas + 4*i))
	return s
}

func (e *Examples) at(i int) (int, int) {
	return e.b.U32(e.exs + 4*i), e.b.U32(e.exs + 4*(i+1))
}

func (e *Examples) Ex(i int) Ex {
	var x Ex
	at, _ := e.at(i)
	x.Text, at = e.b.Str(at)
	x.Original, at = e.b.Str(at)
	x.Source, at = e.b.Str(at)
	x.URL, at = e.b.Str(at)
	x.Sense, _ = e.b.Str(at)
	return x
}

func (e *Examples) Fetch(is ...int) {
	e.b.Need(func() {
		for _, i := range is {
			e.b.Want(e.exs+4*i, 8)
			e.b.Want(e.lemmas+4*e.lemmaAt(i), 4)
		}
	})
	e.b.Need(func() {
		for _, i := range is {
			from, to := e.at(i)
			e.b.Want(from, to-from)
			e.b.Want(e.b.U32(e.lemmas+4*e.lemmaAt(i)), 64)
		}
	})
}

func (e *Examples) span(l int) (int, int) {
	return e.b.U32(e.first + 4*l), e.b.U32(e.first + 4*(l+1))
}

func (e *Examples) Get(lemma string) []Ex {
	from, to := e.Range(lemma)
	if from == to {
		return []Ex{}
	}
	e.b.Want(e.exs+4*from, 4*(to-from+1))
	e.b.Flush()
	e.b.Want(e.b.U32(e.exs+4*from), e.b.U32(e.exs+4*to)-e.b.U32(e.exs+4*from))
	e.b.Flush()
	out := make([]Ex, 0, to-from)
	for i := from; i < to; i++ {
		out = append(out, e.Ex(i))
	}
	return out
}

func (e *Examples) Range(lemma string) (int, int) {
	k := morph.Norm(lemma)
	l := sort.Search(e.nLemmas, func(i int) bool { return e.key(i) >= k })
	if l == e.nLemmas || e.key(l) != k {
		return 0, 0
	}
	return e.span(l)
}

func (e *Examples) lemmaAt(i int) int {
	return sort.Search(e.nLemmas, func(l int) bool { return e.b.U32(e.first+4*l) > i }) - 1
}

func (e *Examples) LemmaOf(i int) string { return e.Lemma(e.lemmaAt(i)) }

func (e *Examples) Each(f func(lemma string, i int)) {
	for l := range e.nLemmas {
		lemma := e.Lemma(l)
		from, to := e.span(l)
		for i := from; i < to; i++ {
			f(lemma, i)
		}
	}
}

type line struct {
	Lemma string `json:"lemma"`
	Ex
}

func ReadJSONL(path string) (*Examples, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	type group struct {
		lemma string
		xs    []Ex
	}
	groups := map[string]*group{}
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<26)
	for sc.Scan() {
		var l line
		if err := json.Unmarshal(sc.Bytes(), &l); err != nil {
			return nil, err
		}
		k := morph.Norm(l.Lemma)
		g := groups[k]
		if g == nil {
			g = &group{lemma: l.Lemma}
			groups[k] = g
		}
		g.xs = append(g.xs, l.Ex)
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	keys := make([]string, 0, len(groups))
	for k := range groups {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	var w blob.Writer
	nEx := 0
	for _, k := range keys {
		nEx += len(groups[k].xs)
	}
	w.U32(len(keys), nEx, 0, 0)
	first, keyAt := w.Reserve(len(keys)+1), w.Reserve(len(keys))
	i := 0
	for l, k := range keys {
		w.Put(first+4*l, i)
		i += len(groups[k].xs)
		w.Put(keyAt+4*l, w.Str(k))
	}
	w.Put(first+4*len(keys), nEx)
	w.Put(8, len(w.B))
	lemmaAt, exAt := w.Reserve(len(keys)), w.Reserve(nEx+1)
	w.Put(12, lemmaAt)
	for l, k := range keys {
		w.Put(lemmaAt+4*l, w.Str(groups[k].lemma))
	}
	i = 0
	for _, k := range keys {
		for _, x := range groups[k].xs {
			w.Put(exAt+4*i, len(w.B))
			for _, s := range [...]string{x.Text, x.Original, x.Source, x.URL, x.Sense} {
				w.Str(s)
			}
			i++
		}
	}
	w.Put(exAt+4*nEx, len(w.B))
	return parse(blob.Of(w.B)), nil
}

func (e *Examples) Write(path string) error { return blob.Write(path, e.b.Bytes()) }

func FromOldBooks(source string) bool {
	return strings.HasPrefix(source, "Elias Lönnrot") || strings.HasPrefix(source, "Raamattu 1776")
}
