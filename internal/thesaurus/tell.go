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
	openers = []string{
		"Usko tai älä, mutta",
		"Totuuden nimessä sanottakoon, että",
		"Kansa tietää kertoa, että",
		"Ei siinä mitään, mutta",
		"Sen verran voin paljastaa, että",
		"Kuulin luotettavalta taholta eli naapurin mummolta, että",
		"Ei mennyt niin kuin Strömsössä, vaan",
	}
	pastOpeners = []string{
		"Kävi sitten niin hassusti, että",
		"Eipä aikaakaan, kun",
		"Niin siinä sitten kävi, että",
		"Olipa kerran päivä, jolloin",
	}
	tails = []string{
		"ja sillä siisti", "usko pois", "että sillä lailla", "voi veljet", "hyvä ihme sentään",
		"niin kuin tapana on", "kautta kiven ja kannon", "ei siinä sen kummempaa",
		"ja se on varma kuin aamen kirkossa", "vaikka voissa paistaisi", "ja piste", "herra paratkoon",
	}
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
	t    *Thesaurus
	ix   *dict.Index
	ex   *corpus.Examples
	seed uint64
	used map[string]bool
}

func newTeller(t *Thesaurus, ix *dict.Index, ex *corpus.Examples, seed uint64) *teller {
	return &teller{t, ix, ex, seed, map[string]bool{}}
}

func (r *teller) random(n int) int {
	r.seed += 0x9e3779b97f4a7c15
	z := r.seed
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return int((z ^ (z >> 31)) % uint64(max(n, 1)))
}

func (r *teller) pick(from []string) string {
	var fresh []string
	for _, s := range from {
		if !r.used[s] {
			fresh = append(fresh, s)
		}
	}
	if len(fresh) == 0 {
		fresh = from
	}
	s := fresh[r.random(len(fresh))]
	r.used[s] = true
	return s
}

func (r *teller) tell(text string, swaps []Swap) []Piece {
	var out []Piece
	sinceProverb := 2
	for _, s := range sentences(text) {
		var own []Swap
		for len(swaps) > 0 && swaps[0].From < s[1] {
			own = append(own, swaps[0])
			swaps = swaps[1:]
		}
		lead, units := units(text, s, own)
		out = append(out, plain(lead))
		original := strings.TrimSpace(text[s[0]:s[1]])
		end, _ := morph.LastRune(original)
		if original == "" {
			end = ' '
		}
		quoted := strings.ContainsAny(original, "\"”()«:/@")
		if len(units) < 3 || quoted || end != '.' && end != '!' {
			out = append(out, join(units)...)
			continue
		}
		out = append(out, r.sentence(units)...)
		sinceProverb++
		if sinceProverb >= 3 && r.random(2) == 0 {
			if options := r.proverbs(original); options != nil {
				after := ""
				if len(out) > 0 {
					after = out[len(out)-1].Text
					out = out[:len(out)-1]
				}
				at := len(strings.TrimRightFunc(after, morph.IsSpace))
				out = append(out, plain(after[:at]), plain(" "), Piece{"", options}, plain(after[at:]))
				sinceProverb = 0
			}
		}
	}
	return slices.DeleteFunc(out, func(p Piece) bool { return p.Text == "" && len(p.Options) == 0 })
}

func (r *teller) sentence(units []unit) []Piece {
	big := morph.StartsUpper(units[0].piece.Text)
	if big && !r.isName(units[0]) {
		recase(&units[0].piece, false)
	}
	units = r.swapClauses(units)
	past, turned, units := r.turn(units)
	var out []Piece
	switch n := r.random(6); {
	case n <= 2 && !turned:
		var opener string
		if past && r.random(2) == 0 {
			opener = r.pick(pastOpeners)
		} else {
			opener = r.pick(openers)
		}
		out = append(out, added(opener), plain(" "))
	case n == 3:
		tail := ", " + r.pick(tails)
		last := len(units) - 1
		gap := units[last].gap
		units[last].gap = ""
		out = append(out, join(units)...)
		out = append(out, added(tail), plain(gap))
		units = nil
	}
	out = append(out, join(units)...)
	if big {
		for i := range out {
			if out[i].Text != "" || len(out[i].Options) > 0 {
				recase(&out[i], true)
				break
			}
		}
	}
	return out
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
	if r.random(3) == 0 || units[c].gap != ", " {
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

func (r *teller) turn(units []unit) (bool, bool, []unit) {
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
	if v < 0 {
		return false, false, units
	}
	past := verb.past
	if odd(units[0]) || v > 3 {
		return past, false, units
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
	if r.random(4) == 0 {
		return past, false, units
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
		if !verb.third {
			return past, false, units
		}
		se := "se"
		if verb.plural {
			se = "ne"
		}
		units = slices.Insert(units, v, unit{plain(se), "", " "})
	case 2:
		did := "ja mitä tekee"
		if past {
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
	return past, true, units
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

func (r *teller) proverbs(sentence string) []Choice {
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
		from, to := r.ex.Range(l)
		for i := from; i < to; i++ {
			x := r.ex.Ex(i)
			text := strings.ReplaceAll(x.Text, "**", "")
			if morph.Runes(text) > 85 || strings.ContainsAny(text, "\"”»") {
				continue
			}
			if corpus.FromOldBooks(x.Source) {
				add(score, text)
			} else if strings.HasPrefix(x.Source, "Aleksis Kivi") && strings.Contains(x.Source, "), ") {
				add(0, text)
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
			if len(w) >= 4 && !infinitive && !strings.ContainsAny(s.Phrase, "(/[~'\"”“") && !strings.Contains(s.Phrase, "jo") {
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
	rs = rs[:min(len(rs), 6)]
	var out []Choice
	weight := uint32(6)
	for _, x := range rs {
		r.used[x.text] = true
		out = append(out, Choice{x.text, weight})
		weight--
	}
	return out
}

func plain(s string) Piece { return Piece{Text: s, Options: []Choice{}} }

func added(s string) Piece { return Piece{Options: []Choice{{s, 1}}} }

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
