package corpus

import (
	"bufio"
	"encoding/binary"
	"encoding/json/v2"
	"os"
	"slices"
	"sort"
	"strings"
	"unsafe"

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
	b                   []byte
	nLemmas, nEx        int
	first, keys, lemmas int
	exs                 int
}

func (e *Examples) u32(at int) int { return int(binary.LittleEndian.Uint32(e.b[at:])) }

func (e *Examples) str(at int) (string, int) {
	n, k := binary.Uvarint(e.b[at:])
	at += k
	s := e.b[at : at+int(n)]
	return unsafe.String(unsafe.SliceData(s), len(s)), at + int(n)
}

func parse(b []byte) *Examples {
	e := &Examples{b: b}
	if len(b) < 8 {
		return &Examples{b: make([]byte, 12)}
	}
	e.nLemmas, e.nEx = e.u32(0), e.u32(4)
	e.first = 8
	e.keys = e.first + 4*(e.nLemmas+1)
	e.lemmas = e.keys + 4*e.nLemmas
	e.exs = e.lemmas + 4*e.nLemmas
	return e
}

func Open(path string) (*Examples, error) {
	b, err := dict.Map(path)
	if err != nil {
		return nil, err
	}
	return parse(b), nil
}

func (e *Examples) Len() int { return e.nEx }

func (e *Examples) key(i int) string {
	s, _ := e.str(e.u32(e.keys + 4*i))
	return s
}

func (e *Examples) Lemma(i int) string {
	s, _ := e.str(e.u32(e.lemmas + 4*i))
	return s
}

func (e *Examples) Ex(i int) Ex {
	var x Ex
	at := e.u32(e.exs + 4*i)
	x.Text, at = e.str(at)
	x.Original, at = e.str(at)
	x.Source, at = e.str(at)
	x.URL, at = e.str(at)
	x.Sense, _ = e.str(at)
	return x
}

func (e *Examples) span(l int) (int, int) {
	return e.u32(e.first + 4*l), e.u32(e.first + 4*(l+1))
}

func (e *Examples) Get(lemma string) []Ex {
	from, to := e.Range(lemma)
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

func (e *Examples) LemmaOf(i int) string {
	l := sort.Search(e.nLemmas, func(l int) bool { return e.u32(e.first+4*l) > i }) - 1
	return e.Lemma(l)
}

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
	var w writer
	nEx := 0
	for _, k := range keys {
		nEx += len(groups[k].xs)
	}
	head := make([]byte, 8+4*(len(keys)+1)+8*len(keys)+4*nEx)
	put := func(at, v int) { binary.LittleEndian.PutUint32(head[at:], uint32(v)) }
	put(0, len(keys))
	put(4, nEx)
	first, keyAt, lemmaAt, exAt := 8, 8+4*(len(keys)+1), 8+4*(len(keys)+1)+4*len(keys), 8+4*(len(keys)+1)+8*len(keys)
	i := 0
	for l, k := range keys {
		g := groups[k]
		put(first+4*l, i)
		put(keyAt+4*l, len(head)+w.str(k))
		put(lemmaAt+4*l, len(head)+w.str(g.lemma))
		for _, x := range g.xs {
			at := len(head) + len(w.b)
			for _, s := range [...]string{x.Text, x.Original, x.Source, x.URL, x.Sense} {
				w.str(s)
			}
			put(exAt+4*i, at)
			i++
		}
	}
	put(first+4*len(keys), nEx)
	return parse(append(head, w.b...)), nil
}

type writer struct {
	b []byte
}

func (w *writer) str(s string) int {
	at := len(w.b)
	w.b = binary.AppendUvarint(w.b, uint64(len(s)))
	w.b = append(w.b, s...)
	return at
}

func (e *Examples) Bytes() []byte { return e.b }

func (e *Examples) Write(path string) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, e.b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func FromOldBooks(source string) bool {
	return strings.HasPrefix(source, "Elias Lönnrot") || strings.HasPrefix(source, "Raamattu 1776")
}
