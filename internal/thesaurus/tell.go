package thesaurus

import (
	"cmp"
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

var (
	joints = []string{
		"ja", "mutta", "koska", "että", "kun", "jos", "vaikka", "sekä", "tai", "vaan", "joka", "jotka",
		"jossa", "jonka", "eikä", "kunnes", "jotta", "kuin", "eli", "sillä", "niin",
	}
	questions = []string{
		"kuka", "mikä", "mitä", "missä", "mihin", "mistä", "miksi", "miten", "milloin", "kuinka", "onko",
		"kumpi", "kenen",
	}
	negative  = []string{"en", "et", "ei", "emme", "ette", "eivät"}
	toBeWords = []string{
		"olen", "olet", "on", "olemme", "olette", "ovat", "olin", "olit", "oli", "olimme", "olitte", "olivat",
	}
	dull = []string{
		"olla", "tulla", "mennä", "saada", "pitää", "voida", "tehdä", "ottaa", "antaa", "sanoa", "panna",
		"hyvä", "paha", "oma", "iso", "pieni", "uusi", "vuosi", "asia", "käydä", "jäädä", "haluta",
	}
)

type unit struct {
	piece Piece
	key   string
	gap   string
}

type verbKind struct {
	third, past, plural bool
}

type teller struct {
	t            *Thesaurus
	quips        map[string][]Quip
	ix           *dict.Index
	ex           *corpus.Examples
	seed         uint64
	used         map[string]bool
	count        map[string]int
	history      []map[string]bool
	sinceProverb int
}

type Quip struct {
	Old  bool
	Text string
}

func quips(ix *dict.Index, ex *corpus.Examples) map[string][]Quip {
	out := map[string][]Quip{}
	r := &teller{ix: ix, ex: ex}
	ex.Each(func(lemma string, i int) {
		x := ex.Ex(i)
		old := corpus.FromOldBooks(x.Source)
		if !old && !(strings.HasPrefix(x.Source, "Aleksis Kivi") && strings.Contains(x.Source, "), ")) {
			return
		}
		text := strings.ReplaceAll(x.Text, "**", "")
		if morph.Runes(text) > 70 || strings.ContainsAny(text, "\"”»;:") || strings.HasPrefix(x.Source, "Raamattu") || !r.readable(text) {
			return
		}
		l := morph.Norm(lemma)
		out[l] = append(out[l], Quip{old, text})
	})
	return out
}

func newTeller(t *Thesaurus, quips map[string][]Quip, ix *dict.Index, ex *corpus.Examples, seed uint64) *teller {
	return &teller{t: t, quips: quips, ix: ix, ex: ex, seed: seed, used: map[string]bool{}, count: map[string]int{}, sinceProverb: 2}
}

func (r *teller) random(n int) int {
	r.seed += 0x9e3779b97f4a7c15
	z := r.seed
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return int((z ^ (z >> 31)) % uint64(max(n, 1)))
}

func (r *teller) tell(text string, swaps []Swap) []Piece {
	type said struct {
		lead     string
		units    []unit
		original string
		ok       bool
	}
	var all []said
	for _, s := range sentences(text) {
		var own []Swap
		for len(swaps) > 0 && swaps[0].From < s[1] {
			own = append(own, swaps[0])
			swaps = swaps[1:]
		}
		lead, units := units(text, s, own)
		original := strings.TrimSpace(text[s[0]:s[1]])
		end, _ := morph.LastRune(original)
		quoted := strings.ContainsAny(original, "\"”()«:/@")
		all = append(all, said{lead, units, original, len(units) >= 3 && !quoted && (end == '.' || end == '!' || end == '?')})
	}
	first, last, count := -1, -1, 0
	marks := make([]traits, len(all))
	whole := traits{}
	for i, s := range all {
		if !s.ok {
			continue
		}
		if first < 0 {
			first = i
		}
		last = i
		count++
		marks[i] = r.traits(s.units, s.original)
		for _, k := range []string{"past", "me", "bad", "good", "grim"} {
			whole[k] = whole[k] || marks[i][k]
		}
	}
	var ending []Choice
	if count >= 3 && !whole["grim"] && r.random(5) < 2 {
		ending = r.choose("end", whole, 4, nil)
	}
	var out []Piece
	for i, s := range all {
		out = append(out, plain(s.lead))
		if !s.ok || whole["grim"] {
			out = append(out, join(s.units)...)
			if i == last && ending != nil {
				out = attach(out, ending)
			}
			continue
		}
		tr := marks[i]
		tr["first"], tr["later"], tr["last"] = i == 0, i > 0, i == last && i > first
		var end []Choice
		if i == last {
			end = ending
		}
		out = append(out, r.dress(s.units, s.original, tr, end, count <= 2)...)
	}
	return slices.DeleteFunc(out, func(p Piece) bool { return p.Text == "" && len(p.Options) == 0 })
}

func (r *teller) isName(u unit) bool {
	for _, a := range r.ix.Analyse(u.key) {
		rec, ok := r.ix.Rec(a.ID)
		if !ok || !morph.StartsUpper(rec.Lemma) {
			return false
		}
	}
	return !slices.Contains(toBeWords, u.key)
}

func finiteTag(t morph.Tag) bool {
	return t.Case == "" && hasAnyPrefix(t.Form, "pres.", "past.", "cond.")
}

func (r *teller) verb(u unit) (verbKind, bool) {
	k := u.key
	if slices.Contains(negative, k) {
		return verbKind{}, true
	}
	if slices.Contains(toBeWords, k) {
		return verbKind{past: strings.HasPrefix(k, "oli")}, true
	}
	found := r.ix.Analyse(k)
	if len(found) == 0 {
		return verbKind{}, false
	}
	first := found[0].Tags[0]
	for _, a := range found {
		if !finiteTag(a.Tags[0]) {
			return verbKind{}, false
		}
	}
	for _, a := range found {
		if slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form == "inf1" }) {
			return verbKind{}, false
		}
	}
	pres := false
	for _, a := range found {
		pres = pres || slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return strings.HasPrefix(t.Form, "pres") })
	}
	past := strings.HasPrefix(first.Form, "past") && !pres
	mood, person, _ := strings.Cut(first.Form, ".")
	if mood == "pres" || mood == "past" {
		switch person {
		case "3sg":
			return verbKind{third: true, past: past}, true
		case "3pl":
			return verbKind{third: true, past: past, plural: true}, true
		}
	}
	return verbKind{past: past}, true
}

