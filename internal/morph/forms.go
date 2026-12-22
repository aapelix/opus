package morph

import (
	_ "embed"
	"slices"
	"strconv"
	"strings"
)

type Form struct {
	Tag  string
	Text string
}

type Out = []Form

type pair struct{ from, to string }

var gradation = map[byte][]pair{
	'A': {{"kk", "k"}},
	'B': {{"pp", "p"}},
	'C': {{"tt", "t"}},
	'D': {{"k", ""}},
	'E': {{"p", "v"}},
	'F': {{"t", "d"}},
	'G': {{"nk", "ng"}},
	'H': {{"mp", "mm"}},
	'I': {{"lt", "ll"}},
	'J': {{"nt", "nn"}},
	'K': {{"rt", "rr"}},
	'L': {{"lk", "lj"}, {"rk", "rj"}, {"hk", "hj"}},
	'M': {{"uk", "uv"}, {"yk", "yv"}},
}

func replaceLast(word string, pats []pair) string {
	ch := []rune(word)
	best, bestN, bestTo := -1, 0, ""
	for _, pt := range pats {
		p := []rune(pt.from)
		if len(p) == 0 || len(ch) < len(p) {
			continue
		}
		for i := len(ch) - len(p); i >= 0; i-- {
			if !slices.Equal(ch[i:i+len(p)], p) {
				continue
			}
			if len(p) == 1 && ((i > 0 && ch[i-1] == p[0]) || (i+1 < len(ch) && ch[i+1] == p[0])) {
				continue
			}
			if i > best {
				best, bestN, bestTo = i, len(p), pt.to
			}
			break
		}
	}
	if best < 0 {
		return word
	}
	return string(ch[:best]) + bestTo + string(ch[best+bestN:])
}

func Vowel(c rune) bool {
	return strings.ContainsRune("aeiouyäöå", c)
}

func Weaken(w string, av byte) string {
	if av == 'D' && (strings.HasSuffix(w, "poika") || strings.HasSuffix(w, "aika") && !strings.HasSuffix(w, "taika")) {
		if st, ok := strings.CutSuffix(w, "ika"); ok {
			return st + "ja"
		}
	}
	return replaceLast(w, gradation[av])
}

func Strengthen(w string, av byte) string {
	if av == 'D' {
		ch := []rune(w)
		for i := len(ch) - 1; i >= 0; i-- {
			if Vowel(ch[i]) {
				ch = slices.Insert(ch, i, 'k')
				break
			}
		}
		return string(ch)
	}
	var rev []pair
	for _, p := range gradation[av] {
		if p.to != "" {
			rev = append(rev, pair{p.to, p.from})
		}
	}
	return replaceLast(w, rev)
}

func IsBack(word string) bool {
	r := []rune(word)
	for i := len(r) - 1; i >= 0; i-- {
		switch r[i] {
		case 'a', 'o', 'u':
			return true
		case 'ä', 'ö', 'y':
			return false
		}
	}
	return false
}

type grade uint8

const (
	keep grade = iota
	weak
	strong
)

type Tr struct {
	g     grade
	simp  bool
	strip int
	add   string
}

func newTr(src string) Tr {
	s := strings.TrimSpace(src)
	var t Tr
	if r, ok := strings.CutPrefix(s, "~"); ok {
		s, t.g = r, weak
	} else if r, ok := strings.CutPrefix(s, "^"); ok {
		s, t.g = r, strong
	}
	if r, ok := strings.CutPrefix(s, "$"); ok {
		s, t.simp = r, true
	}
	n := 0
	for n < len(s) && s[n] >= '0' && s[n] <= '9' {
		n++
	}
	strip, err := strconv.Atoi(s[:n])
	if err != nil {
		panic("template needs a strip count: " + src)
	}
	t.strip, t.add = strip, s[n:]
	return t
}

func trList(src string) []Tr {
	var out []Tr
	for _, p := range strings.Split(src, ",") {
		out = append(out, newTr(p))
	}
	return out
}

