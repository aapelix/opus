// Package stats counts letters, words and sentences in the dictionary and in
// the example sentences.
package stats

import (
	"cmp"
	"encoding/json/v2"
	"hash/maphash"
	"os"
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/blob"
	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

const (
	Alphabet  = "abcdefghijklmnopqrstuvwxyzåäö"
	Vowels    = "aeiouyäöå"
	longWord  = 20
	longWord2 = 25
	longLine  = 40
	top       = 20
)

type Count struct {
	K string `json:"k"`
	N int    `json:"n"`
}

type Source struct {
	Name      string `json:"name"`
	Sentences int    `json:"sentences"`
	Words     int    `json:"words"`
	Chars     int    `json:"chars"`
}

type Record struct {
	Name string `json:"name"`
	Word string `json:"word"`
	N    int    `json:"n"`
	Unit string `json:"unit"`
}

// Stats holds what Build counts. Sentences are the examples, each once;
// lemmas are the dictionary's words of today's Finnish. The last bucket of
// each length histogram holds the longer ones too.
type Stats struct {
	Sentences  int `json:"sentences"`
	Words      int `json:"words"`
	Chars      int `json:"chars"`
	Lemmas     int `json:"lemmas"`
	LemmaChars int `json:"lemmaChars"`

	Letter []Count `json:"letter"`
	Double []Count `json:"double"`
	Pair   []Count `json:"pair"`
	Word   []Count `json:"word"`
	First  []Count `json:"first"`
	End    []Count `json:"end"`
	Start  []Count `json:"start"`

	WordLen     []int `json:"wordLen"`
	LemmaLen    []int `json:"lemmaLen"`
	SentenceLen []int `json:"sentenceLen"`

	Harmony [4]int   `json:"harmony"`
	Sources []Source `json:"sources"`
	Records []Record `json:"records"`
}

var sourceNames = []string{"Seitsemän veljestä", "Sananlaskut", "Eduskunta", "Finlex", "Wikipedia"}

func sourceOf(s string) int {
	switch {
	case strings.HasPrefix(s, "Aleksis Kivi"):
		return 0
	case corpus.FromOldBooks(s):
		return 1
	case strings.HasPrefix(s, "Eduskun"):
		return 2
	case strings.HasPrefix(s, "Finlex"):
		return 3
	}
	return 4
}

func vowel(r rune) bool  { return strings.ContainsRune(Vowels, r) }
func letter(r rune) bool { return strings.ContainsRune(Alphabet, r) }

func words(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !morph.IsAlpha(r) && r != '-' })
}

func bucket(h []int, n int) { h[min(n, len(h)-1)]++ }

func ranked(m map[string]int, n int) []Count {
	out := make([]Count, 0, len(m))
	for k, v := range m {
		out = append(out, Count{k, v})
	}
	slices.SortFunc(out, func(a, b Count) int { return cmp.Or(b.N-a.N, strings.Compare(a.K, b.K)) })
	return out[:min(n, len(out))]
}

func runs(w string, in func(rune) bool) int {
	most, n := 0, 0
	for _, r := range w {
		if in(r) {
			n++
			most = max(most, n)
		} else {
			n = 0
		}
	}
	return most
}

func palindrome(r []rune) bool {
	for i := range len(r) / 2 {
		if r[i] != r[len(r)-1-i] {
			return false
		}
	}
	return true
}

// harmony sorts a word by its vowels: 0 back (a o u), 1 front (ä ö y),
// 2 neutral (only e i), 3 both, as in compounds and loans.
func harmony(w string) int {
	back, front := strings.ContainsAny(w, "aou"), strings.ContainsAny(w, "äöy")
	switch {
	case back && front:
		return 3
	case back:
		return 0
	case front:
		return 1
	}
	return 2
}

