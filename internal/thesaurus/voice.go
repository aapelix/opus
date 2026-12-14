package thesaurus

import (
	"cmp"
	_ "embed"
	"slices"
	"strings"

	"sana/internal/dict"
	"sana/internal/morph"
)

//go:embed voice.txt
var voiceTxt string

type line struct {
	text string
	tags []string
}

var voice = readVoice(voiceTxt)

var (
	badWords   = wordsOf("bad")
	goodWords  = wordsOf("good")
	grimWords  = wordsOf("grim")
	vagueWords = wordsOf("vague")
	flatWords  = wordsOf("flat")
	fillers    = firstWords("filler")
	intensives = firstWords("very")
)

var nounCases = []string{"nom", "par", "gen", "ela", "ill", "ade", "abl", "all", "ess"}

var strict = map[string][]string{
	"ask": {"open", "before", "tail", "after", "aside", "filler", "echo", "proverb", "end"},
	"imp": {"open"},
}

const (
	front = iota
	inside
	back
)

type kind struct {
	name         string
	slot, weight int
}

var kinds = []kind{
	{"open", front, 8}, {"before", front, 3}, {"flip", front, 5},
	{"filler", inside, 6}, {"very", inside, 5}, {"aside", inside, 3},
	{"tail", back, 4}, {"after", back, 8}, {"echo", back, 3}, {"proverb", back, 3},
}

type traits map[string]bool

func readVoice(s string) map[string][]line {
	out := map[string][]line{}
	var name string
	var tags []string
	for _, l := range strings.Split(s, "\n") {
		l = strings.TrimSpace(l)
		if l == "" || strings.HasPrefix(l, "#") {
			continue
		}
		if h, ok := strings.CutPrefix(l, "["); ok {
			f := strings.Fields(strings.TrimSuffix(h, "]"))
			name, tags = f[0], f[1:]
			continue
		}
		out[name] = append(out[name], line{l, tags})
	}
	return out
}

func wordsOf(name string) map[string]bool {
	out := map[string]bool{}
	for _, l := range voice[name] {
		for _, w := range strings.Fields(l.text) {
			out[w] = true
		}
	}
	return out
}

func firstWords(name string) map[string]bool {
	out := map[string]bool{}
	for _, l := range voice[name] {
		out[strings.Fields(l.text)[0]] = true
	}
	return out
}

func tagsOf(tr traits) []string {
	var out []string
	for t, on := range tr {
		if on {
			out = append(out, t)
		}
	}
	return out
}

func fits(tags []string, tr traits) bool {
	return !slices.ContainsFunc(tags, func(t string) bool { return !tr[t] })
}

func holes(s string) []string {
	var out []string
	for {
		a := strings.IndexByte(s, '{')
		if a < 0 {
			return out
		}
		b := strings.IndexByte(s[a:], '}')
		if b < 0 {
			return out
		}
		out = append(out, s[a+1:a+b])
		s = s[a+b+1:]
	}
}

func (r *teller) resolvable(s string, nouns map[string]string) bool {
	for _, h := range holes(s) {
		if h != "" && h != "source" && nouns[strings.ToLower(h)] == "" {
			return false
		}
	}
	return true
}

func (r *teller) fill(s string, nouns map[string]string) string {
	for _, h := range holes(s) {
		var with string
		switch l := strings.ToLower(h); {
		case h == "":
			continue
		case h == "source":
			if got := r.choose("source", nil, 1, nil); len(got) > 0 {
				with = got[0].Text
			}
		case h != l:
			with = morph.UpperFirst(nouns[l])
		default:
			with = nouns[l]
		}
		s = strings.Replace(s, "{"+h+"}", with, 1)
	}
	return s
}