func (r *teller) isSubject(units []unit) bool {
	if len(units) < 1 || len(units) > 3 {
		return false
	}
	noun := false
	for _, a := range r.ix.Analyse(units[len(units)-1].key) {
		rec, ok := r.ix.Rec(a.ID)
		if ok && rec.Pos&morph.Subst != 0 && slices.ContainsFunc(a.Tags, func(t morph.Tag) bool {
			return t.Form == "nom.sg" || t.Form == "nom.pl"
		}) {
			noun = true
		}
	}
	if !noun {
		return false
	}
	for _, u := range units {
		found := r.ix.Analyse(u.key)
		if len(found) > 0 && !slices.ContainsFunc(found, func(a dict.Analysis) bool {
			rec, ok := r.ix.Rec(a.ID)
			return !ok || rec.Pos&morph.Adv == 0
		}) {
			return false
		}
	}
	return true
}

func (r *teller) swapClauses(units []unit) []unit {
	var commas []int
	for i := 0; i+1 < len(units); i++ {
		if strings.Contains(units[i].gap, ",") {
			commas = append(commas, i)
		}
	}
	if len(commas) != 1 {
		return units
	}
	c := commas[0]
	if r.random(3) != 0 || units[c].gap != ", " {
		return units
	}
	sub := func(u unit) bool {
		switch u.key {
		case "koska", "kun", "jos", "vaikka":
			return true
		}
		return false
	}
	if sub(units[c+1]) == sub(units[0]) {
		return units
	}
	end := len(units) - 1
	gap := units[end].gap
	units[end].gap = ", "
	units[c].gap = gap
	return append(units[c+1:], units[:c+1]...)
}

