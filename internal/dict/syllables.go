package dict

import (
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/morph"
)

func boundary(s string, i int) bool {
	return i == len(s) || i >= 0 && i < len(s) && utf8.RuneStart(s[i])
}

func prefixOf(s string, n int) (string, bool) {
	if !boundary(s, n) {
		return "", false
	}
	return s[:n], true
}

func (ix *Index) seams(word string, id uint32, has bool, depth int) []int {
	var out []int
	if !has || depth >= 4 {
		return out
	}
	if parts := ix.PartsOfEntry(id); parts != nil {
		at := 0
		for _, p := range parts {
			at += len(word[at:]) - len(strings.TrimLeft(word[at:], "-"))
			if !strings.HasPrefix(morph.Norm(word[at:]), p.Surface) {
				break
			}
			n := len(morph.TakeRunes(word[at:], morph.Runes(p.Surface)))
			out = append(out, at)
			part := word[at : at+n]
			inner, ok := uint32(0), false
			if ids := ix.ByLemma(p.Lemma); len(ids) > 0 {
				inner, ok = ids[0], true
			}
			stem := morph.Norm(p.Lemma)
			np := morph.Norm(part)
			for _, s := range ix.seams(stem, inner, ok, depth+1) {
				if !boundary(part, s) {
					continue
				}
				a, oka := prefixOf(np, s)
				b, okb := prefixOf(stem, s)
				if oka == okb && a == b {
					out = append(out, at+s)
				}
			}
			at += n
		}
	} else if r, ok := ix.Rec(id); ok && r.Cut > 0 {
		head := r.Cut
		first := true
		for i := range word {
			if first {
				first = false
				continue
			}
			if i >= r.Cut {
				break
			}
			if morph.Runes(word[i:]) > 4 && len(ix.ByLemma(word[i:])) > 0 {
				head = i
				break
			}
		}
		out = append(out, head)
	}
	out = slices.DeleteFunc(out, func(s int) bool { return s <= 0 || s >= len(word) || !boundary(word, s) })
	slices.Sort(out)
	return slices.Compact(out)
}

func (ix *Index) Syllables(id uint32) []string {
	s, _ := ix.SyllablesAndHead(id)
	return s
}

func (ix *Index) SyllablesAndHead(id uint32) ([]string, int) {
	r, ok := ix.Rec(id)
	if !ok {
		return nil, 0
	}
	word := strings.NewReplacer("\u2010", "-", "\u2011", "-").Replace(r.Lemma)
	if r.Pos&morph.Abbr != 0 || strings.IndexFunc(word, func(c rune) bool {
		return !(morph.IsAlpha(c) || strings.ContainsRune("-'\u2019 ", c))
	}) >= 0 {
		return nil, 0
	}
	var cuts []int
	if len(word) == len(r.Lemma) {
		cuts = ix.seams(word, id, true, 0)
	}
	for i := 0; i < len(word); i++ {
		if word[i] == '-' || word[i] == ' ' {
			cuts = append(cuts, i+1)
		}
	}
	cuts = append(cuts, 0, len(word))
	slices.Sort(cuts)
	cuts = slices.Compact(cuts)
	out := []string{}
	head := 0
	for i := 0; i+1 < len(cuts); i++ {
		before := len(out)
		out = morph.Simple(word[cuts[i]:cuts[i+1]], out)
		head = len(out) - before
	}
	return out, head
}