func (r *teller) choose(name string, tr traits, n int, nouns map[string]string) []Choice {
	type option struct {
		text   string
		weight int
	}
	var pool []option
	for _, l := range voice[name] {
		if r.used[l.text] || !fits(l.tags, tr) || !r.resolvable(l.text, nouns) {
			continue
		}
		if slices.ContainsFunc(tagsOf(tr), func(t string) bool { return slices.Contains(strict[t], name) && !slices.Contains(l.tags, t) }) {
			continue
		}
		pool = append(pool, option{l.text, 2 + len(l.tags)})
	}
	var out []Choice
	for len(out) < n && len(pool) > 0 {
		total := 0
		for _, o := range pool {
			total += o.weight
		}
		left, i := r.random(total), 0
		for left >= pool[i].weight {
			left -= pool[i].weight
			i++
		}
		r.used[pool[i].text] = true
		out = append(out, Choice{r.fill(pool[i].text, nouns), uint32(pool[i].weight)})
		pool = slices.Delete(pool, i, i+1)
	}
	return out
}

func (r *teller) traits(units []unit, original string) traits {
	tr := traits{}
	switch end, _ := morph.LastRune(original); end {
	case '?':
		tr["ask"] = true
	case '!':
		tr["wow"] = true
	}
	tensed := false
	if len(units) > 0 && slices.ContainsFunc(r.ix.Analyse(units[0].key), func(a dict.Analysis) bool {
		return strings.HasPrefix(a.Tags[0].Form, "imp.")
	}) {
		tr["imp"] = true
	}
	for _, u := range units {
		if u.key == "" {
			continue
		}
		if !tensed {
			if k, ok := r.verb(u); ok {
				tensed = true
				tr["past"], tr["now"] = k.past, !k.past
			}
		}
		person := func(form string) {
			switch {
			case strings.HasSuffix(form, ".1sg"), strings.HasSuffix(form, ".1pl"):
				tr["me"] = true
			case strings.HasSuffix(form, ".2sg"), strings.HasSuffix(form, ".2pl"):
				tr["you"] = true
			}
		}
		if tag, ok := toBe(u.key); ok {
			person(tag)
		}
		look := func(w string) {
			tr["bad"] = tr["bad"] || badWords[w]
			tr["good"] = tr["good"] || goodWords[w]
			tr["grim"] = tr["grim"] || grimWords[w]
		}
		look(u.key)
		found := r.ix.Analyse(u.key)
		finite := len(found) > 0 && !slices.ContainsFunc(found, func(a dict.Analysis) bool { return !finiteTag(a.Tags[0]) })
		for _, a := range found {
			rec, ok := r.ix.Rec(a.ID)
			if !ok {
				continue
			}
			l := morph.Norm(rec.Lemma)
			look(l)
			switch {
			case l == "minä" || l == "me" || a.Endings.Possessive == "ni" || a.Endings.Possessive == "mme":
				tr["me"] = true
			case l == "sinä" || a.Endings.Possessive == "si":
				tr["you"] = true
			case finite:
				person(a.Tags[0].Form)
			}
		}
	}
	return tr
}

func (r *teller) noun(units []unit) map[string]string {
	type found struct {
		forms map[string]string
		score int
	}
	var best []found
	for _, u := range units {
		if u.key == "" || strings.ContainsAny(u.piece.Text, " -") {
			continue
		}
		var lemma string
		var id uint32
		ok := true
		for _, a := range r.ix.Analyse(u.key) {
			if !slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form != "ins.pl" }) {
				continue
			}
			rec, has := r.ix.Rec(a.ID)
			if !has || rec.Pos&morph.Subst == 0 || rec.Pos&^morph.Subst != 0 || morph.StartsUpper(rec.Lemma) ||
				lemma != "" && rec.Lemma != lemma || !strings.HasSuffix(a.Tags[0].Form, ".sg") {
				ok = false
				break
			}
			lemma, id = rec.Lemma, a.ID
		}
		if !ok || lemma == "" || morph.Runes(lemma) < 4 || vagueWords[lemma] || grimWords[lemma] || slices.Contains(dull, lemma) {
			continue
		}
		forms := map[string]string{}
		for _, f := range r.ix.AllForms(id) {
			c, number, _ := strings.Cut(f.Tag.Form, ".")
			if number == "sg" && f.Tag.Case == "" && slices.Contains(nounCases, c) && forms[c] == "" {
				forms[c] = f.Text
			}
		}
		if len(forms) < len(nounCases) {
			continue
		}
		from, to := r.ex.Range(lemma)
		best = append(best, found{forms, min(to-from, 400) + 30*morph.Runes(lemma)})
	}
	if len(best) == 0 {
		return nil
	}
	slices.SortStableFunc(best, func(a, b found) int { return cmp.Compare(b.score, a.score) })
	return best[r.random(min(len(best), 2))].forms
}

