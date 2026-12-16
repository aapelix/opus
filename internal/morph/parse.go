package morph

import (
	"strconv"
	"strings"
)

const (
	Rare    uint8 = 1
	GradOpt uint8 = 2
	Plural  uint8 = 4
	Special uint8 = 98
)

const (
	Subst uint16 = 1 << iota
	Adj
	Verb
	Adv
	Interj
	Pron
	Num
	Conj
	Prep
	Postp
	Abbr
	Neg
)

const (
	Kotus uint8 = iota
	Wikt
	VKS
	SMS
)

var Labels = [7]struct {
	Name string
	Bit  uint8
}{
	{"vanh.", 1 << 0},
	{"vanhahk.", 1 << 1},
	{"murt.", 1 << 2},
	{"ark.", 1 << 3},
	{"sl.", 1 << 4},
	{"harv.", 1 << 5},
	{"run.", 1 << 6},
}

var sources = [4]string{"", "wikt", "vks", "sms"}

type Spec struct {
	TN, AV, Flags uint8
}

type Entry struct {
	Lemma   string
	Pos     uint16
	Homonym uint8
	Specs   [3]Spec
	Labels  uint8
	Source  uint8
}

func sourceOf(s string) uint8 {
	for _, t := range strings.Split(s, ",") {
		t = strings.TrimSpace(t)
		for i, n := range sources[1:] {
			if n == t {
				return uint8(i) + 1
			}
		}
	}
	return 0
}

func labelMask(s string) uint8 {
	var m uint8
	for _, t := range strings.Split(s, ",") {
		t = strings.TrimSpace(t)
		for _, l := range Labels {
			if l.Name == t {
				m |= l.Bit
				break
			}
		}
	}
	return m
}

var posNames = map[string]uint16{
	"substantiivi":        Subst,
	"adjektiivi":          Adj,
	"verbi":               Verb,
	"adverbi":             Adv,
	"interjektio":         Interj,
	"pronomini":           Pron,
	"numeraali":           Num,
	"konjunktio":          Conj,
	"alistuskonjunktio":   Conj,
	"rinnastuskonjunktio": Conj,
	"prepositio":          Prep,
	"postpositio":         Postp,
	"lyhenne":             Abbr,
	"kieltoverbi":         Neg,
}

func posMask(s string) uint16 {
	var m uint16
	for _, t := range strings.FieldsFunc(s, func(r rune) bool { return !IsAlpha(r) }) {
		m |= posNames[t]
	}
	return m
}

func MayInflect(pos uint16) bool {
	return pos == 0 || pos&(Subst|Adj|Verb|Pron|Num) != 0
}

func IsPrefix(lemma string) bool {
	r, ok := LastRune(lemma)
	return ok && (r == '-' || r == '\u2010' || r == '\u2011')
}

func parseU8(s string) (uint8, bool) {
	n, err := strconv.ParseUint(strings.TrimPrefix(strings.TrimSpace(s), "+"), 10, 8)
	return uint8(n), err == nil
}

func parseSpec(part string) (Spec, bool) {
	p := strings.TrimSpace(part)
	var flags uint8
	if strings.HasPrefix(p, "(") && strings.HasSuffix(p, ")") && len(p) >= 2 {
		p = strings.TrimSpace(p[1 : len(p)-1])
		flags |= Rare
	}
	if rest, ok := strings.CutPrefix(p, "mon."); ok {
		p = strings.TrimSpace(rest)
		flags |= Plural
	}
	n, a, _ := strings.Cut(p, "*")
	tn, ok := parseU8(n)
	if !ok {
		return Spec{}, false
	}
	a = strings.TrimSpace(a)
	var opt uint8
	if strings.HasPrefix(a, "(") && strings.HasSuffix(a, ")") && len(a) >= 2 {
		a = strings.TrimSpace(a[1 : len(a)-1])
		opt = GradOpt
	}
	var av uint8
	switch {
	case a == "":
	case len(a) == 1 && a[0] >= 'A' && a[0] <= 'M':
		av = a[0]
	default:
		return Spec{}, false
	}
	if av != 0 {
		flags |= opt
	}
	return Spec{uint8(tn), av, flags}, true
}

func parseInfl(s string) ([3]Spec, bool) {
	var out [3]Spec
	if s == "" {
		return out, true
	}
	if !strings.ContainsAny(s, "0123456789") {
		out[0] = Spec{TN: Special}
		return out, true
	}
	for i, part := range strings.Split(s, ",") {
		if i >= 3 {
			return [3]Spec{}, false
		}
		sp, ok := parseSpec(part)
		if !ok {
			return [3]Spec{}, false
		}
		out[i] = sp
	}
	return out, true
}

func Parse(src string) ([]Entry, int) {
	src = strings.TrimPrefix(src, "\ufeff")
	out := make([]Entry, 0, len(src)/28)
	bad := 0
	n := 0
	for len(src) > 0 {
		line, rest, _ := strings.Cut(src, "\n")
		src = rest
		line = strings.TrimSuffix(line, "\r")
		first := n == 0
		n++
		c := strings.Split(line, "\t")
		col := func(i int) string {
			if i < len(c) {
				return c[i]
			}
			return ""
		}
		lemma := strings.TrimSpace(col(0))
		if lemma == "" || (first && lemma == "Hakusana") {
			continue
		}
		var homonym uint8
		if h, ok := parseU8(col(1)); ok {
			homonym = h
		}
		posRaw := strings.TrimSpace(col(2))
		inflRaw := strings.TrimSpace(col(3))
		extra := col(4)
		pos := posMask(posRaw)
		if pos == 0 && posRaw != "" {
			bad++
		}
		specs, ok := parseInfl(inflRaw)
		if !ok {
			bad++
		}
		out = append(out, Entry{lemma, pos, homonym, specs, labelMask(extra), sourceOf(extra)})
	}
	return out, bad
}