func (t Tr) Apply(lemma string, av byte, back bool) string {
	lr := []rune(lemma)
	kept := max(len(lr)-t.strip, 0)
	var base []rune
	switch t.g {
	case keep:
		base = lr
	case weak:
		base = []rune(Weaken(lemma, av))
	case strong:
		base = []rune(Strengthen(string(lr[:kept]), av))
	}
	gap := -1
	if t.g == weak && av == 'D' && len(base) < len(lr) {
		for i := 0; i < len(base); i++ {
			if lr[i] != base[i] {
				gap = i
				break
			}
		}
	}
	if t.g != strong {
		base = base[:max(len(base)-t.strip, 0)]
	}
	if t.simp {
		s := string(base)
		for _, p := range [...]pair{{"uo", "o"}, {"yö", "ö"}, {"ie", "e"}} {
			if st, ok := strings.CutSuffix(s, p.from); ok {
				base = []rune(st + p.to)
				break
			}
		}
	}
	b := make([]rune, len(base), len(base)+len(t.add)+2)
	copy(b, base)
	for _, c := range t.add {
		switch c {
		case 'A':
			b = append(b, pick(back, 'a', 'ä'))
		case 'O':
			b = append(b, pick(back, 'o', 'ö'))
		case 'U':
			b = append(b, pick(back, 'u', 'y'))
		case 'V':
			for i := len(b) - 1; i >= 0; i-- {
				if Vowel(b[i]) {
					b = append(b, b[i])
					break
				}
			}
		default:
			b = append(b, c)
		}
	}
	if gap >= 2 && gap < len(b) && Vowel(b[gap-2]) && Vowel(b[gap-1]) && b[gap] == b[gap-1] {
		b = slices.Insert(b, gap, '\'')
	}
	return string(b)
}

func pick(back bool, a, b rune) rune {
	if back {
		return a
	}
	return b
}

//go:embed verbs.txt
var verbTable string

//go:embed nouns.txt
var nounTable string

type verbT struct {
	pw, p3, a, iw, is, cs, nu, pp, x, ik, i2 Tr
}

type nounT struct {
	sgs, sgw                      Tr
	par, ill                      []Tr
	pls, plw, genpl, parpl, illpl []Tr
}

type Tables struct {
	nouns [102]*nounT
	verbs [102]*verbT
	olla  Out
}

func NewTables() *Tables {
	t := &Tables{}
	for _, row := range strings.Split(strings.TrimSpace(nounTable), "\n") {
		c := strings.Split(row, "|")
		tn, _ := strconv.Atoi(c[0])
		n := &nounT{
			sgs: newTr(c[1]), sgw: newTr(c[2]), par: trList(c[3]),
			pls: trList(c[5]), plw: trList(c[6]), genpl: trList(c[7]), parpl: trList(c[8]), illpl: trList(c[9]),
		}
		if c[4] != "=" {
			n.ill = trList(c[4])
		}
		t.nouns[tn] = n
	}
	for _, row := range strings.Split(strings.TrimSpace(verbTable), "\n") {
		c := strings.Split(row, "|")
		tn, _ := strconv.Atoi(c[0])
		t.verbs[tn] = &verbT{
			newTr(c[1]), newTr(c[2]), newTr(c[3]), newTr(c[4]), newTr(c[5]), newTr(c[6]),
			newTr(c[7]), newTr(c[8]), newTr(c[9]), newTr(c[10]), newTr(c[11]),
		}
	}
	t.olla = Forms(t, "olla", Spec{TN: 67})
	return t
}

func (t *Tables) noun(tn int) *nounT {
	if tn >= 0 && tn < len(t.nouns) {
		return t.nouns[tn]
	}
	return nil
}

func (t *Tables) verb(tn int) *verbT {
	if tn >= 0 && tn < len(t.verbs) {
		return t.verbs[tn]
	}
	return nil
}

const Stem = "stem"

func Attach(stem, end string, back bool) string {
	return Tr{add: end}.Apply(stem, 0, back)
}