func (r *teller) adjective(u unit) bool {
	if u.key == "" || strings.ContainsAny(u.piece.Text, " -") || slices.ContainsFunc(u.piece.Options, func(c Choice) bool {
		return strings.Contains(c.Text, " ")
	}) {
		return false
	}
	found := r.ix.Analyse(u.key)
	if len(found) == 0 {
		return false
	}
	for _, a := range found {
		rec, ok := r.ix.Rec(a.ID)
		if !ok || rec.Pos&morph.Adj == 0 || rec.Pos&(morph.Verb|morph.Pron|morph.Num|morph.Adv) != 0 || flatWords[morph.Norm(rec.Lemma)] {
			return false
		}
	}
	return true
}

func (r *teller) modified(u unit) bool {
	if intensives[u.key] || u.gap != " " {
		return true
	}
	for _, a := range r.ix.Analyse(u.key) {
		if rec, ok := r.ix.Rec(a.ID); ok && rec.Pos&(morph.Adv|morph.Adj|morph.Num|morph.Pron) != 0 {
			return true
		}
	}
	return false
}

func (r *teller) firstVerb(units []unit) int {
	for i, u := range units {
		if i > 0 && slices.Contains(joints, u.key) {
			return -1
		}
		if _, ok := r.verb(u); ok {
			return i
		}
		if u.gap != " " {
			return -1
		}
	}
	return -1
}

func (r *teller) pickKind(slot int, tried map[string]bool, tr traits) string {
	type weighed struct {
		name string
		w    int
	}
	var ws []weighed
	total := 0
	for _, k := range kinds {
		if k.slot != slot || tried[k.name] {
			continue
		}
		w := k.weight * 12 / (1 + r.count[k.name])
		if n := len(r.history); n > 0 && r.history[n-1][k.name] {
			w /= 4
		}
		if n := len(r.history); n > 1 && r.history[n-2][k.name] {
			w /= 2
		}
		if k.name == "before" && !tr["later"] && !tr["first"] {
			w = 0
		}
		if w > 0 {
			ws = append(ws, weighed{k.name, w})
			total += w
		}
	}
	if total == 0 {
		return ""
	}
	left := r.random(total)
	for _, x := range ws {
		if left < x.w {
			return x.name
		}
		left -= x.w
	}
	return ""
}

func added(options []Choice) unit {
	return unit{Piece{"", options}, "", " "}
}

