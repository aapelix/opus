package browse

import (
	"cmp"
	"encoding/binary"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unsafe"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

type Kind uint8

const (
	Idiom Kind = iota
	Proverb
	Kivi
	Wiktionary
	Parliament
	Law
	Wikipedia
)

const kinds = 7

func (k Kind) String() string {
	return [...]string{"idiom", "proverb", "kivi", "wiktionary", "parliament", "law", "wikipedia"}[k]
}

func kindOf(source string) Kind {
	switch {
	case strings.HasPrefix(source, "Aleksis Kivi"):
		return Kivi
	case corpus.FromOldBooks(source):
		return Proverb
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
	b                                   []byte
	ex                                  *corpus.Examples
	nItems, nOwn, nWords                int
	items, own, words, starts, postings int
	alphabet, length, newest, oldest    int
	kindAt                              [kinds + 1]int
}

const (
	ownBit  = 1 << 27
	kindBit = 28
)

func (b *Browse) u32(at int) int { return int(binary.LittleEndian.Uint32(b.b[at:])) }

func (b *Browse) str(at int) (string, int) {
	n, k := binary.Uvarint(b.b[at:])
	at += k
	s := b.b[at : at+int(n)]
	return unsafe.String(unsafe.SliceData(s), len(s)), at + int(n)
}

func Open(path string, ex *corpus.Examples) (*Browse, error) {
	m, err := dict.Map(path)
	if err != nil {
		return nil, err
	}
	return parse(m, ex), nil
}

func parse(m []byte, ex *corpus.Examples) *Browse {
	b := &Browse{b: m, ex: ex}
	b.nItems, b.nOwn, b.nWords = b.u32(0), b.u32(4), b.u32(8)
	at := 16
	next := func(n int) int { p := at; at += 4 * n; return p }
	b.items = next(b.nItems)
	b.own = next(b.nOwn)
	b.words = next(b.nWords)
	b.starts = next(b.nWords + 1)
	b.postings = next(b.u32(12))
	b.alphabet = next(b.nItems)
	b.length = next(b.nItems)
	b.newest = next(b.nItems)
	b.oldest = next(b.nItems)
	for k := range kinds + 1 {
		b.kindAt[k] = sort.Search(b.nItems, func(i int) bool { return int(b.kind(i)) >= k })
	}
	return b
}

func (b *Browse) Len() int { return b.nItems }

func (b *Browse) kind(i int) Kind { return Kind(b.u32(b.items+4*i) >> kindBit) }

func (b *Browse) item(i int) Found {
	v := b.u32(b.items + 4*i)
	k := v & (ownBit - 1)
	f := Found{Kind: Kind(v >> kindBit)}
	if v&ownBit != 0 {
		at := b.u32(b.own + 4*k)
		f.Text, at = b.str(at)
		f.Gloss, at = b.str(at)
		f.En, at = b.str(at)
		f.Source, at = b.str(at)
		f.Lemma, _ = b.str(at)
		return f
	}
	x := b.ex.Ex(k)
	f.Text, f.Source, f.URL, f.Original, f.Lemma = x.Text, x.Source, x.URL, x.Original, b.ex.LemmaOf(k)
	return f
}

func (b *Browse) word(w int) string {
	s, _ := b.str(b.u32(b.words + 4*w))
	return s
}

func (b *Browse) post(w int, set bitset) {
	from, to := b.u32(b.starts+4*w), b.u32(b.starts+4*(w+1))
	for p := from; p < to; p++ {
		set.add(b.u32(b.postings + 4*p))
	}
}

type bitset []uint64

func newSet(n int) bitset       { return make(bitset, (n+63)/64) }
func (s bitset) add(i int)      { s[i/64] |= 1 << (i % 64) }
func (s bitset) has(i int) bool { return s[i/64]>>(i%64)&1 == 1 }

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

func (b *Browse) findWord(w string) (int, bool) {
	i := sort.Search(b.nWords, func(i int) bool { return b.word(i) >= w })
	return i, i < b.nWords && b.word(i) == w
}

func (b *Browse) matching(terms []term) bitset {
	var all bitset
	for _, t := range terms {
		s := newSet(b.nItems)
		switch t.kind {
		case termWord:
			for _, f := range t.forms {
				if w, ok := b.findWord(f); ok {
					b.post(w, s)
				}
			}
		case termPrefix:
			from, _ := b.findWord(t.text)
			for w := from; w < b.nWords && strings.HasPrefix(b.word(w), t.text); w++ {
				b.post(w, s)
			}
		case termPhrase:
			var words []term
			for _, x := range morph.Tokens(t.text) {
				words = append(words, term{kind: termWord, forms: []string{x}})
			}
			near := b.matching(words)
			if near == nil {
				return nil
			}
			for i := range b.nItems {
				if !near.has(i) {
					continue
				}
				f := b.item(i)
				if strings.Contains(morph.Norm(plain(f.Text)), t.text) || strings.Contains(morph.Norm(f.Gloss), t.text) {
					s.add(i)
				}
			}
		}
		if all == nil {
			all = s
		} else {
			for i := range all {
				all[i] &= s[i]
			}
		}
	}
	return all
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
	for i := range b.nItems {
		if found(i) {
			p.Counts[b.kind(i)]++
		}
	}
	wanted := func(i int) bool { return found(i) && (len(want) == 0 || slices.Contains(want, b.kind(i))) }
	at := func(k int) int { return k }
	switch by {
	case ByAlphabet:
		at = func(k int) int { return b.u32(b.alphabet + 4*k) }
	case ByShortest:
		at = func(k int) int { return b.u32(b.length + 4*k) }
	case ByLongest:
		at = func(k int) int { return b.u32(b.length + 4*(b.nItems-1-k)) }
	case ByNewest:
		at = func(k int) int { return b.u32(b.newest + 4*k) }
	case ByOldest:
		at = func(k int) int { return b.u32(b.oldest + 4*k) }
	}
	p.Items = []Found{}
	for k := 0; k < b.nItems && len(p.Items) < take; k++ {
		i := at(k)
		if !wanted(i) {
			continue
		}
		if skip > 0 {
			skip--
			continue
		}
		f := b.item(i)
		f.Text = mark(plain(f.Text), terms)
		p.Items = append(p.Items, f)
	}
	if len(want) == 0 {
		for _, c := range p.Counts {
			p.Total += c
		}
	} else {
		for _, k := range want {
			p.Total += p.Counts[k]
		}
	}
	return p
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
		kind := kindOf(x.Source)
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
	alpha := make([]string, n)
	length := make([]int, n)
	dates := make([]uint32, n)
	for i := range n {
		text := plain(texts[i])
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

	var pool []byte
	str := func(s string) uint32 {
		at := len(pool)
		pool = binary.AppendUvarint(pool, uint64(len(s)))
		pool = append(pool, s...)
		return uint32(at)
	}
	ownOffs := make([]uint32, len(owns))
	for i, o := range owns {
		ownOffs[i] = str(o.text)
		for _, s := range [...]string{o.gloss, o.en, o.source, o.lemma} {
			str(s)
		}
	}
	wordOffs := make([]uint32, len(keys))
	starts := make([]uint32, 0, len(keys)+1)
	var postings []uint32
	for i, k := range keys {
		wordOffs[i] = str(k)
		starts = append(starts, uint32(len(postings)))
		postings = append(postings, words[k]...)
	}
	starts = append(starts, uint32(len(postings)))
	head := 16 + 4*(n+len(owns)+len(keys)+len(keys)+1+len(postings)+4*n)
	var out []byte
	u := func(v ...uint32) {
		for _, x := range v {
			out = binary.LittleEndian.AppendUint32(out, x)
		}
	}
	out = make([]byte, 0, head+len(pool))
	u(uint32(n), uint32(len(owns)), uint32(len(keys)), uint32(len(postings)))
	u(items...)
	for _, o := range ownOffs {
		u(o + uint32(head))
	}
	for _, o := range wordOffs {
		u(o + uint32(head))
	}
	u(starts...)
	u(postings...)
	u(alphabet...)
	u(byLength...)
	u(newest...)
	u(oldest...)
	return append(out, pool...)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func Write(path string, b []byte) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func FromBytes(b []byte, ex *corpus.Examples) *Browse { return parse(b, ex) }

func (b *Browse) Count(k Kind) int { return b.kindAt[k+1] - b.kindAt[k] }

func (b *Browse) Nth(k Kind, n int) (Found, bool) {
	if n < 0 || n >= b.Count(k) {
		return Found{}, false
	}
	return b.item(b.kindAt[k] + n), true
}