func nounForms(t *nounT, lemma string, av byte, b bool, out Out) Out {
	sgs, sgw := t.sgs.Apply(lemma, av, b), t.sgw.Apply(lemma, av, b)
	out = append(out, Form{"nom.sg", lemma}, Form{"gen.sg", Attach(sgw, "n", b)})
	for _, p := range t.par {
		out = append(out, Form{"par.sg", p.Apply(lemma, av, b)})
	}
	out = append(out,
		Form{"ess.sg", Attach(sgs, "nA", b)},
		Form{"tra.sg", Attach(sgw, "ksi", b)},
		Form{"ine.sg", Attach(sgw, "ssA", b)},
		Form{"ela.sg", Attach(sgw, "stA", b)},
	)
	if t.ill == nil {
		out = append(out, Form{"ill.sg", Attach(sgs, "Vn", b)})
	} else {
		for _, x := range t.ill {
			out = append(out, Form{"ill.sg", x.Apply(lemma, av, b)})
		}
	}
	out = append(out,
		Form{"ade.sg", Attach(sgw, "llA", b)},
		Form{"abl.sg", Attach(sgw, "ltA", b)},
		Form{"all.sg", Attach(sgw, "lle", b)},
		Form{"abe.sg", Attach(sgw, "ttA", b)},
		Form{"nom.pl", Attach(sgw, "t", b)},
	)
	for _, x := range t.genpl {
		out = append(out, Form{"gen.pl", x.Apply(lemma, av, b)})
	}
	for _, x := range t.parpl {
		out = append(out, Form{"par.pl", x.Apply(lemma, av, b)})
	}
	for _, x := range t.illpl {
		out = append(out, Form{"ill.pl", x.Apply(lemma, av, b)})
	}
	for i := range min(len(t.pls), len(t.plw)) {
		pls, plw := t.pls[i].Apply(lemma, av, b), t.plw[i].Apply(lemma, av, b)
		out = append(out,
			Form{"ess.pl", Attach(pls, "nA", b)},
			Form{"tra.pl", Attach(plw, "ksi", b)},
			Form{"ine.pl", Attach(plw, "ssA", b)},
			Form{"ela.pl", Attach(plw, "stA", b)},
			Form{"ade.pl", Attach(plw, "llA", b)},
			Form{"abl.pl", Attach(plw, "ltA", b)},
			Form{"all.pl", Attach(plw, "lle", b)},
			Form{"abe.pl", Attach(plw, "ttA", b)},
			Form{"ins.pl", Attach(plw, "n", b)},
		)
	}
	return out
}

func endsVowel(s string) bool {
	r, ok := LastRune(s)
	return ok && Vowel(r)
}

func loan(tn int, lemma string) bool {
	return (tn == 5 || tn == 6) && !endsVowel(lemma) && !pluralOnly(tn, 0, lemma)
}

func pluralOnly(tn int, av byte, lemma string) bool {
	if !strings.HasSuffix(lemma, "t") {
		return false
	}
	switch tn {
	case 5:
		return av != 0 || strings.HasSuffix(lemma, "it") && !slices.Contains([]string{"kredit", "crossfit", "tilsit", "sanskrit"}, lemma)
	case 22, 43, 44, 46, 47:
		return false
	}
	return true
}

func singular(t *nounT, tn int, lemma string, av byte, b bool) (string, bool) {
	w, ok := strings.CutSuffix(lemma, "t")
	if !ok {
		return "", false
	}
	end := ""
	switch {
	case tn == 7 || tn == 16 || tn >= 23 && tn <= 31:
		end = "i"
	case tn == 38:
		end = "nen"
	case tn >= 39 && tn <= 42:
		end = "s"
	}
	ends := [...]struct {
		n   int
		add string
	}{{0, ""}, {1, "i"}, {1, ""}, {1, "s"}, {2, "nen"}, {3, "s"}, {2, "n"}}
	for _, base := range [2]string{Strengthen(w, av), w} {
		for _, e := range ends {
			c := DropRunes(base, min(e.n, Runes(base))) + e.add
			for _, s := range [2]string{c, Weaken(c, av)} {
				if strings.HasSuffix(s, end) && Attach(t.sgw.Apply(s, av, b), "t", b) == lemma {
					return s, true
				}
			}
		}
	}
	return "", false
}

