package dict

import (
	"cmp"
	"encoding/binary"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"unicode/utf8"
	"unsafe"

	"github.com/blevesearch/vellum"
	"github.com/blevesearch/vellum/levenshtein"

	"sana/internal/morph"
)

type Index struct {
	forms, lemmas     *vellum.FST
	postings, entries []byte
	n                 int
	Tables            *morph.Tables
}

type Rec struct {
	Lemma   string
	Pos     uint16
	Homonym uint8
	Cut     int
	Specs   [3]morph.Spec
	Front   morph.Spec
	Labels  uint8
	Source  uint8
}

type Hit struct {
	ID    uint32
	Lemma string
	Form  string
}

func Map(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil, err
	}
	if st.Size() == 0 {
		return []byte{}, nil
	}
	return syscall.Mmap(int(f.Fd()), 0, int(st.Size()), syscall.PROT_READ, syscall.MAP_SHARED)
}

func Open(dir string) (*Index, error) {
	ix := &Index{Tables: morph.NewTables()}
	var err error
	if ix.entries, err = Map(filepath.Join(dir, "entries.bin")); err != nil {
		return nil, err
	}
	if ix.postings, err = Map(filepath.Join(dir, "postings.bin")); err != nil {
		return nil, err
	}
	for _, f := range []struct {
		name string
		to   **vellum.FST
	}{{"forms.fst", &ix.forms}, {"lemmas.fst", &ix.lemmas}} {
		b, err := Map(filepath.Join(dir, f.name))
		if err != nil {
			return nil, err
		}
		if *f.to, err = vellum.Load(b); err != nil {
			return nil, err
		}
	}
	ix.n = int(binary.LittleEndian.Uint32(ix.entries))
	return ix, nil
}

func (ix *Index) Len() int { return ix.n }

func u16(b []byte, at int) int { return int(binary.LittleEndian.Uint16(b[at:])) }
func u32(b []byte, at int) int { return int(binary.LittleEndian.Uint32(b[at:])) }

func (ix *Index) Rec(id uint32) (Rec, bool) {
	if int(id) >= ix.n {
		return Rec{}, false
	}
	b := ix.entries
	p := 4 + ix.n*4 + u32(b, 4+int(id)*4)
	n := u16(b, p)
	lb := b[p+2 : p+2+n]
	if !utf8.Valid(lb) {
		return Rec{}, false
	}
	p += 2 + n
	r := Rec{
		Lemma:   unsafe.String(unsafe.SliceData(lb), len(lb)),
		Pos:     uint16(u16(b, p)),
		Homonym: b[p+2],
		Cut:     int(b[p+3]),
	}
	for k := range 3 {
		q := p + 4 + k*3
		r.Specs[k] = morph.Spec{TN: b[q], AV: b[q+1], Flags: b[q+2]}
	}
	q := p + 13
	r.Front = morph.Spec{TN: b[q], AV: b[q+1], Flags: b[q+2]}
	r.Labels, r.Source = b[q+3], b[q+4]
	return r, true
}

func (ix *Index) ids(v uint64) []uint32 {
	if v&1 == 1 {
		return []uint32{uint32(v >> 1)}
	}
	p := int(v >> 1)
	out := make([]uint32, ix.postings[p])
	for i := range out {
		out[i] = uint32(u32(ix.postings, p+1+i*4))
	}
	return out
}

func (ix *Index) pushHits(form string, v uint64, out []Hit) []Hit {
	for _, id := range ix.ids(v) {
		if slices.ContainsFunc(out, func(h Hit) bool { return h.ID == id }) {
			continue
		}
		r, ok := ix.Rec(id)
		if !ok || slices.ContainsFunc(out, func(h Hit) bool { return h.Lemma == r.Lemma }) {
			continue
		}
		f := form
		if morph.Norm(r.Lemma) == form {
			f = r.Lemma
		}
		out = append(out, Hit{id, r.Lemma, f})
	}
	return out
}

func get(f *vellum.FST, key string) (uint64, bool) {
	v, ok, err := f.Get([]byte(key))
	return v, ok && err == nil
}

func prefixEnd(p []byte) []byte {
	end := slices.Clone(p)
	for i := len(end) - 1; i >= 0; i-- {
		if end[i] < 0xff {
			end[i]++
			return end[:i+1]
		}
	}
	return nil
}

