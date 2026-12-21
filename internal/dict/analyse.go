package dict

import (
	"slices"
	"strings"
	"sync"

	"sana/internal/morph"
)

type Analysis struct {
	ID      uint32
	Tags    []morph.Tag
	Endings morph.Endings
}

func IsVerb(r Rec) bool {
	for _, s := range r.Specs {
		if s.TN >= 52 && s.TN <= 78 {
			return true
		}
	}
	return false
}

const keptForms = 1024

type formsCache struct {
	sync.Mutex
	m map[uint32][]morph.Tagged
}

func (ix *Index) AllForms(id uint32) []morph.Tagged {
	c := &ix.kept
	c.Lock()
	forms, ok := c.m[id]
	c.Unlock()
	if ok {
		return forms
	}
	forms = slices.Clip(ix.allForms(id))
	c.Lock()
	defer c.Unlock()
	if c.m == nil || len(c.m) >= keptForms {
		c.m = make(map[uint32][]morph.Tagged, keptForms)
	}
	c.m[id] = forms
	return forms
}

func (ix *Index) allForms(id uint32) []morph.Tagged {
	r, out, ok := ix.Paradigm(id)
	if !ok {
		return nil
	}
	all := make([]morph.Tagged, 0, len(out))
	for _, f := range out {
		if f.Tag != "derived" {
			all = append(all, morph.Tagged{Tag: morph.Tag{Form: f.Tag}, Text: f.Text})
		}
	}
	if IsVerb(r) {
		pre, head := r.Lemma[:r.Cut], r.Lemma[r.Cut:]
		for _, s := range r.Specs {
			if s.TN == 0 {
				continue
			}
			for _, p := range morph.Participles(ix.Tables, morph.Forms(ix.Tables, head, s)) {
				all = append(all, morph.Tagged{Tag: morph.Tag{Form: p.Tag, Case: p.Case}, Text: pre + p.Text})
			}
		}
	}
	return all
}

func PossessiveStems(t string) []string {
	var v []string
	for _, suf := range [...]string{"ni", "si", "mme", "nne"} {
		if s, ok := strings.CutSuffix(t, suf); ok {
			v = append(v, s)
		}
	}
	for _, suf := range [...]string{"nsa", "nsä"} {
		if s, ok := strings.CutSuffix(t, suf); ok {
			v = append(v, s, s+"n")
		}
	}
	for _, suf := range [...]string{"an", "än"} {
		if s, ok := strings.CutSuffix(t, suf); ok {
			if r, ok := morph.LastRune(s); ok && strings.ContainsRune("aeiouyäö", r) {
				v = append(v, s)
			}
		}
	}
	return v
}

func possessiveOf(stemmed string) string {
	for _, s := range [...]string{"ni", "si", "mme", "nne"} {
		if strings.HasSuffix(stemmed, s) {
			return s
		}
	}
	for _, s := range [...]string{"nsa", "nsä", "an", "än", "en"} {
		if strings.HasSuffix(stemmed, s) {
			return "nsa"
		}
	}
	return ""
}

func compactTags(tags []morph.Tag) []morph.Tag {
	out := tags[:0]
	for i, t := range tags {
		if i == 0 || t != tags[i-1] {
			out = append(out, t)
		}
	}
	return out
}

func (ix *Index) analyseBare(w, clitic string) []Analysis {
	var out []Analysis
	for _, id := range ix.Lookup(w) {
		var tags []morph.Tag
		for _, f := range ix.AllForms(id) {
			if morph.Norm(f.Text) == w {
				tags = append(tags, f.Tag)
			}
		}
		if tags = compactTags(tags); len(tags) > 0 {
			out = append(out, Analysis{id, tags, morph.Endings{Clitic: clitic}})
		}
	}
	if len(out) > 0 {
		return out
	}
	return ix.AnalysePossessive(w, clitic)
}