var (
	Pres = [7]string{"pres.1sg", "pres.2sg", "pres.3sg", "pres.1pl", "pres.2pl", "pres.3pl", "pres.pass"}
	Past = [7]string{"past.1sg", "past.2sg", "past.3sg", "past.1pl", "past.2pl", "past.3pl", "past.pass"}
	Cond = [7]string{"cond.1sg", "cond.2sg", "cond.3sg", "cond.1pl", "cond.2pl", "cond.3pl", "cond.pass"}
	Pot  = [7]string{"pot.1sg", "pot.2sg", "pot.3sg", "pot.1pl", "pot.2pl", "pot.3pl", "pot.pass"}
	Imp  = [6]string{"imp.2sg", "imp.3sg", "imp.1pl", "imp.2pl", "imp.3pl", "imp.pass"}
	sg   = []string{"nom.sg", "gen.sg", "par.sg", "ess.sg", "tra.sg", "ine.sg", "ela.sg", "ill.sg", "ade.sg", "abl.sg", "all.sg", "abe.sg"}
	pl   = []string{"nom.pl", "gen.pl", "par.pl", "ess.pl", "tra.pl", "ine.pl", "ela.pl", "ill.pl", "ade.pl", "abl.pl", "all.pl", "abe.pl"}
)

//go:embed pronouns.txt
var pronounTable string

func pronoun(lemma string, out Out) Out {
	for _, line := range strings.Split(pronounTable, "\n") {
		c := strings.Split(line, "|")
		if c[0] != lemma {
			continue
		}
		put := func(tags []string, col string) {
			cells := strings.Split(col, " ")
			for i := range min(len(tags), len(cells)) {
				for _, f := range strings.Split(cells[i], "/") {
					if f != "" && f != "-" {
						out = append(out, Form{tags[i], f})
					}
				}
			}
		}
		put(sg, c[1])
		put(pl, c[2])
		put([]string{"acc.sg"}, c[3])
		put([]string{"acc.pl"}, c[4])
		break
	}
	return out
}

func pastPassiveGrade(w string) byte {
	c := []rune(w)
	n := len(c)
	if n < 4 || c[n-2] != 't' {
		return 0
	}
	switch c[n-3] {
	case 't':
		return 'C'
	case 'l':
		return 'I'
	case 'n':
		return 'J'
	case 'r':
		return 'K'
	case 'a', 'e', 'i', 'o', 'u', 'y', 'ä', 'ö', 'h':
		return 'F'
	}
	return 0
}

type Participle struct {
	Tag, Case, Text string
}

var participleKinds = [...]struct {
	tag   string
	tn    uint8
	av    byte
	fixed bool
}{
	{"pcp.pres.act", 10, 0, true},
	{"pcp.pres.pass", 10, 0, true},
	{"pcp.past.act", 47, 0, true},
	{"pcp.past.pass", 1, 0, false},
	{"pcp.neg", 34, 'C', true},
	{"inf4", 38, 0, true},
}

func Participles(t *Tables, verb Out) []Participle {
	var out []Participle
	for _, k := range participleKinds {
		first, last := true, ""
		for _, x := range verb {
			if x.Tag != k.tag || !first && x.Text == last {
				continue
			}
			first, last = false, x.Text
			av := k.av
			if !k.fixed {
				av = pastPassiveGrade(x.Text)
			}
			for _, f := range Forms(t, x.Text, Spec{TN: k.tn, AV: av}) {
				out = append(out, Participle{k.tag, f.Tag, f.Text})
			}
		}
	}
	return out
}

func derived(t *Tables, out Out) Out {
	for _, p := range Participles(t, out) {
		out = append(out, Form{"derived", p.Text})
	}
	return out
}