func each(it *vellum.FSTIterator, err error, f func(k []byte, v uint64) bool) {
	for err == nil {
		k, v := it.Current()
		if !f(k, v) {
			return
		}
		err = it.Next()
	}
}

func prefix(f *vellum.FST, key string, fn func(k []byte, v uint64) bool) {
	p := []byte(key)
	it, err := f.Iterator(p, prefixEnd(p))
	each(it, err, fn)
}

func (ix *Index) Exact(q string) []Hit {
	key := morph.Norm(q)
	var hits []Hit
	if v, ok := get(ix.forms, key); ok {
		hits = ix.pushHits(key, v, hits)
		slices.SortStableFunc(hits, func(a, b Hit) int {
			return cmp.Compare(b2i(morph.Norm(a.Lemma) != key), b2i(morph.Norm(b.Lemma) != key))
		})
		return hits
	}
	for _, a := range ix.Analyse(key) {
		r, ok := ix.Rec(a.ID)
		if ok && !slices.ContainsFunc(hits, func(h Hit) bool { return h.Lemma == r.Lemma }) {
			hits = append(hits, Hit{a.ID, r.Lemma, key})
		}
	}
	return hits
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

var lev = sync.OnceValue(func() [3]*levenshtein.LevenshteinAutomatonBuilder {
	var out [3]*levenshtein.LevenshteinAutomatonBuilder
	for d := 1; d <= 2; d++ {
		out[d], _ = levenshtein.NewLevenshteinAutomatonBuilder(uint8(d), false)
	}
	return out
})

func distance(a, b string) int {
	br := []rune(b)
	row := make([]int, len(br)+1)
	for i := range row {
		row[i] = i
	}
	i := 0
	for _, x := range a {
		diagonal := row[0]
		row[0] = i + 1
		for j, y := range br {
			change := diagonal + b2i(x != y)
			diagonal = row[j+1]
			row[j+1] = min(change, diagonal+1, row[j]+1)
		}
		i++
	}
	return row[len(br)]
}

const (
	NoteFuzzy = "Meinaakko tätä?"
	NoteNone  = "Ei tuloksia."
)

func (ix *Index) Search(q string) ([]Hit, string) {
	key := morph.Norm(q)
	if key == "" {
		return nil, ""
	}
	hits := ix.Exact(key)
	prefix(ix.forms, key, func(k []byte, v uint64) bool {
		if len(hits) >= 20 {
			return false
		}
		hits = ix.pushHits(string(k), v, hits)
		return true
	})
	if len(hits) > 0 {
		for i := range hits {
			if strings.HasPrefix(morph.Norm(hits[i].Lemma), key) {
				hits[i].Form = hits[i].Lemma
			}
		}
		return hits, ""
	}
	chars := morph.Runes(key)
	if chars < 3 {
		return hits, NoteNone
	}
	d := 1
	if chars >= 6 {
		d = 2
	}
	if dfa, err := lev()[d].BuildDfa(key, uint8(d)); err == nil {
		type cand struct {
			d         int
			inflected bool
			form      string
			v         uint64
		}
		var found []cand
		it, err := ix.forms.Search(dfa, nil, nil)
		each(it, err, func(k []byte, v uint64) bool {
			form := string(k)
			_, lemma := get(ix.lemmas, string(k))
			found = append(found, cand{distance(key, form), !lemma, form, v})
			return true
		})
		slices.SortFunc(found, func(a, b cand) int {
			return cmp.Or(cmp.Compare(a.d, b.d), cmp.Compare(b2i(a.inflected), b2i(b.inflected)),
				strings.Compare(a.form, b.form), cmp.Compare(a.v, b.v))
		})
		for _, c := range found {
			if len(hits) >= 20 {
				break
			}
			hits = ix.pushHits(c.form, c.v, hits)
		}
		hits = hits[:min(len(hits), 20)]
	}
	if len(hits) > 0 {
		return hits, NoteFuzzy
	}
	return hits, NoteNone
}

func (ix *Index) Paradigm(id uint32) (Rec, morph.Out, bool) {
	r, ok := ix.Rec(id)
	if !ok {
		return r, nil, false
	}
	return r, EntryForms(ix.Tables, r.Lemma, r.Cut, r.Specs, r.Front), true
}

func (ix *Index) Suggest(q string, n int) []string {
	key := morph.Norm(q)
	if morph.Runes(key) < 2 {
		return nil
	}
	type cand struct {
		n int
		k string
		v uint64
	}
	var found []cand
	prefix(ix.lemmas, key, func(k []byte, v uint64) bool {
		s := string(k)
		found = append(found, cand{morph.Runes(s), s, v})
		return len(found) < 5000
	})
	slices.SortFunc(found, func(a, b cand) int {
		return cmp.Or(cmp.Compare(a.n, b.n), strings.Compare(a.k, b.k), cmp.Compare(a.v, b.v))
	})
	var out []string
	for _, c := range found[:min(n, len(found))] {
		if r, ok := ix.Rec(uint32(c.v)); ok {
			out = append(out, r.Lemma)
		}
	}
	return out
}

func (ix *Index) ByLemma(lemma string) []uint32 {
	key := morph.Norm(lemma)
	first, ok := get(ix.lemmas, key)
	if !ok {
		return nil
	}
	ids := []uint32{uint32(first)}
	for {
		r, ok := ix.Rec(ids[len(ids)-1] + 1)
		if !ok || morph.Norm(r.Lemma) != key {
			return ids
		}
		ids = append(ids, ids[len(ids)-1]+1)
	}
}

func (ix *Index) Lookup(form string) []uint32 {
	key := morph.Norm(form)
	rank := func(id uint32) int {
		r, ok := ix.Rec(id)
		switch {
		case !ok:
			return -1
		case r.Source == morph.Kotus:
			return 0
		case r.Source == morph.Wikt:
			return 1
		case morph.Norm(r.Lemma) == key:
			return 2
		}
		return -1
	}
	all := ix.LookupAll(form)
	ranks := make([]int, len(all))
	best := -1
	for i, id := range all {
		ranks[i] = rank(id)
		if ranks[i] >= 0 && (best < 0 || ranks[i] < best) {
			best = ranks[i]
		}
	}
	var out []uint32
	for i, id := range all {
		if best >= 0 && ranks[i] == best {
			out = append(out, id)
		}
	}
	return out
}

func (ix *Index) LookupAll(form string) []uint32 {
	if v, ok := get(ix.forms, morph.Norm(form)); ok {
		return ix.ids(v)
	}
	return nil
}

func (ix *Index) IsExtra(id uint32) bool {
	r, ok := ix.Rec(id)
	return ok && r.Source != 0
}

func (ix *Index) SplitCompound(word string) []string {
	const mod, head = 4, 4
	w := morph.Norm(word)
	if w == "" || len(ix.Lookup(w)) > 0 {
		return nil
	}
	if i := strings.LastIndexByte(w, '-'); i >= 0 {
		last := w[i+1:]
		if morph.Runes(last) < head {
			return nil
		}
		if len(ix.Lookup(last)) == 0 {
			return ix.SplitCompound(last)
		}
		return []string{last}
	}
	c := []rune(w)
	n := len(c)
	if n < mod+head {
		return nil
	}
	memo := map[[2]int]bool{}
	known := func(i, j int) bool {
		k := [2]int{i, j}
		v, ok := memo[k]
		if !ok {
			v = len(ix.Lookup(string(c[i:j]))) > 0
			memo[k] = v
		}
		return v
	}
	type step struct{ parts, from int }
	pre := make([]*step, n+1)
	pre[0] = &step{}
	for i := mod; i <= n; i++ {
		for k := 0; k <= i-mod; k++ {
			if pre[k] == nil {
				continue
			}
			p := pre[k].parts
			if known(k, i) && (pre[i] == nil || p+1 < pre[i].parts) {
				pre[i] = &step{p + 1, k}
			}
		}
	}
	var best *step
	for j := mod; j <= n-head; j++ {
		if pre[j] == nil {
			continue
		}
		p := pre[j].parts
		if known(j, n) && (best == nil || p+1 < best.parts) {
			best = &step{p + 1, j}
		}
	}
	if best == nil {
		return nil
	}
	parts := []string{string(c[best.from:])}
	for i := best.from; i > 0; {
		if pre[i] == nil {
			return nil
		}
		k := pre[i].from
		parts = append(parts, string(c[k:i]))
		i = k
	}
	slices.Reverse(parts)
	return parts
}
