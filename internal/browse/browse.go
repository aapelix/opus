package browse

import (
	"cmp"
	"encoding/binary"
	"fmt"
	"math/bits"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"sana/internal/blob"
	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

type Kind uint8

const (
	Idiom Kind = iota
	Proverb
	Book
	Wiktionary
	Parliament
	Law
	Wikipedia
)

const kinds = 7

func (k Kind) String() string {
	return [...]string{"idiom", "proverb", "book", "wiktionary", "parliament", "law", "wikipedia"}[k]
}

func kindOf(source, url string) Kind {
	switch {
	case corpus.FromOldBooks(source):
		return Proverb
	case strings.HasPrefix(url, "https://www.gutenberg.org/"):
		return Book
	case strings.HasPrefix(source, "Eduskun"):
		return Parliament
	case strings.HasPrefix(source, "Finlex"):
		return Law
	}
	return Wikipedia
}

type Sort uint8

const (
	BySource Sort = iota
	ByAlphabet
	ByShortest
	ByLongest
	ByNewest
	ByOldest
)

type Found struct {
	Kind     Kind
	Text     string
	Gloss    string
	En       string
	Source   string
	URL      string
	Original string
	Lemma    string
}

type Page struct {
	Items  []Found
	Total  int
	Counts [kinds]int
}

type Browse struct {
	b                        *blob.Blob
	ex                       *corpus.Examples
	nItems, nBuckets, nPairs int
	items, own, postings     int
	alphabet, length         int
	newest, oldest           int
	pairs                    int
	buckets, tops, pairAt    int
	kindAt                   [kinds + 1]int
	sets                     map[string]bitset
	found                    map[int]Found
	walked                   walk
}

type walk struct {
	key string
	is  []int
}

const (
	ownBit    = 1 << 27
	kindBit   = 28
	perBucket = 64
	pairBits  = 16
	pairSize  = 6
	doubted   = 100
	atOnce    = 64
	remember  = 32
	telling   = 12
	keptItems = 256
	chunk     = 4096
)

func Open(path string, ex *corpus.Examples) (*Browse, error) {
	m, err := dict.Map(path)
	if err != nil {
		return nil, err
	}
	return FromBlob(blob.Of(m), ex), nil
}

func Hot(b []byte) int { return blob.Of(b).U32(0) }

func FromBlob(m *blob.Blob, ex *corpus.Examples) *Browse {
	b := &Browse{b: m, ex: ex, sets: map[string]bitset{}, found: map[int]Found{}}
	at := 4
	for _, p := range []*int{
		&b.nItems, &b.nBuckets, &b.nPairs, &b.items, &b.own, &b.postings,
		&b.alphabet, &b.length, &b.newest, &b.oldest, &b.pairs, &b.buckets, &b.tops, &b.pairAt,
	} {
		*p = m.U32(at)
		at += 4
	}
	for k := range b.kindAt {
		b.kindAt[k] = m.U32(at + 4*k)
	}
	return b
}

func (b *Browse) Len() int { return b.nItems }

func (b *Browse) kind(i int) Kind {
	k := 0
	for b.kindAt[k+1] <= i {
		k++
	}
	return Kind(k)
}

func (b *Browse) fetch(is []int) []Found {
	out := make([]Found, len(is))
	if len(b.found) > keptItems {
		clear(b.found)
	}
	for j, i := range is {
		f, ok := b.found[i]
		if !ok {
			b.b.Try(func() {
				f = b.item(i)
				if b.b.IsPaged() {
					for _, s := range [...]*string{&f.Text, &f.Gloss, &f.En, &f.Source, &f.URL, &f.Original, &f.Lemma} {
						*s = strings.Clone(*s)
					}
					b.found[i] = f
				}
			})
			if b.b.Pending() > atOnce {
				break
			}
		}
		out[j] = f
	}
	b.b.Flush()
	return out
}

func (b *Browse) item(i int) Found {
	v := b.b.U32(b.items + 4*i)
	k := v & (ownBit - 1)
	f := Found{Kind: Kind(v >> kindBit)}
	if v&ownBit != 0 {
		at := b.b.U32(b.own + 4*k)
		b.b.Need(func() { b.b.Want(at, b.b.U32(b.own+4*(k+1))-at) })
		f.Text, at = b.b.Str(at)
		f.Gloss, at = b.b.Str(at)
		f.En, at = b.b.Str(at)
		f.Source, at = b.b.Str(at)
		f.Lemma, _ = b.b.Str(at)
		return f
	}
	b.ex.Fetch(k)
	x := b.ex.Ex(k)
	f.Text, f.Source, f.URL, f.Original, f.Lemma = x.Text, x.Source, x.URL, x.Original, b.ex.LemmaOf(k)
	return f
}

func (b *Browse) bucket(i int) (string, int, int) {
	s, _ := b.b.Str(b.b.U32(b.tops + 4*i))
	return s, b.b.U32(b.buckets + 4*i), b.b.U32(b.buckets + 4*(i+1))
}

func (b *Browse) bucketOf(w string) int {
	return sort.Search(b.nBuckets, func(i int) bool {
		s, _, _ := b.bucket(i)
		return s > w
	}) - 1
}

type span struct{ at, n int }

func (b *Browse) words(i int, f func(w string, s span) bool) bool {
	_, at, end := b.bucket(i)
	for at < end {
		var w string
		var s span
		w, at = b.b.Str(at)
		s.at, at = b.b.Uvarint(at)
		s.n, at = b.b.Uvarint(at)
		if !f(w, s) {
			return false
		}
	}
	return true
}

func (b *Browse) exact(forms []string) []span {
	in := make([]int, len(forms))
	for k, f := range forms {
		in[k] = b.bucketOf(f)
	}
	b.b.Need(func() {
		for _, i := range in {
			if i >= 0 {
				_, at, end := b.bucket(i)
				b.b.Want(at, end-at)
			}
		}
	})
	var out []span
	for k, f := range forms {
		if in[k] < 0 {
			continue
		}
		b.words(in[k], func(w string, s span) bool {
			if w == f {
				out = append(out, s)
			}
			return w < f
		})
	}
	return out
}

func (b *Browse) starting(p string) []span {
	var out []span
	first := max(b.bucketOf(p), 0)
	last := first
	for last+1 < b.nBuckets {
		if s, _, _ := b.bucket(last + 1); s > p && !strings.HasPrefix(s, p) {
			break
		}
		last++
	}
	if first >= b.nBuckets {
		return nil
	}
	_, at, _ := b.bucket(first)
	_, _, end := b.bucket(last)
	b.b.Need(func() { b.b.Want(at, end-at) })
	for i := first; i <= last; i++ {
		b.words(i, func(w string, s span) bool {
			if strings.HasPrefix(w, p) {
				out = append(out, s)
			}
			return w < p || strings.HasPrefix(w, p)
		})
	}
	return out
}

func (b *Browse) post(spans []span, set bitset) {
	b.b.Need(func() {
		for _, s := range spans {
			b.b.Want(b.postings+s.at, s.n)
		}
	})
	for _, s := range spans {
		v, i := b.b.At(b.postings+s.at, s.n), 0
		for len(v) > 0 {
			d, n := binary.Uvarint(v)
			i += int(d)
			set.add(i)
			v = v[n:]
		}
	}
}

func pairHash(x, y string) uint32 {
	h := uint32(2166136261)
	for _, s := range [...]string{x, " ", y} {
		for i := range len(s) {
			h = (h ^ uint32(s[i])) * 16777619
		}
	}
	return h ^ h>>15
}

func (b *Browse) pair(x, y string) bitset {
	h := pairHash(x, y)
	k := b.pairAt + 4*int(h>>(32-pairBits))
	from, to := b.b.U32(k), b.b.U32(k+4)
	v := b.b.At(b.pairs+pairSize*from, pairSize*(to-from))
	set := newSet(b.nItems)
	for i := 0; i < len(v); i += pairSize {
		if binary.LittleEndian.Uint16(v[i:]) == uint16(h) {
			set.add(int(binary.LittleEndian.Uint32(v[i+2:])))
		}
	}
	return set
}

type bitset []uint64

func newSet(n int) bitset       { return make(bitset, (n+63)/64) }
func (s bitset) add(i int)      { s[i/64] |= 1 << (i % 64) }
func (s bitset) has(i int) bool { return s[i/64]>>(i%64)&1 == 1 }

func (s bitset) and(o bitset) {
	for i := range s {
		s[i] &= o[i]
	}
}

func (s bitset) list() []int {
	var out []int
	for i, w := range s {
		for ; w != 0; w &= w - 1 {
			out = append(out, 64*i+bits.TrailingZeros64(w))
		}
	}
	return out
}

func plain(s string) string { return strings.ReplaceAll(s, "**", "") }

type termKind uint8

const (
	termWord termKind = iota
	termPrefix
	termPhrase
)

type term struct {
	kind  termKind
	forms []string
	text  string
}

func (t term) matches(w string) bool {
	switch t.kind {
	case termWord:
		_, ok := slices.BinarySearch(t.forms, w)
		return ok
	case termPrefix:
		return strings.HasPrefix(w, t.text)
	}
	return slices.Contains(morph.Tokens(t.text), w)
}

var quotes = strings.NewReplacer("”", "\"", "“", "\"", "»", "\"")

func parseQuery(ix *dict.Index, q string) []term {
	q = morph.TakeRunes(quotes.Replace(q), 200)
	var out []term
	for i, piece := range strings.Split(q, "\"") {
		if i%2 == 1 {
			if len(morph.Tokens(piece)) > 0 {
				out = append(out, term{kind: termPhrase, text: morph.Norm(piece)})
			}
			continue
		}
		for _, w := range strings.Fields(piece) {
			stem := strings.HasSuffix(w, "*")
			for _, t := range morph.Tokens(w) {
				if stem {
					out = append(out, term{kind: termPrefix, text: t})
					continue
				}
				forms := []string{t}
				for _, id := range ix.Lookup(t) {
					if _, fs, ok := ix.Paradigm(id); ok {
						for _, f := range fs {
							forms = append(forms, morph.Norm(f.Text))
						}
					}
				}
				slices.Sort(forms)
				out = append(out, term{kind: termWord, forms: slices.Compact(forms)})
			}
		}
	}
	return out[:min(len(out), 8)]
}

func mark(text string, terms []term) string {
	var out strings.Builder
	part := func(c rune) bool { return morph.IsAlpha(c) || c == '-' }
	rest := text
	for {
		a := strings.IndexFunc(rest, part)
		if a < 0 {
			break
		}
		b := len(rest)
		if n := strings.IndexFunc(rest[a:], func(c rune) bool { return !part(c) }); n >= 0 {
			b = a + n
		}
		out.WriteString(rest[:a])
		w := rest[a:b]
		hit := slices.ContainsFunc(morph.Tokens(w), func(t string) bool {
			return slices.ContainsFunc(terms, func(q term) bool { return q.matches(t) })
		})
		if hit {
			out.WriteString("**" + w + "**")
		} else {
			out.WriteString(w)
		}
		rest = rest[b:]
	}
	out.WriteString(rest)
	return out.String()
}

func (b *Browse) phrase(text string) bitset {
	tokens := morph.Tokens(text)
	var parts []part
	first := tokens[:min(len(tokens), telling)]
	paired := make([]bool, len(first)+1)
	for i := 1; i < len(first); i++ {
		if strings.Contains(text, first[i-1]+" "+first[i]) {
			paired[i-1], paired[i] = true, true
			parts = append(parts, part{"+" + first[i-1] + " " + first[i], func() bitset { return b.pair(first[i-1], first[i]) }})
		}
	}
	for i, t := range first {
		if !paired[i] {
			parts = append(parts, b.word([]string{t}))
		}
	}
	set := b.all(parts)
	found := set.list()
	if len(found) > doubted || len(tokens) <= 2 && text == strings.Join(tokens, " ") {
		return set
	}
	out := newSet(b.nItems)
	for j, f := range b.fetch(found) {
		i := found[j]
		if strings.Contains(morph.Norm(plain(f.Text)), text) || strings.Contains(morph.Norm(f.Gloss), text) {
			out.add(i)
		}
	}
	return out
}

type part struct {
	key  string
	find func() bitset
}

func (b *Browse) once(p part) bitset {
	if !b.b.IsPaged() {
		return p.find()
	}
	s, ok := b.sets[p.key]
	if !ok {
		s = p.find()
		if len(b.sets) >= remember {
			clear(b.sets)
		}
		b.sets[p.key] = s
	}
	return s
}

func (b *Browse) all(parts []part) bitset {
	var all bitset
	for _, p := range parts {
		b.b.Try(func() {
			if s := b.once(p); all == nil {
				all = slices.Clone(s)
			} else {
				all.and(s)
			}
		})
		if b.b.Pending() > atOnce {
			break
		}
	}
	b.b.Flush()
	return all
}

func (b *Browse) matching(terms []term) bitset {
	var parts []part
	for _, t := range terms {
		switch t.kind {
		case termWord:
			parts = append(parts, b.word(t.forms))
		case termPrefix:
			parts = append(parts, part{t.text + "*", func() bitset {
				s := newSet(b.nItems)
				b.post(b.starting(t.text), s)
				return s
			}})
		case termPhrase:
			parts = append(parts, part{`"` + t.text, func() bitset { return b.phrase(t.text) }})
		}
	}
	return b.all(parts)
}

func (b *Browse) word(forms []string) part {
	return part{strings.Join(forms, " "), func() bitset {
		s := newSet(b.nItems)
		b.post(b.exact(forms), s)
		return s
	}}
}

func (b *Browse) Page(ix *dict.Index, q string, want []Kind, by Sort, skip, take int) Page {
	terms := parseQuery(ix, q)
	var set bitset
	if len(terms) == 0 && strings.TrimSpace(q) != "" {
		set = newSet(b.nItems)
	} else {
		set = b.matching(terms)
	}
	found := func(i int) bool { return set == nil || set.has(i) }
	var p Page
	if set == nil {
		for k := range p.Counts {
			p.Counts[k] = b.Count(Kind(k))
		}
	} else {
		for _, i := range set.list() {
			p.Counts[b.kind(i)]++
		}
	}
	wants := func(k Kind) bool { return len(want) == 0 || slices.Contains(want, k) }
	for k, c := range p.Counts {
		if wants(Kind(k)) {
			p.Total += c
		}
	}
	order, down := 0, by == ByLongest
	switch by {
	case ByAlphabet:
		order = b.alphabet
	case ByShortest, ByLongest:
		order = b.length
	case ByNewest:
		order = b.newest
	case ByOldest:
		order = b.oldest
	}
	key := fmt.Sprintf("%v %d %d %d %s", want, by, skip, take, q)
	is := b.walked.is
	if !b.b.IsPaged() || b.walked.key != key {
		is = b.walk(order, down, skip, min(take, p.Total-skip), func(i int) bool { return found(i) && wants(b.kind(i)) })
		if b.b.IsPaged() {
			b.walked = walk{key, is}
		}
	}
	p.Items = b.fetch(is)
	for i := range p.Items {
		p.Items[i].Text = mark(plain(p.Items[i].Text), terms)
	}
	return p
}

func (b *Browse) walk(order int, down bool, skip, take int, good func(i int) bool) (is []int) {
	for k, step := 0, blob.Block/4; k < b.nItems && len(is) < take; step *= 2 {
		n := min(step, b.nItems-k)
		from := k
		if down {
			from = b.nItems - k - n
		}
		if order != 0 {
			b.b.Need(func() { b.b.Want(order+4*from, 4*n) })
		}
		var v []byte
		for end := k + n; k < end && len(is) < take; k++ {
			i := k
			if order != 0 {
				j := (k - end + n) % chunk
				size := min(chunk, end-k+j)
				if j == 0 {
					at := k
					if down {
						at = b.nItems - k - size
					}
					v = b.b.At(order+4*at, 4*size)
				}
				if down {
					j = size - 1 - j
				}
				i = int(binary.LittleEndian.Uint32(v[4*j:]))
			}
			if !good(i) {
				continue
			}
			if skip > 0 {
				skip--
				continue
			}
			is = append(is, i)
		}
	}
	return is
}

func date(source string) int {
	for _, w := range strings.FieldsFunc(source, func(r rune) bool { return strings.ContainsRune(" (),", r) }) {
		p := strings.Split(w, ".")
		if len(p) < 3 {
			continue
		}
		d, e1 := parseUint(p[0])
		m, e2 := parseUint(p[1])
		y, e3 := parseUint(p[2])
		if e1 && e2 && e3 && d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1500 && y <= 2100 {
			return y*10000 + m*100 + d
		}
	}
	ws := strings.FieldsFunc(source, func(r rune) bool { return r < '0' || r > '9' })
	for i := len(ws) - 1; i >= 0; i-- {
		if len(ws[i]) != 4 {
			continue
		}
		if y, ok := parseUint(ws[i]); ok && y >= 1500 && y <= 2100 {
			return y * 10000
		}
	}
	return 0
}

func parseUint(s string) (int, bool) {
	n, err := strconv.ParseUint(strings.TrimPrefix(s, "+"), 10, 32)
	return int(n), err == nil
}

func collate(s string) string {
	var out []rune
	started := false
	n := 0
	for _, c := range s {
		if !started {
			if !(morph.IsAlpha(c) || unicode.IsNumber(c)) {
				continue
			}
			started = true
		}
		if n == 40 {
			break
		}
		n++
		for _, l := range strings.ToLower(string(c)) {
			switch l {
			case 'å':
				l = '{'
			case 'ä':
				l = '|'
			case 'ö':
				l = '}'
			}
			out = append(out, l)
		}
	}
	return string(out)
}

type own struct {
	text, gloss, en, source, lemma string
}

type at struct {
	own bool
	i   int
}

func Build(ix *dict.Index, ss *senses.Senses, ex *corpus.Examples) []byte {
	var byKind [kinds][]at
	var owns []own
	idioms := map[string]int{}
	seen := map[string]struct{}{}
	fresh := func(text string) bool {
		k := morph.Norm(text)
		if _, ok := seen[k]; ok {
			return false
		}
		seen[k] = struct{}{}
		return true
	}
	for id := range ix.Len() {
		wikt := ss.Get(id)
		if len(wikt) == 0 {
			continue
		}
		r, _ := ix.Rec(uint32(id))
		lemma := r.Lemma
		example := func(text, source string) {
			text = plain(text)
			if fresh(text) {
				byKind[Wiktionary] = append(byKind[Wiktionary], at{true, len(owns)})
				owns = append(owns, own{text: text, source: source, lemma: lemma})
			}
		}
		for _, w := range wikt {
			for _, s := range w.Senses {
				for _, x := range s.Examples {
					example(x.Text, x.Source)
				}
			}
			for _, i := range w.Idioms {
				for _, x := range i.Examples {
					example(x.Text, deref(x.Source))
				}
			}
			for _, x := range w.Quotes {
				example(x.Text, deref(x.Source))
			}
		}
		for _, w := range wikt {
			for _, i := range w.Idioms {
				k := morph.Norm(i.Phrase)
				a, ok := idioms[k]
				if !ok {
					kind := Idiom
					if i.Proverb {
						kind = Proverb
					}
					byKind[kind] = append(byKind[kind], at{true, len(owns)})
					src := ""
					if i.Source != nil {
						src = "Englanninkielinen Wikisanakirja"
					}
					owns = append(owns, own{text: i.Phrase, en: i.En, source: src, lemma: lemma})
					a = len(owns) - 1
					idioms[k] = a
				}
				if owns[a].gloss == "" {
					owns[a].gloss = i.Gloss
				}
			}
		}
	}
	said := map[string]bool{}
	for p := range idioms {
		said[strings.Join(morph.Tokens(p), "\x00")] = true
	}
	for i := range ex.Len() {
		x := ex.Ex(i)
		kind := kindOf(x.Source, x.URL)
		if kind == Proverb && said[strings.Join(morph.Tokens(plain(x.Text)), "\x00")] {
			continue
		}
		if fresh(plain(x.Text)) {
			byKind[kind] = append(byKind[kind], at{false, i})
		}
	}
	var items []uint32
	var texts, glosses, sources []string
	for k, ats := range byKind {
		for _, a := range ats {
			v := uint32(k) << kindBit
			if a.own {
				v |= ownBit
				o := owns[a.i]
				texts, glosses, sources = append(texts, o.text), append(glosses, o.gloss), append(sources, o.source)
			} else {
				x := ex.Ex(a.i)
				texts, glosses, sources = append(texts, x.Text), append(glosses, ""), append(sources, x.Source)
			}
			items = append(items, v|uint32(a.i))
		}
	}
	n := len(items)
	words := map[string][]uint32{}
	var pairs []uint64
	alpha := make([]string, n)
	length := make([]int, n)
	dates := make([]uint32, n)
	for i := range n {
		text := plain(texts[i])
		for _, s := range [...]string{text, glosses[i]} {
			norm, ts := morph.Norm(s), morph.Tokens(s)
			for j := 1; j < len(ts); j++ {
				if strings.Contains(norm, ts[j-1]+" "+ts[j]) {
					pairs = append(pairs, uint64(pairHash(ts[j-1], ts[j]))<<32|uint64(i))
				}
			}
		}
		for _, t := range append(morph.Tokens(text), morph.Tokens(glosses[i])...) {
			v := words[t]
			if len(v) == 0 || v[len(v)-1] != uint32(i) {
				words[t] = append(v, uint32(i))
			}
		}
		alpha[i] = collate(text)
		length[i] = morph.Runes(text)
		if Kind(items[i]>>kindBit) != Wikipedia {
			dates[i] = uint32(date(sources[i]))
		}
	}
	keys := make([]string, 0, len(words))
	for k := range words {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	order := func(less func(x, y int) int) []uint32 {
		o := make([]uint32, n)
		for i := range o {
			o[i] = uint32(i)
		}
		slices.SortStableFunc(o, func(x, y uint32) int { return less(int(x), int(y)) })
		return o
	}
	alphabet := order(func(x, y int) int { return strings.Compare(alpha[x], alpha[y]) })
	byLength := order(func(x, y int) int { return cmp.Compare(length[x], length[y]) })
	newest := order(func(x, y int) int { return cmp.Compare(dates[y], dates[x]) })
	oldest := order(func(x, y int) int { return cmp.Compare(dates[x]-1, dates[y]-1) })

	count := func(v []string) int { return (len(v) + perBucket - 1) / perBucket }
	nBuckets := count(keys)
	var w blob.Writer
	head := w.Reserve(15 + kinds + 1)
	buckets, tops, pairAt := w.Reserve(nBuckets+1), w.Reserve(nBuckets), w.Reserve(1<<pairBits+1)
	for i := range nBuckets {
		w.Put(tops+4*i, w.Str(keys[i*perBucket]))
	}
	hot := len(w.B)
	itemsAt := len(w.B)
	for _, v := range items {
		w.U32(int(v))
	}
	orders := [4]int{}
	for i, o := range [...][]uint32{alphabet, byLength, newest, oldest} {
		orders[i] = len(w.B)
		for _, v := range o {
			w.U32(int(v))
		}
	}
	ownAt := w.Reserve(len(owns) + 1)
	for i, o := range owns {
		w.Put(ownAt+4*i, len(w.B))
		for _, s := range [...]string{o.text, o.gloss, o.en, o.source, o.lemma} {
			w.Str(s)
		}
	}
	w.Put(ownAt+4*len(owns), len(w.B))
	var posts blob.Writer
	for i, k := range keys {
		if i%perBucket == 0 {
			w.Put(buckets+4*(i/perBucket), len(w.B))
		}
		w.Str(k)
		at, last := len(posts.B), uint32(0)
		for _, v := range words[k] {
			posts.Uvarint(int(v - last))
			last = v
		}
		w.Uvarint(at)
		w.Uvarint(len(posts.B) - at)
	}
	w.Put(buckets+4*nBuckets, len(w.B))
	postings := len(w.B)
	w.B = append(w.B, posts.B...)
	slices.Sort(pairs)
	pairs = slices.Compact(pairs)
	pairsAt := len(w.B)
	next := 0
	for i, v := range pairs {
		for ; next <= int(v>>(64-pairBits)); next++ {
			w.Put(pairAt+4*next, i)
		}
		w.B = binary.LittleEndian.AppendUint16(w.B, uint16(v>>32))
		w.B = binary.LittleEndian.AppendUint32(w.B, uint32(v))
	}
	for ; next <= 1<<pairBits; next++ {
		w.Put(pairAt+4*next, len(pairs))
	}
	for i, v := range [...]int{
		hot, n, nBuckets, len(pairs), itemsAt, ownAt, postings,
		orders[0], orders[1], orders[2], orders[3], pairsAt, buckets, tops, pairAt,
	} {
		w.Put(head+4*i, v)
	}
	first := 0
	for k := range kinds + 1 {
		w.Put(head+4*(15+k), first)
		if k < kinds {
			first += len(byKind[k])
		}
	}
	return w.B
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func (b *Browse) Count(k Kind) int { return b.kindAt[k+1] - b.kindAt[k] }

func (b *Browse) Nth(k Kind, n int) (Found, bool) {
	if n < 0 || n >= b.Count(k) {
		return Found{}, false
	}
	return b.fetch([]int{b.kindAt[k] + n})[0], true
}
