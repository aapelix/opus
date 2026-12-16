package etym

import (
	"bufio"
	"cmp"
	"encoding/binary"
	"encoding/json/v2"
	"os"
	"slices"
	"sort"
	"unsafe"

	"sana/internal/dict"
	"sana/internal/morph"
)

type Span struct {
	K     string `json:"k"`
	T     string `json:"t"`
	Title string `json:"title,omitempty"`
}

type Word struct {
	W string `json:"w"`
	G string `json:"g"`
}

type Cognate struct {
	Lang  string `json:"lang"`
	Full  string `json:"full"`
	Words []Word `json:"words"`
	Doubt bool   `json:"doubt"`
}

type Derived struct {
	Word  string `json:"word"`
	First []Span `json:"first"`
	Note  []Span `json:"note"`
	Since string `json:"since,omitempty"`
}

type Note struct {
	Text   []Span `json:"text"`
	Source string `json:"source"`
}

type Article struct {
	Book    string    `json:"book"`
	Head    string    `json:"head"`
	Hom     int       `json:"hom"`
	URL     string    `json:"url"`
	Kind    string    `json:"kind"`
	Doubt   bool      `json:"doubt"`
	Depth   int       `json:"depth"`
	Chain   []Cognate `json:"chain"`
	Story   [][]Span  `json:"story"`
	First   []Span    `json:"first"`
	Since   string    `json:"since"`
	Spread  []Span    `json:"spread"`
	Derived []Derived `json:"derived"`
	Near    []Cognate `json:"near"`
	Far     []Cognate `json:"far"`
	Notes   []Note    `json:"notes"`
	Credit  string    `json:"credit,omitempty"`
}

type Origin struct {
	Via     string  `json:"via"`
	Gloss   string  `json:"gloss"`
	Article Article `json:"article"`
}

type Etym struct {
	b            []byte
	nKeys, nArts int
}

func (e *Etym) u32(at int) int { return int(binary.LittleEndian.Uint32(e.b[at:])) }

func (e *Etym) uv(at int) (int, int) {
	n, k := binary.Uvarint(e.b[at:])
	return int(n), at + k
}

func (e *Etym) str(at int) (string, int) {
	n, at := e.uv(at)
	s := e.b[at : at+n]
	return unsafe.String(unsafe.SliceData(s), len(s)), at + n
}

func parse(b []byte) *Etym {
	if len(b) < 8 {
		return &Etym{}
	}
	e := &Etym{b: b}
	e.nKeys, e.nArts = e.u32(0), e.u32(4)
	return e
}

func Open(path string) (*Etym, error) {
	b, err := dict.Map(path)
	if err != nil {
		return nil, err
	}
	return parse(b), nil
}

func (e *Etym) key(i int) string {
	s, _ := e.str(e.u32(8 + 4*i))
	return s
}

func (e *Etym) article(i int) (Article, bool) {
	at := 8 + 4*e.nKeys + 4*i
	var a Article
	if json.Unmarshal(e.b[e.u32(at):e.u32(at+4)], &a) != nil {
		return a, false
	}
	return a, true
}

func (e *Etym) Get(lemma string) []Origin {
	out := []Origin{}
	k := morph.Norm(lemma)
	i := sort.Search(e.nKeys, func(i int) bool { return e.key(i) >= k })
	if i == e.nKeys || e.key(i) != k {
		return out
	}
	_, at := e.str(e.u32(8 + 4*i))
	n, at := e.uv(at)
	for range n {
		var art int
		var gloss string
		art, at = e.uv(at)
		gloss, at = e.str(at)
		a, ok := e.article(art)
		if !ok {
			continue
		}
		o := Origin{Gloss: gloss, Article: a}
		if morph.Norm(a.Head) != k {
			o.Via = a.Head
		}
		out = append(out, o)
	}
	return out
}

type line struct {
	Article `json:",inline"`
	Words   []struct {
		Word  string `json:"word"`
		Gloss string `json:"gloss"`
	} `json:"words"`
}

var bookRank = map[string]int{"SSA": 0, "SSES": 1, "KS": 2}

func Build(src, path string) (int, int, error) {
	f, err := os.Open(src)
	if err != nil {
		return 0, 0, err
	}
	defer f.Close()
	type ref struct {
		art   int
		gloss string
		rank  int
	}
	var arts [][]byte
	keys := map[string][]ref{}
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<26)
	for sc.Scan() {
		var l line
		if err := json.Unmarshal(sc.Bytes(), &l); err != nil {
			return 0, 0, err
		}
		b, err := json.Marshal(l.Article)
		if err != nil {
			return 0, 0, err
		}
		head := morph.Norm(l.Head)
		for _, w := range l.Words {
			k := morph.Norm(w.Word)
			rank := bookRank[l.Book]
			if k != head {
				rank += 10
			}
			if !slices.ContainsFunc(keys[k], func(r ref) bool { return r.art == len(arts) }) {
				keys[k] = append(keys[k], ref{len(arts), w.Gloss, rank})
			}
		}
		arts = append(arts, b)
	}
	if err := sc.Err(); err != nil {
		return 0, 0, err
	}
	sorted := make([]string, 0, len(keys))
	for k := range keys {
		sorted = append(sorted, k)
	}
	slices.Sort(sorted)
	head := make([]byte, 8+4*len(sorted)+4*(len(arts)+1))
	put := func(at, v int) { binary.LittleEndian.PutUint32(head[at:], uint32(v)) }
	put(0, len(sorted))
	put(4, len(arts))
	var body []byte
	str := func(s string) {
		body = binary.AppendUvarint(body, uint64(len(s)))
		body = append(body, s...)
	}
	for i, k := range sorted {
		refs := keys[k]
		slices.SortStableFunc(refs, func(a, b ref) int { return cmp.Compare(a.rank, b.rank) })
		put(8+4*i, len(head)+len(body))
		str(k)
		body = binary.AppendUvarint(body, uint64(len(refs)))
		for _, r := range refs {
			body = binary.AppendUvarint(body, uint64(r.art))
			str(r.gloss)
		}
	}
	for i, a := range arts {
		put(8+4*len(sorted)+4*i, len(head)+len(body))
		body = append(body, a...)
	}
	put(8+4*len(sorted)+4*len(arts), len(head)+len(body))
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, append(head, body...), 0o644); err != nil {
		return 0, 0, err
	}
	return len(arts), len(sorted), os.Rename(tmp, path)
}