func (ix *Index) AnalysePossessive(w, clitic string) []Analysis {
	suffix := possessiveOf(w)
	if suffix == "" {
		return nil
	}
	var ids []uint32
	stems := PossessiveStems(w)
	if s, ok := strings.CutSuffix(w, "en"); ok {
		stems = append(stems, s)
	}
	for _, s := range stems {
		tries := [5]string{s, s + "n", s + "na", s + "nä", ""}
		if x, ok := strings.CutSuffix(s, "e"); ok {
			tries[4] = x + "i"
		}
		for _, t := range tries {
			for _, id := range ix.Lookup(t) {
				if !containsID(ids, id) {
					ids = append(ids, id)
				}
			}
		}
	}
	endings := morph.Endings{Possessive: suffix, Clitic: clitic}
	bare := morph.Endings{Possessive: suffix}
	var out []Analysis
	for _, id := range ids {
		all := ix.AllForms(id)
		var tags []morph.Tag
		for _, f := range all {
			if s, ok := morph.Spell(all, f.Tag, f.Text, bare); ok && (morph.Norm(s) == w || longThird(s, w)) {
				tags = append(tags, f.Tag)
			}
		}
		if tags = compactTags(tags); len(tags) > 0 {
			out = append(out, Analysis{id, tags, endings})
		}
	}
	return out
}

func containsID(ids []uint32, id uint32) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}

func longThird(short, w string) bool {
	stem, ok := strings.CutSuffix(w, "nsa")
	if !ok {
		stem, ok = strings.CutSuffix(w, "nsä")
	}
	return ok && stem != "" && morph.DropChars(short, 2) == stem
}

var clitics = [...]string{"kin", "kaan", "ko", "han", "pa"}

func (ix *Index) Analyse(word string) []Analysis {
	w := morph.Norm(word)
	if found := ix.analyseBare(w, ""); len(found) > 0 {
		return found
	}
	for _, c := range clitics {
		for _, form := range [2]string{c, morph.Harmony(false, c)} {
			if stem, ok := strings.CutSuffix(w, form); ok && len(stem) > 1 {
				if found := ix.analyseBare(stem, c); len(found) > 0 {
					return found
				}
			}
		}
	}
	return nil
}

var unlistedEnds = [...]string{"", "a", "ä", "e", "i", "n", "s", "u", "y", "ut", "yt", "nen"}

// Unlisted reports whether w is a form the index does not list: a case of a
// participle, a comparative or superlative, or a case of an entry the index
// does not inflect.
func (ix *Index) Unlisted(w string) bool {
	w = morph.Norm(w)
	r := []rune(w)
	seen := map[uint32]bool{}
	for cut := 1; cut <= 7 && len(r)-cut >= 3; cut++ {
		stem := string(r[:len(r)-cut])
		for _, end := range unlistedEnds {
			for _, id := range ix.LookupAll(stem + end) {
				if !seen[id] && ix.unlistedOf(id, w) {
					return true
				}
				seen[id] = true
			}
		}
	}
	return false
}

// unlistedOf reports whether w is a form of entry id the index does not list.
func (ix *Index) unlistedOf(id uint32, w string) bool {
	is := func(s string) bool { return morph.Norm(s) == w }
	if slices.ContainsFunc(ix.AllForms(id), func(f morph.Tagged) bool { return is(f.Text) }) {
		return true
	}
	r, out, ok := ix.Paradigm(id)
	if !ok {
		return false
	}
	if IsVerb(r) {
		for _, f := range out {
			if f.Tag == "pcp.agent" && slices.ContainsFunc(morph.Forms(ix.Tables, f.Text, morph.Spec{TN: 10}), func(f morph.Form) bool { return is(f.Text) }) {
				return true
			}
		}
		return false
	}
	if r.Specs[0].TN == 0 {
		var s morph.Spec
		switch {
		case r.Pos&morph.Num != 0 && strings.HasSuffix(r.Lemma, "s"):
			s.TN = 45
		case strings.HasSuffix(r.Lemma, "nen"):
			s.TN = 38
		case strings.HasSuffix(r.Lemma, "as"), strings.HasSuffix(r.Lemma, "äs"):
			s.TN = 41
		default:
			return false
		}
		return slices.ContainsFunc(morph.Forms(ix.Tables, r.Lemma, s), func(f morph.Form) bool { return is(f.Text) })
	}
	if r.Pos&(morph.Adj|morph.Pron) == 0 {
		return false
	}
	c, ok := morph.Compare(out, r.Lemma, r.Cut, r.Specs)
	return ok && slices.ContainsFunc(c.AllForms(ix.Tables, func(string) bool { return false }), is)
}