func (r *teller) turn(units []unit) (bool, []unit) {
	end := len(units)
	for i := 1; i < len(units); i++ {
		if slices.Contains(joints, units[i].key) {
			end = i
			break
		}
	}
	for i := 0; i < end; i++ {
		if units[i].gap != " " {
			end = i + 1
			break
		}
	}
	odd := func(u unit) bool { return slices.Contains(joints, u.key) || slices.Contains(questions, u.key) }
	v := -1
	var verb verbKind
	for i := 0; i < end; i++ {
		if k, ok := r.verb(units[i]); ok {
			v, verb = i, k
			break
		}
	}
	if v < 0 || odd(units[0]) || v > 3 {
		return false, units
	}
	ways := []int{0}
	subject := v > 0 && r.isSubject(units[:v])
	if subject && verb.third {
		ways = append(ways, 1)
		if end-v >= 2 && !verb.plural && !r.used["mitä teki"] {
			ways = append(ways, 2)
		}
	}
	if v == 1 && end == 3 && !subject && r.isPlace(units[2]) {
		ways = []int{3, 3, 0}
	}
	switch ways[r.random(len(ways))] {
	case 0:
		suffix(r.ix, &units[v].piece)
		gaps := make([]string, v+1)
		for i := range gaps {
			gaps[i] = units[i].gap
		}
		head := slices.Clone(units[:v+1])
		copy(units[1:v+1], head[:v])
		units[0] = head[v]
		for i, g := range gaps {
			units[i].gap = g
		}
	case 1:
		se := "se"
		if verb.plural {
			se = "ne"
		}
		units = slices.Insert(units, v, unit{plain(se), "", " "})
	case 2:
		did := "ja mitä tekee"
		if verb.past {
			did = "ja mitä teki"
		}
		r.used["mitä teki"] = true
		units[v-1].gap = "? "
		recase(&units[v].piece, true)
		units = slices.Insert(units, 0, unit{plain(did), "", " "})
	default:
		gap := units[2].gap
		units[0], units[2] = units[2], units[0]
		units[0].gap = " "
		units[2].gap = gap
	}
	return true, units
}

func (r *teller) isPlace(u unit) bool {
	found := r.ix.Analyse(u.key)
	if len(found) == 0 {
		return false
	}
	for _, a := range found {
		c, _, _ := strings.Cut(a.Tags[0].Form, ".")
		switch c {
		case "ine", "ela", "ill", "ade", "abl", "all":
		default:
			return false
		}
	}
	return true
}

func (r *teller) proverbs(sentence string, tr traits) []Choice {
	var lemmas []string
	for _, s := range Words(sentence) {
		found := r.ix.Analyse(sentence[s[0]:s[1]])
		if len(found) == 0 || slices.ContainsFunc(found, func(a dict.Analysis) bool { return IsEmptyWord(r.ix, a.ID) }) {
			continue
		}
		for _, a := range found {
			rec, ok := r.ix.Rec(a.ID)
			if !ok {
				continue
			}
			l := morph.Norm(rec.Lemma)
			if rec.Pos&(morph.Subst|morph.Adj|morph.Verb) != 0 && !slices.Contains(dull, l) && !slices.Contains(lemmas, l) {
				lemmas = append(lemmas, l)
			}
		}
	}
	type note struct {
		score int
		text  string
	}
	var found []note
	add := func(score int, s string) {
		if !r.hasVerb(s) {
			return
		}
		for i := range found {
			if found[i].text == s {
				found[i].score += 2
				return
			}
		}
		found = append(found, note{score, s})
	}
	for _, l := range lemmas {
		score := 1
		for _, id := range r.ix.ByLemma(l) {
			if rec, ok := r.ix.Rec(id); ok && rec.Pos&morph.Subst != 0 {
				score = 2
				break
			}
		}
		for _, q := range r.quips[l] {
			if q.Old {
				add(score, q.Text)
			} else {
				add(0, q.Text)
			}
		}
		for _, i := range r.t.OfWord[l] {
			s := r.t.Sayings[i]
			w := strings.Fields(s.Phrase)
			for k := range w {
				w[k] = morph.Norm(w[k])
			}
			infinitive := len(w) > 0 && slices.ContainsFunc(r.ix.ByLemma(w[0]), func(id uint32) bool {
				rec, ok := r.ix.Rec(id)
				return ok && rec.Pos&morph.Verb != 0
			})
			if len(w) >= 4 && len(w) <= 7 && !infinitive && !strings.ContainsAny(s.Phrase, "(/[~'\"”“") && !strings.Contains(s.Phrase, "jo") {
				p := plain(strings.TrimRight(s.Phrase, "."))
				recase(&p, true)
				add(score, p.Text+".")
			}
		}
	}
	type ranked struct {
		score, random int
		text          string
	}
	var rs []ranked
	for _, f := range found {
		if f.score > 0 && !r.used[f.text] {
			rs = append(rs, ranked{-f.score, r.random(1 << 20), f.text})
		}
	}
	slices.SortFunc(rs, func(a, b ranked) int {
		return cmp.Or(cmp.Compare(a.score, b.score), cmp.Compare(a.random, b.random), strings.Compare(a.text, b.text))
	})
	rs = rs[:min(len(rs), 4)]
	frames := r.choose("proverb", tr, len(rs), nil)
	var out []Choice
	for i, f := range frames {
		r.used[rs[i].text] = true
		out = append(out, Choice{strings.Replace(f.Text, "{}", rs[i].text, 1), uint32(len(frames) - i)})
	}
	return out
}

