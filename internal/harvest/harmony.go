package harvest

import (
	"cmp"
	"encoding/json/v2"
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
)

const (
	harmonySeen  = 2
	harmonyForms = 2
	harmonyMore  = 3
)

func Counts(files []string) (map[string]uint32, error) {
	out := map[string]uint32{}
	err := EachLine(files, func(b []byte) error {
		var l struct {
			Text string `json:"text"`
		}
		if json.Unmarshal(b, &l) != nil {
			return nil
		}
		for _, w := range strings.FieldsFunc(l.Text, func(c rune) bool { return !morph.IsAlpha(c) && c != '\'' }) {
			if utf8.RuneCountInString(w) > 3 {
				out[strings.ToLower(w)]++
			}
		}
		return nil
	})
	return out, err
}

func flip(c rune) rune {
	switch c {
	case 'a':
		return 'ä'
	case 'o':
		return 'ö'
	case 'u':
		return 'y'
	case 'ä':
		return 'a'
	case 'ö':
		return 'o'
	case 'y':
		return 'u'
	}
	return c
}

type Harmony struct {
	Word      string
	Back      bool
	So, Other uint32
}

func onlyVowels(x, y string) bool {
	a, b := []rune(x), []rune(y)
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] && flip(a[i]) != b[i] {
			return false
		}
	}
	return true
}

func LearnHarmony(ix *dict.Index, counts map[string]uint32) []Harmony {
	var out []Harmony
	done := map[string]bool{}
	var unseen []string
	for id := range uint32(ix.Len()) {
		r, ok := ix.Rec(id)
		if !ok {
			continue
		}
		compound := r.Cut > 0 && morph.IsBack(r.Lemma) != morph.HarmonyOf(r.Lemma[r.Cut:])
		pre, head := "", r.Lemma[r.Cut:]
		if compound {
			pre = r.Lemma[:r.Cut]
		}
		key := pre + head
		if strings.IndexFunc(head, morph.IsUpper) >= 0 || done[key] {
			continue
		}
		done[key] = true
		guess := morph.IsBack(head)
		if compound {
			guess = morph.HarmonyOf(head)
		}
		if !guess && strings.ContainsAny(head, "äö") {
			continue
		}
		var so, other, forms uint32
		for _, s := range r.Specs {
			if s.TN == 0 || s.TN >= 99 {
				continue
			}
			a := morph.FormsIn(ix.Tables, head, s, guess)
			b := morph.FormsIn(ix.Tables, head, s, !guess)
			for i := range min(len(a), len(b)) {
				x, y := pre+a[i].Text, pre+b[i].Text
				own := !slices.ContainsFunc(ix.Lookup(morph.Norm(y)), func(o uint32) bool { return o != id })
				if x != y && onlyVowels(x, y) && own {
					so += counts[morph.Norm(x)]
					n := counts[morph.Norm(y)]
					other += n
					if n > 0 {
						forms++
					}
				}
			}
		}
		if other >= harmonySeen && forms >= harmonyForms && other > harmonyMore*so {
			out = append(out, Harmony{key, !guess, other, so})
		} else if guess && so == 0 && !compound {
			unseen = append(unseen, key)
		}
	}
	neutral := func(w string) bool { return !strings.ContainsAny(w, "aouäöy") }
	var tails []string
	for _, h := range out {
		if h.Back {
			continue
		}
		w := h.Word
		for i := range w {
			if i < 3 {
				continue
			}
			x, t := w[:i], w[i:]
			if utf8.RuneCountInString(t) >= 4 && neutral(t) && len(ix.ByLemma(t)) > 0 && len(ix.Lookup(x)) > 0 {
				tails = append(tails, t)
				break
			}
		}
	}
	for _, w := range unseen {
		i := slices.IndexFunc(tails, func(t string) bool { return strings.HasSuffix(w, t) })
		if i < 0 {
			continue
		}
		front := w[:len(w)-len(tails[i])]
		if utf8.RuneCountInString(front) >= 3 && !slices.ContainsFunc(out, func(h Harmony) bool { return h.Word == w }) {
			out = append(out, Harmony{w, false, 0, 0})
		}
	}
	slices.SortFunc(out, func(a, b Harmony) int {
		return cmp.Or(strings.Compare(a.Word, b.Word), b2i(a.Back)-b2i(b.Back), cmp.Compare(a.So, b.So), cmp.Compare(a.Other, b.Other))
	})
	return out
}