// Build counts the example sentences and the dictionary's words.
func Build(ix *dict.Index, ex *corpus.Examples) *Stats {
	s := &Stats{
		WordLen:     make([]int, longWord+1),
		LemmaLen:    make([]int, longWord2+1),
		SentenceLen: make([]int, longLine+1),
		Sources:     make([]Source, len(sourceNames)),
	}
	for i, n := range sourceNames {
		s.Sources[i].Name = n
	}
	letters, doubles, pairs, ws, firsts, ends := map[string]int{}, map[string]int{}, map[string]int{}, map[string]int{}, map[string]int{}, map[string]int{}
	for _, r := range Alphabet {
		letters[string(r)] = 0
	}
	seed := maphash.MakeSeed()
	seen := map[uint64]bool{}
	for i := range ex.Len() {
		x := ex.Ex(i)
		text := strings.ReplaceAll(x.Text, "**", "")
		h := maphash.String(seed, text)
		if seen[h] {
			continue
		}
		seen[h] = true
		tokens := words(text)
		if len(tokens) == 0 {
			continue
		}
		src := &s.Sources[sourceOf(x.Source)]
		src.Sentences++
		s.Sentences++
		bucket(s.SentenceLen, len(tokens))
		firsts[tokens[0]]++
		for _, w := range tokens {
			n := utf8.RuneCountInString(w)
			s.Words++
			s.Chars += n
			src.Words++
			src.Chars += n
			bucket(s.WordLen, n)
			ws[w]++
			if n >= 5 {
				ends[string([]rune(w)[n-3:])]++
			}
			var last rune
			for _, r := range w {
				if letter(r) {
					letters[string(r)]++
				}
				if r == last && letter(r) {
					doubles[string([]rune{r, r})]++
				} else if vowel(last) && vowel(r) {
					pairs[string([]rune{last, r})]++
				}
				last = r
			}
		}
	}
	s.Letter = ranked(letters, len(Alphabet))
	s.Double, s.Pair = ranked(doubles, top), ranked(pairs, top)
	s.Word, s.First, s.End = ranked(ws, top), ranked(firsts, top), ranked(ends, top)
	s.lemmas(ix)
	return s
}

func (s *Stats) lemmas(ix *dict.Index) {
	starts := map[string]int{}
	best := []Record{
		{Name: "Pisin sana", Unit: "kirjainta"},
		{Name: "Eniten tavuja", Unit: "tavua"},
		{Name: "Pisin palindromi", Unit: "kirjainta"},
		{Name: "Eniten vokaaleja peräkkäin", Unit: "vokaalia"},
		{Name: "Eniten konsonantteja peräkkäin", Unit: "konsonanttia"},
	}
	beat := func(i int, w string, n int) {
		if n > best[i].N || n == best[i].N && len(w) < len(best[i].Word) {
			best[i].Word, best[i].N = w, n
		}
	}
	seen := map[string]bool{}
	for id := range uint32(ix.Len()) {
		r, ok := ix.Rec(id)
		w := morph.Norm(r.Lemma)
		if !ok || r.Source > morph.Wikt || seen[w] || strings.IndexFunc(w, func(r rune) bool { return !letter(r) && r != '-' }) >= 0 || strings.HasPrefix(w, "-") {
			continue
		}
		seen[w] = true
		rs := []rune(w)
		s.Lemmas++
		s.LemmaChars += len(rs)
		bucket(s.LemmaLen, len(rs))
		starts[string(rs[0])]++
		s.Harmony[harmony(w)]++
		if strings.Contains(w, "-") {
			continue
		}
		beat(0, w, len(rs))
		beat(1, w, morph.Count(w))
		if len(rs) > 4 && palindrome(rs) {
			beat(2, w, len(rs))
		}
		beat(3, w, runs(w, vowel))
		beat(4, w, runs(w, func(r rune) bool { return letter(r) && !vowel(r) }))
	}
	s.Start = ranked(starts, len(Alphabet))
	s.Records = best
}

func (s *Stats) Write(path string) error {
	b, err := json.Marshal(s, json.Deterministic(true))
	if err != nil {
		return err
	}
	return blob.Write(path, b)
}

func Open(path string) (*Stats, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	s := &Stats{}
	return s, json.Unmarshal(b, s)
}