func (r *teller) hasVerb(text string) bool {
	for _, w := range Words(text) {
		if _, ok := r.verb(unit{key: morph.Norm(text[w[0]:w[1]])}); ok {
			return true
		}
	}
	return false
}

func (r *teller) readable(text string) bool {
	for _, w := range Words(text) {
		word := text[w[0]:w[1]]
		known := 0
		for _, a := range r.ix.Analyse(word) {
			if rec, ok := r.ix.Rec(a.ID); ok {
				from, to := r.ex.Range(morph.Norm(rec.Lemma))
				known = max(known, to-from)
			}
		}
		if known == 0 || known < 40 && morph.Runes(word) > 3 {
			return false
		}
	}
	return true
}

func plain(s string) Piece { return Piece{Text: s, Options: []Choice{}} }

func join(units []unit) []Piece {
	out := make([]Piece, 0, 2*len(units))
	for _, u := range units {
		out = append(out, u.piece, plain(u.gap))
	}
	return out
}

func recase(p *Piece, up bool) {
	do := func(s string) string {
		f, size := utf8.DecodeRuneInString(s)
		if s == "" {
			return s
		}
		rest := s[size:]
		if !up && morph.StartsUpper(rest) {
			return s
		}
		if up {
			return strings.ToUpper(string(f)) + rest
		}
		return strings.ToLower(string(f)) + rest
	}
	for i := range p.Options {
		p.Options[i].Text = do(p.Options[i].Text)
	}
	p.Text = do(p.Text)
}

func suffix(ix *dict.Index, p *Piece) {
	do := func(s string) string {
		at := strings.IndexByte(s, ' ')
		if at < 0 {
			at = len(s)
		}
		if strings.Count(s, " ") == 1 && slices.ContainsFunc(ix.ByLemma(s[:at]), func(id uint32) bool {
			r, ok := ix.Rec(id)
			return ok && r.Pos&morph.Verb != 0
		}) {
			at = len(s)
		}
		pa := "pä"
		if morph.IsBack(s[:at]) {
			pa = "pa"
		}
		return s[:at] + pa + s[at:]
	}
	for i := range p.Options {
		p.Options[i].Text = do(p.Options[i].Text)
	}
	p.Text = do(p.Text)
}

func sentences(text string) [][2]int {
	var out [][2]int
	from := 0
	rs := []rune(text)
	offs := make([]int, len(rs)+1)
	o := 0
	for i, c := range rs {
		offs[i] = o
		o += utf8.RuneLen(c)
	}
	offs[len(rs)] = o
	for i := 0; i < len(rs); i++ {
		c := rs[i]
		ends := c == '\n' || (c == '.' || c == '!' || c == '?') && (i+1 == len(rs) || morph.IsSpace(rs[i+1]))
		if !ends {
			continue
		}
		to := offs[i+1]
		for i+1 < len(rs) && morph.IsSpace(rs[i+1]) {
			i++
			to = offs[i+1]
		}
		out = append(out, [2]int{from, to})
		from = to
	}
	if from < len(text) {
		out = append(out, [2]int{from, len(text)})
	}
	return out
}

func units(text string, s [2]int, swaps []Swap) (string, []unit) {
	type span struct {
		from, to int
		options  []Choice
	}
	var out []span
	for _, w := range Words(text[s[0]:s[1]]) {
		a, b := w[0]+s[0], w[1]+s[0]
		if len(out) > 0 && a < out[len(out)-1].to {
			continue
		}
		if len(swaps) > 0 && swaps[0].From == a {
			out = append(out, span{swaps[0].From, swaps[0].To, swaps[0].Options})
			swaps = swaps[1:]
		} else {
			out = append(out, span{a, b, []Choice{}})
		}
	}
	if len(out) == 0 {
		return text[s[0]:s[1]], nil
	}
	us := make([]unit, len(out))
	for i, o := range out {
		next := s[1]
		if i+1 < len(out) {
			next = out[i+1].from
		}
		t := text[o.from:o.to]
		k := ""
		if f := strings.Fields(t); len(f) > 0 {
			k = f[0]
		}
		us[i] = unit{Piece{t, o.options}, morph.Norm(k), text[o.to:next]}
	}
	return text[s[0]:out[0].from], us
}
