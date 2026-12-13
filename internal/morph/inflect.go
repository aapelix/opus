package morph

import (
	"strings"
	"unicode/utf8"
)

type Tag struct {
	Form, Case string
}

type Tagged struct {
	Tag  Tag
	Text string
}

type Endings struct {
	Possessive string
	Clitic     string
}

var Owners = [5]string{"ni", "si", "nsa", "mme", "nne"}

var toBeNot = [7]string{"en", "et", "ei", "emme", "ette", "eivät", "ei"}

func of(out Out, tag string) []string {
	var v []string
	for _, x := range out {
		if x.Tag == tag {
			v = append(v, x.Text)
		}
	}
	return v
}

func Plain(out Out) []Tagged {
	all := make([]Tagged, len(out))
	for i, x := range out {
		all[i] = Tagged{Tag{x.Tag, ""}, x.Text}
	}
	return all
}

func Possessive(out Out, tag, owner string) []string {
	var v []string
	if tag == "com.pl" {
		end := owner
		if owner == "nsa" {
			end = "en"
		}
		for _, f := range of(out, "ess.pl") {
			v = append(v, DropRunes(f, min(2, Runes(f)))+"ne"+end)
		}
		return Unique(v)
	}
	all := Plain(out)
	for _, f := range of(out, tag) {
		if s, ok := WithPossessive(all, Tag{tag, ""}, f, owner); ok {
			v = append(v, s)
		}
	}
	return Unique(v)
}

func BackIn(all []Tagged, form string) bool {
	for _, tag := range [...]string{"ine.sg", "ess.sg", "inf1", "ine.pl", "pres.pass"} {
		for _, x := range all {
			if x.Tag.Form == tag && x.Tag.Case == "" {
				return IsBack(x.Text)
			}
		}
	}
	return IsBack(form)
}

func Harmony(back bool, s string) string {
	if back {
		return s
	}
	return strings.NewReplacer("a", "ä", "o", "ö").Replace(s)
}

func WithPossessive(all []Tagged, tag Tag, form, suffix string) (string, bool) {
	if tag.Case != "" {
		return "", false
	}
	c, _, ok := strings.Cut(tag.Form, ".")
	if !ok {
		return "", false
	}
	var stem string
	switch tag.Form {
	case "nom.sg", "gen.sg", "nom.pl":
		found := false
		for _, x := range all {
			if x.Tag.Form == "ess.sg" {
				stem, found = DropChars(x.Text, 2), true
				break
			}
		}
		if !found {
			for _, x := range all {
				if x.Tag.Form == Stem {
					stem, found = x.Text, true
					break
				}
			}
		}
		if !found {
			return "", false
		}
	default:
		switch c {
		case "ill", "gen":
			s, ok := strings.CutSuffix(form, "n")
			if !ok {
				return "", false
			}
			stem = s
		case "tra":
			s, ok := strings.CutSuffix(form, "i")
			if !ok {
				return "", false
			}
			stem = s + "e"
		case "par", "ess", "ine", "ela", "ade", "abl", "all", "abe":
			stem = form
		default:
			return "", false
		}
	}
	if suffix != "nsa" {
		return stem + suffix, true
	}
	r := []rune(stem)
	if len(r) < 2 {
		return "", false
	}
	last, before := r[len(r)-1], r[len(r)-2]
	if c != "nom" && c != "gen" && c != "ill" && last != before {
		return stem + string(last) + "n", true
	}
	return stem + Harmony(BackIn(all, form), "nsa"), true
}

func Spell(all []Tagged, tag Tag, form string, e Endings) (string, bool) {
	out := form
	if e.Possessive != "" {
		s, ok := WithPossessive(all, tag, form, e.Possessive)
		if !ok {
			return "", false
		}
		out = s
	}
	if e.Clitic != "" {
		out += Harmony(BackIn(all, out), e.Clitic)
	}
	return out, true
}

type Mood uint8

const (
	Present Mood = iota
	PastMood
	Conditional
	Potential
)

func dropEnd(v []string, n int) []string {
	out := make([]string, len(v))
	for i, f := range v {
		out[i] = DropRunes(f, min(n, Runes(f)))
	}
	return out
}

func pastParticiples(out Out, person int) []string {
	switch {
	case person == 6:
		return of(out, "pcp.past.pass")
	case person >= 3:
		v := of(out, "pcp.past.act")
		for i, p := range v {
			v[i] = DropRunes(p, min(2, Runes(p))) + "eet"
		}
		return v
	}
	return of(out, "pcp.past.act")
}

func after(first string, v []string) []string {
	out := make([]string, len(v))
	for i, f := range v {
		out[i] = first + " " + f
	}
	return Unique(out)
}

func Negative(out Out, mood Mood, person int) []string {
	passive := person == 6
	var v []string
	switch {
	case mood == Present && !passive:
		v = of(out, Imp[0])
	case mood == Present:
		v = dropEnd(of(out, Pres[6]), 2)
	case mood == PastMood:
		v = pastParticiples(out, person)
	case mood == Conditional && !passive:
		v = of(out, Cond[2])
	case mood == Conditional:
		v = dropEnd(of(out, Cond[6]), 2)
	case !passive:
		v = dropEnd(of(out, Pot[0]), 1)
	default:
		v = dropEnd(of(out, Pot[6]), 2)
	}
	return after(toBeNot[person], v)
}