func defective(tn int, l string, b bool, out Out) Out {
	out = append(out, Form{"inf1", l}, Form{"pres.3sg", l})
	stem := l
	if s, ok := strings.CutSuffix(l, "aa"); ok {
		stem = s
	} else if s, ok := strings.CutSuffix(l, "ää"); ok {
		stem = s
	}
	if tn == 77 {
		out = append(out, Form{"past.3sg", stem + "i"})
	}
	return append(out, Form{"cond.3sg", Attach(stem, "Aisi", b)})
}

func verbForms(v *verbT, l string, av byte, b bool, out Out) Out {
	ap := func(t Tr) string { return t.Apply(l, av, b) }
	at := func(s, e string) string { return Attach(s, e, b) }
	pw, p3, a, iw, is := ap(v.pw), ap(v.p3), ap(v.a), ap(v.iw), ap(v.is)
	cs, nu, pp, x, ik, i2 := ap(v.cs), ap(v.nu), ap(v.pp), ap(v.x), ap(v.ik), ap(v.i2)
	pe := DropRunes(nu, min(2, Runes(nu))) + "e"
	put := func(tags []string, f ...string) {
		for i := range min(len(tags), len(f)) {
			out = append(out, Form{tags[i], f[i]})
		}
	}
	put(Pres[:], pw+"n", pw+"t", p3, pw+"mme", pw+"tte", at(a, "vAt"), pp)
	put(Past[:], iw+"n", iw+"t", is, iw+"mme", iw+"tte", at(is, "vAt"), x+"iin")
	put(Cond[:], cs+"sin", cs+"sit", cs+"si", cs+"simme", cs+"sitte", at(cs, "sivAt"), at(x, "Aisiin"))
	put(Pot[:], pe+"n", pe+"t", pe+"e", pe+"mme", pe+"tte", at(pe, "vAt"), at(x, "Aneen"))
	put(Imp[:], pw, at(ik, "kOOn"), at(ik, "kAAmme"), at(ik, "kAA"), at(ik, "kOOt"), at(x, "AkOOn"))
	put([]string{
		"inf1", "inf2.ine", "inf2.ins", "inf2.pass", "inf3.ine", "inf3.ela", "inf3.ill", "inf3.ade",
		"inf3.abe", "inf3.ins", "inf4", "pcp.pres.act", "pcp.pres.pass", "pcp.past.act", "pcp.past.pass",
		"pcp.agent", "pcp.neg",
	},
		l, i2, TrimSuffixAll(TrimSuffixAll(i2, "essa"), "essä")+"en", at(x, "AessA"),
		at(a, "mAssA"), at(a, "mAstA"), at(a, "mAAn"), at(a, "mAllA"), at(a, "mAttA"), at(a, "mAn"),
		at(a, "minen"), at(a, "vA"), at(x, "AvA"), nu, at(x, "U"), at(a, "mA"), at(a, "mAtOn"),
	)
	return out
}

//go:embed harmony.txt
var harmonyTxt string

var listed = func() map[string]bool {
	m := map[string]bool{}
	for _, l := range strings.Split(harmonyTxt, "\n") {
		if strings.HasPrefix(l, "#") {
			continue
		}
		if w, v, ok := strings.Cut(l, " "); ok {
			m[w] = v == "a"
		}
	}
	return m
}()

func ListedHarmony(lemma string) (bool, bool) {
	if v, ok := listed[lemma]; ok {
		return v, true
	}
	if lemma == "ravinteli" {
		return true, true
	}
	return false, false
}

func HarmonyOf(lemma string) bool {
	if v, ok := ListedHarmony(lemma); ok {
		return v
	}
	return IsBack(lemma)
}

func Forms(t *Tables, lemma string, s Spec) Out {
	return FormsIn(t, lemma, s, HarmonyOf(lemma))
}