func (r *teller) dress(units []unit, original string, tr traits, ending []Choice, few bool) []Piece {
	big := morph.StartsUpper(units[0].piece.Text)
	if big && !r.isName(units[0]) {
		recase(&units[0].piece, false)
	}
	units = r.swapClauses(units)
	n := []int{0, 0, 1, 1, 1, 1, 2, 2}[r.random(8)]
	if few {
		n = 1 + r.random(2)
	}
	slots := []int{front, inside, back}
	for i := len(slots) - 1; i > 0; i-- {
		j := r.random(i + 1)
		slots[i], slots[j] = slots[j], slots[i]
	}
	chosen := map[int]bool{}
	for _, s := range slots[:n] {
		chosen[s] = true
	}
	if ending != nil {
		chosen[back] = true
	}
	done := map[string]bool{}
	var before, opener, after []Choice
	try := func(slot int) {
		tried := map[string]bool{}
		for {
			k := r.pickKind(slot, tried, tr)
			if k == "" {
				return
			}
			tried[k] = true
			ok := false
			switch k {
			case "open":
				if !slices.Contains(joints, units[0].key) && (tr["ask"] || tr["imp"] || tr["past"] || tr["now"]) {
					opener = r.choose("open", tr, 4, nil)
					ok = opener != nil
				}
			case "before":
				before = r.choose("before", tr, 4, nil)
				ok = before != nil
			case "flip":
				ok, units = r.turn(units)
			case "filler":
				v := r.firstVerb(units)
				if v >= 0 && v+1 < len(units) && !fillers[units[v+1].key] && !intensives[units[v+1].key] &&
					!slices.ContainsFunc(units[v].piece.Options, func(c Choice) bool { return strings.Contains(c.Text, " kuin ") }) {
					if got := r.choose("filler", tr, 4, nil); got != nil {
						u := added(got)
						u.gap, units[v].gap = units[v].gap, " "
						units = slices.Insert(units, v+1, u)
						ok = true
					}
				}
			case "very":
				var at []int
				for i, u := range units {
					if r.adjective(u) && (i == 0 || !r.modified(units[i-1])) {
						at = append(at, i)
					}
				}
				if len(at) > 0 {
					if got := r.choose("very", tr, 4, nil); got != nil {
						units = slices.Insert(units, at[r.random(len(at))], added(got))
						ok = true
					}
				}
			case "aside":
				c := slices.IndexFunc(units[:len(units)-1], func(u unit) bool { return u.gap == ", " })
				if c < 1 && !chosen[back] {
					c = len(units) - 1
				}
				if c < 1 {
					break
				}
				if got := r.choose("aside", tr, 4, nil); got != nil {
					u := added(got)
					u.gap, units[c].gap = units[c].gap, " "
					units = slices.Insert(units, c+1, u)
					ok = true
				}
			case "tail":
				if got := r.choose("tail", tr, 4, nil); got != nil {
					for i := range got {
						got[i].Text = ", " + got[i].Text
					}
					last := len(units) - 1
					u := added(got)
					u.gap, units[last].gap = units[last].gap, ""
					units = append(units, u)
					ok = true
				}
			case "after":
				after = r.choose("after", tr, 4, nil)
				ok = after != nil
			case "echo":
				if nouns := r.noun(units); nouns != nil {
					after = r.choose("echo", tr, 4, nouns)
					ok = after != nil
				}
			case "proverb":
				if r.sinceProverb >= 3 {
					after = r.proverbs(original, tr)
					ok = after != nil
				}
			}
			if ok {
				done[k] = true
				r.count[k]++
				if k == "proverb" {
					r.sinceProverb = 0
				}
				return
			}
		}
	}
	for _, s := range []int{front, inside, back} {
		if !chosen[s] {
			continue
		}
		if s == back && ending != nil {
			after = ending
			continue
		}
		try(s)
	}
	r.sinceProverb++
	r.history = append(r.history, done)
	var out []Piece
	if opener != nil {
		out = append(out, Piece{"", opener}, plain(" "))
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
	if before != nil {
		out = append([]Piece{{"", before}, plain(" ")}, out...)
	}
	if after != nil {
		out = attach(out, after)
	}
	return out
}

func attach(out []Piece, options []Choice) []Piece {
	tail := ""
	if n := len(out); n > 0 && len(out[n-1].Options) == 0 {
		tail = out[n-1].Text
		out = out[:n-1]
	}
	at := len(strings.TrimRightFunc(tail, morph.IsSpace))
	return append(out, plain(tail[:at]), plain(" "), Piece{"", options}, plain(tail[at:]))
}
