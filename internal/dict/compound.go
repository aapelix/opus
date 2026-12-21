package dict

import (
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/morph"
)

type Part struct {
	Surface string `json:"surface"`
	Lemma   string `json:"lemma"`
}

const (
	guessMin = 4
	maxParts = 4
)

var derivEndings = [...]string{"ismi", "isti", "nisti", "otus", "into"}

func (ix *Index) PartsOfEntry(id uint32) []Part {
	r, ok := ix.Rec(id)
	if !ok || r.Pos&morph.Abbr != 0 {
		return nil
	}
	if r.Cut > 0 {
		if r.Cut > len(r.Lemma) || r.Cut < len(r.Lemma) && !utf8.RuneStart(r.Lemma[r.Cut]) {
			return nil
		}
		front, head := morph.Norm(r.Lemma[:r.Cut]), morph.Norm(r.Lemma[r.Cut:])
		if p := ix.joinParts(front, head, 2, 3, morph.Subst|morph.Adj|morph.Verb, true, 2); p != nil {
			return p
		}
		if p := ix.guess(morph.Norm(r.Lemma), morph.Subst|morph.Adj, true, 2); p != nil {
			return p
		}
		return ix.joinParts(front, head, 2, 3, morph.Subst|morph.Adj, true, maxParts)
	}
	if r.Pos != morph.Subst {
		return nil
	}
	return ix.guess(morph.Norm(r.Lemma), morph.Subst, true, maxParts)
}

func (ix *Index) PartsOfUnknown(word string) []Part {
	w := morph.Norm(word)
	if len(ix.Lookup(w)) > 0 {
		return nil
	}
	return ix.guess(w, morph.Subst|morph.Adj, false, maxParts)
}

// Compound reports whether w is a compound: modifiers followed by a form of a
// noun or adjective, which may have a possessive suffix or clitic.
func (ix *Index) Compound(w string) bool {
	w = morph.Norm(w)
	if strings.IndexFunc(w, morph.IsSpace) >= 0 {
		return false
	}
	for i := range w {
		front, head := strings.TrimRight(w[:i], "-"), w[i:]
		if morph.Runes(front) < 2 || morph.Runes(head) < guessMin || !ix.nominal(head) {
			continue
		}
		if _, ok := ix.modifier(front); ok || ix.numeral(front) || ix.modifierParts(front, maxParts-1) != nil {
			return true
		}
	}
	return false
}

// nominal reports whether w is a form of a noun or adjective, or a
// participle or noun made of a verb.
func (ix *Index) nominal(w string) bool {
	for _, a := range ix.Analyse(w) {
		if r, ok := ix.Rec(a.ID); ok && (r.Pos == 0 || r.Pos&(morph.Subst|morph.Adj) != 0) {
			return true
		}
		if slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form == "inf4" || strings.HasPrefix(t.Form, "pcp.") }) {
			return true
		}
	}
	return false
}

// numeral reports whether w is a form of a numeral, which a compound numeral
// starts with in the same case as it ends: "kahteenkymmeneen".
func (ix *Index) numeral(w string) bool {
	return slices.ContainsFunc(ix.LookupAll(w), func(id uint32) bool {
		r, ok := ix.Rec(id)
		return ok && r.Pos&morph.Num != 0
	})
}

func (ix *Index) guess(w string, pos uint16, baseForm bool, max int) []Part {
	if strings.IndexFunc(w, morph.IsSpace) >= 0 {
		return nil
	}
	for i := range w {
		if i == 0 || slices.Contains(derivEndings[:], w[i:]) {
			continue
		}
		if p := ix.joinParts(w[:i], w[i:], guessMin, guessMin, pos, baseForm, max); p != nil {
			return p
		}
	}
	return nil
}

func (ix *Index) joinParts(front, head string, minFront, minHead int, pos uint16, baseForm bool, max int) []Part {
	front = strings.TrimRight(front, "-")
	if max < 2 || morph.Runes(front) < minFront || morph.Runes(head) < minHead {
		return nil
	}
	var ids []uint32
	if baseForm {
		ids = ix.ByLemma(head)
	} else {
		ids = ix.Lookup(head)
	}
	lemma, ok := ix.pick(ids, func(r Rec) bool { return r.Pos == 0 || r.Pos&pos != 0 })
	if !ok {
		return nil
	}
	var parts []Part
	if m, ok := ix.modifier(front); ok {
		parts = []Part{{front, m}}
	} else if parts = ix.modifierParts(front, max-1); parts == nil {
		return nil
	}
	return append(parts, Part{head, lemma})
}

func (ix *Index) modifierParts(w string, max int) []Part {
	if max < 2 {
		return nil
	}
	for i := range w {
		if i == 0 {
			continue
		}
		a, b := strings.TrimRight(w[:i], "-"), w[i:]
		if morph.Runes(a) < guessMin || morph.Runes(b) < guessMin {
			continue
		}
		lb, ok := ix.modifier(b)
		if !ok {
			continue
		}
		var parts []Part
		if la, ok := ix.modifier(a); ok {
			parts = []Part{{a, la}}
		} else if parts = ix.modifierParts(a, max-1); parts == nil {
			continue
		}
		return append(parts, Part{b, lb})
	}
	return nil
}

func (ix *Index) modifier(w string) (string, bool) {
	notVerb := func(r Rec) bool { return r.Pos&(morph.Verb|morph.Neg) == 0 }
	if l, ok := ix.pick(ix.ByLemma(w), notVerb); ok {
		return l, true
	}
	if stem, ok := strings.CutSuffix(w, "s"); ok {
		nen := stem + "nen"
		ids := ix.ByLemma(nen)
		for _, id := range ix.Lookup(nen) {
			if _, f, ok := ix.Paradigm(id); ok && slices.ContainsFunc(f, func(x morph.Form) bool {
				return x.Tag == "inf4" && morph.Norm(x.Text) == nen
			}) {
				ids = append(ids, id)
			}
		}
		if l, ok := ix.pick(ids, nil); ok {
			return l, true
		}
	}
	var ids []uint32
	for _, id := range ix.Lookup(w) {
		r, f, ok := ix.Paradigm(id)
		if ok && notVerb(r) && slices.ContainsFunc(f, func(x morph.Form) bool {
			return (x.Tag == "gen.sg" || x.Tag == "gen.pl") && morph.Norm(x.Text) == w
		}) {
			ids = append(ids, id)
		}
	}
	return ix.pick(ids, nil)
}

func (ix *Index) pick(ids []uint32, keep func(Rec) bool) (string, bool) {
	for _, id := range ids {
		r, ok := ix.Rec(id)
		if !ok || keep != nil && !keep(r) {
			continue
		}
		if r.Pos&morph.Abbr == 0 && strings.IndexFunc(r.Lemma, morph.IsUpper) < 0 {
			return r.Lemma, true
		}
	}
	return "", false
}