func Perfect(t *Tables, out Out, mood Mood, person int) []string {
	tags := [...][7]string{Pres, Past, Cond, Pot}[mood]
	p := person
	if person == 6 {
		p = 2
	}
	for _, x := range t.olla {
		if x.Tag == tags[p] {
			return after(x.Text, pastParticiples(out, person))
		}
	}
	return nil
}

func NegativePerfect(out Out, mood Mood, person int) []string {
	var be string
	switch {
	case mood == Present:
		be = "ole"
	case mood == PastMood && person >= 3 && person < 6:
		be = "olleet"
	case mood == PastMood:
		be = "ollut"
	case mood == Conditional:
		be = "olisi"
	default:
		be = "liene"
	}
	return after(toBeNot[person]+" "+be, pastParticiples(out, person))
}

func NegativeImperative(out Out, person int) []string {
	not := [6]string{"älä", "älköön", "älkäämme", "älkää", "älkööt", "älköön"}
	tag, n := Imp[1], 2
	switch person {
	case 0:
		tag, n = Imp[0], 0
	case 5:
		tag = Imp[5]
	}
	return after(not[person], dropEnd(of(out, tag), n))
}

func LongInfinitive(out Out) []string {
	v := of(out, "inf1")
	for i, f := range v {
		v[i] = f + "kseen"
	}
	return Unique(v)
}

func FifthInfinitive(out Out) []string {
	v := of(out, "inf3.ine")
	for i, f := range v {
		end := "isillään"
		if strings.HasSuffix(f, "a") {
			end = "isillaan"
		}
		v[i] = DropRunes(f, min(3, Runes(f))) + end
	}
	return v
}

type Comparison struct {
	Comparative, Superlative, Adverb, AdverbComparative, AdverbSuperlative []string
}

func Compare(out Out, lemma string, cut int, specs [3]Spec) (Comparison, bool) {
	head, ok := tail(lemma, cut)
	if !ok {
		return Comparison{}, false
	}
	for _, s := range specs {
		if s.TN == 16 || s.TN == 36 || s.TN == 37 || s.TN == 45 || s.TN >= 50 {
			return Comparison{}, false
		}
	}
	if head == "paras" {
		return Comparison{}, false
	}
	pre := lemma[:cut]
	with := func(v ...string) []string {
		out := make([]string, len(v))
		for i, f := range v {
			out[i] = pre + f
		}
		return out
	}
	switch head {
	case "hyvä":
		return Comparison{with("parempi"), with("paras"), with("hyvin"), with("paremmin"), with("parhaiten")}, true
	case "pitkä":
		return Comparison{with("pidempi", "pitempi"), with("pisin"), with("pitkästi"), with("pidemmin", "pitemmin"), with("pisimmin")}, true
	}
	stems := Unique(dropEnd(of(out, "gen.sg"), 1))
	if len(stems) == 0 {
		return Comparison{}, false
	}
	var c Comparison
	for _, s := range stems {
		r := []rune(s)
		if len(r) < 2 {
			return Comparison{}, false
		}
		last, before := r[len(r)-1], r[len(r)-2]
		vowel := func(c rune) bool { return strings.ContainsRune("aeiouyäö", c) }
		t, ok := tail(s, cut)
		if !ok {
			t = s
		}
		short := (last == 'a' || last == 'ä') && !vowel(before) && Count(t) == 2
		more := s
		if short {
			more = string(r[:len(r)-1]) + "e"
		}
		var most string
		switch {
		case before == 'i' && last == 'i':
			most = string(r[:len(r)-2]) + "e"
		case last == 'i':
			most = string(r[:len(r)-1]) + "e"
		case last == 'e' && specs[0].TN == 27:
			most = string(r[:len(r)-2]) + "s"
		case last == 'a' || last == 'ä' || last == 'e':
			most = string(r[:len(r)-1])
		case before == last:
			most = string(r[:len(r)-1])
		default:
			most = s
		}
		c.Comparative = append(c.Comparative, more+"mpi")
		c.Superlative = append(c.Superlative, most+"in")
		c.Adverb = append(c.Adverb, s+"sti")
		c.AdverbComparative = append(c.AdverbComparative, more+"mmin")
		c.AdverbSuperlative = append(c.AdverbSuperlative, most+"immin")
	}
	return c, true
}

func (c Comparison) AllForms(t *Tables, known func(string) bool) []string {
	var out []string
	for _, f := range c.Comparative {
		if !known(f) {
			for _, x := range Forms(t, f, Spec{TN: 16, AV: 'H'}) {
				out = append(out, x.Text)
			}
		}
	}
	for _, f := range c.Superlative {
		if !known(f) && strings.HasSuffix(f, "in") {
			for _, x := range Forms(t, f, Spec{TN: 36}) {
				out = append(out, x.Text)
			}
		}
	}
	out = append(out, c.AdverbComparative...)
	out = append(out, c.AdverbSuperlative...)
	kept := out[:0]
	for _, f := range out {
		if !known(f) {
			kept = append(kept, f)
		}
	}
	return kept
}

func tail(s string, at int) (string, bool) {
	if at > len(s) || at < len(s) && !utf8.RuneStart(s[at]) {
		return "", false
	}
	return s[at:], true
}