var oliOwn = map[string]string{
	"pres.3sg": "on", "pres.3pl": "ovat",
	"pot.1sg": "lienen", "pot.2sg": "lienet", "pot.3sg": "lienee",
	"pot.1pl": "lienemme", "pot.2pl": "lienette", "pot.3pl": "lienevät",
}

func FormsIn(t *Tables, lemma string, s Spec, b bool) Out {
	var out Out
	avs := []byte{s.AV}
	if s.Flags&GradOpt != 0 {
		avs = []byte{s.AV, 0}
	}
	tn := int(s.TN)
	switch {
	case tn == 101:
		out = pronoun(lemma, out)
		if len(out) == 0 {
			out = append(out, Form{"nom.sg", lemma})
		}
	case tn == 77 || tn == 78:
		out = defective(tn, lemma, b, out)
	case t.verb(tn) != nil:
		v := t.verb(tn)
		for _, av := range avs {
			out = verbForms(v, lemma, av, b, out)
		}
		if lemma == "olla" {
			for i := range out {
				if own, ok := oliOwn[out[i].Tag]; ok {
					out[i].Text = own
				}
			}
		}
		if pre, ok := strings.CutSuffix(lemma, "seistä"); ok {
			o := verbForms(t.verb(52), pre+"seisoa", 0, true, nil)
			for i := range out {
				tag := out[i].Tag
				if strings.HasPrefix(tag, "inf1") || strings.HasPrefix(tag, "inf2") || strings.Contains(tag, "pass") {
					continue
				}
				for _, x := range o {
					if x.Tag == tag {
						out[i].Text = x.Text
						break
					}
				}
			}
		}
		out = derived(t, out)
	default:
		n := t.noun(tn)
		if n == nil {
			out = append(out, Form{"nom.sg", lemma})
			break
		}
		for _, av := range avs {
			switch {
			case pluralOnly(tn, av, lemma):
				one, ok := singular(n, tn, lemma, av, b)
				if !ok {
					out = append(out, Form{"nom.pl", lemma})
					continue
				}
				all := nounForms(n, one, av, b, nil)
				out = append(out, Form{Stem, n.sgs.Apply(one, av, b)})
				for _, x := range all {
					if strings.HasSuffix(x.Tag, ".pl") {
						out = append(out, x)
					}
				}
			case loan(tn, lemma):
				out = nounForms(n, lemma+"i", av, b, out)
				for i := range out {
					if out[i].Tag == "nom.sg" {
						out[i].Text = lemma
					}
				}
			default:
				out = nounForms(n, lemma, av, b, out)
				nounFixes(tn, lemma, out)
			}
		}
	}
	if s.Flags&Plural != 0 {
		out = slices.DeleteFunc(out, func(f Form) bool { return !strings.HasSuffix(f.Tag, ".pl") })
	}
	return out
}

func nounFixes(tn int, lemma string, out Out) {
	if tn == 28 {
		if stem, ok := strings.CutSuffix(lemma, "si"); ok {
			if c, ok := LastRune(stem); ok && c != 'n' {
				w := stem + "n"
				for i := range out {
					if rest, ok := strings.CutPrefix(out[i].Text, w); ok {
						out[i].Text = stem + string(c) + rest
					}
				}
			}
		}
	}
	if pre, ok := strings.CutSuffix(lemma, "paras"); ok {
		for i := range out {
			for _, p := range [...]pair{{"paraa", "parhaa"}, {"parai", "parhai"}} {
				if rest, ok := strings.CutPrefix(out[i].Text, pre+p.from); ok {
					out[i].Text = pre + p.to + rest
				}
			}
		}
	}
	r := []rune(lemma)
	if tn == 18 && len(r) >= 2 && Vowel(r[len(r)-1]) && !Vowel(r[len(r)-2]) {
		short := string(r[:len(r)-1])
		for i := range out {
			tag := out[i].Tag
			if strings.HasSuffix(tag, ".pl") && tag != "nom.pl" {
				if rest, ok := strings.CutPrefix(out[i].Text, short); ok {
					out[i].Text = lemma + rest
				}
			}
		}
	}
}
