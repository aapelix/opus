package thesaurus

import (
	"cmp"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

type Request struct {
	Text   string   `json:"text"`
	Seed   uint64   `json:"seed"`
	Seen   []uint32 `json:"seen"`
	Amount int      `json:"amount"`
	Tone   int      `json:"tone"`
	Rude   int      `json:"rude"`
}

type Telling struct {
	Pieces []Piece  `json:"pieces"`
	Told   []uint32 `json:"told"`
}

type teller struct {
	t                    *Thesaurus
	ix                   *dict.Index
	ex                   *corpus.Examples
	own, rest            []Lexicon
	dark                 Lexicon
	amount               int
	tone                 string
	crude, clean, strict bool
	seed                 uint64
	past                 bool
	used                 map[string]bool
	seen                 map[uint32]int
	told                 []uint32
	topicUse             map[string]int
	chosen               map[string]string
	met                  map[string]int
	again                int
	calm                 bool
}

var knownTopics = func() map[string]bool {
	out := map[string]bool{}
	for _, of := range topics {
		for _, t := range of {
			out[t] = true
		}
	}
	return out
}()

func (f *Funny) Rewrite(t *Thesaurus, ix *dict.Index, ex *corpus.Examples, q Request) Telling {
	r := &teller{
		t: t, ix: ix, ex: ex, seed: q.Seed,
		used: map[string]bool{}, seen: map[uint32]int{}, topicUse: map[string]int{}, chosen: map[string]string{}, met: map[string]int{},
	}
	for i, id := range q.Seen[:min(len(q.Seen), 400)] {
		if r.seen[id] == 0 {
			r.seen[id] = i + 1
		}
	}
	r.dark = f.Dark
	r.choose(q, f)
	var scenes []*scene
	for _, s := range sentences(q.Text) {
		scenes = append(scenes, r.read(q.Text[s[0]:s[1]]))
	}
	pieces := r.tell(scenes)
	return Telling{pieces, r.told}
}

type part struct {
	intro, before, after, gag *Piece
}

func (r *teller) tell(scenes []*scene) []Piece {
	pasts, all := 0, 0
	for _, s := range scenes {
		if s.traits["mennyt"] {
			pasts++
		}
		if s.traits["mennyt"] || s.traits["nyt"] {
			all++
		}
	}
	r.past = pasts*2 > all
	if r.past {
		for _, s := range scenes {
			r.recall(s)
		}
	}
	if slices.ContainsFunc(scenes, func(s *scene) bool { return s.traits["käsky"] }) {
		for _, s := range scenes {
			if len(s.tokens) > 0 && slices.ContainsFunc(s.tokens[0].found, func(a dict.Analysis) bool {
				return slices.Contains(a.Tags, morph.Tag{Form: "imp.2sg"})
			}) {
				s.traits["käsky"], s.traits["toteamus"], s.traits["mennyt"], s.traits["nyt"] = true, false, false, false
			}
		}
	}
	text := r.together(scenes)
	for _, s := range scenes {
		s.traits["minä"] = text.traits["minä"]
	}
	for t, n := range text.weight {
		if n < text.top-1 {
			delete(text.traits, t)
		}
	}
	text.things = slices.DeleteFunc(text.things, func(x thing) bool {
		return !slices.ContainsFunc(x.topics, func(t string) bool { return text.traits[t] })
	})
	parts := make([]part, len(scenes))
	var open []int
	for i, s := range scenes {
		if s.whole {
			open = append(open, i)
		}
	}
	n := len(open)
	var end *Piece
	if n > 0 {
		r.comment(scenes, parts, open)
		r.introduce(scenes, parts, open)
	}
	if n > 2 && r.random(4) < 1+r.amount {
		if p, ok := r.added("loppu", text); ok {
			end = &p
		}
	}
	var out []Piece
	for i, s := range scenes {
		out = append(out, r.perform(s, parts[i])...)
	}
	if end != nil {
		last := &out[len(out)-1]
		text := strings.TrimRight(last.Text, " \n\t\r")
		if len(last.Options) == 0 {
			last.Text = text
		}
		gap := " "
		if slices.ContainsFunc(scenes, func(s *scene) bool { return strings.Contains(s.trail, "\n\n") }) {
			gap = "\n\n"
		}
		out = append(out, plain(gap), *end)
	}
	return slices.DeleteFunc(out, func(p Piece) bool { return p.Text == "" && len(p.Options) == 0 })
}

func (r *teller) together(scenes []*scene) *scene {
	out := &scene{traits: map[string]bool{}, weight: map[string]int{}}
	top := 0
	for _, s := range scenes {
		for t, on := range s.traits {
			out.traits[t] = out.traits[t] || on
		}
		for t, n := range s.weight {
			out.weight[t] += n
			top = max(top, out.weight[t])
		}
		out.things = append(out.things, s.things...)
		out.deeds = append(out.deeds, s.deeds...)
	}
	out.traits["lyhyt"] = len(scenes) < 3
	out.traits["pitkä"] = len(scenes) > 5
	out.top = top
	return out
}

func (r *teller) comment(scenes []*scene, parts []part, open []int) {
	n := len(open)
	budget := (n*[]int{0, 15, 30, 50, 80}[r.amount+2] + r.random(60)) / 100
	if r.amount >= 0 {
		budget = max(budget, 1)
	}
	if r.amount < -1 {
		return
	}
	taken := map[int]bool{}
	if n >= 5 && r.amount >= 0 && r.random(7) == 0 {
		budget -= r.gag(scenes, parts, open, taken)
	}
	type place struct{ at, score int }
	var places []place
	for k, i := range open {
		best := 0
		for _, p := range r.picks("jälkeen", scenes[i]) {
			best = max(best, p.spec)
		}
		places = append(places, place{k, best*4 + r.random(8)})
	}
	slices.SortStableFunc(places, func(a, b place) int { return cmp.Compare(b.score, a.score) })
	for _, p := range places {
		if budget <= 0 {
			break
		}
		if taken[p.at] || n > 3 && r.amount < 2 && (taken[p.at-1] || taken[p.at+1]) {
			continue
		}
		i := open[p.at]
		section, to := "jälkeen", &parts[i].after
		switch {
		case p.at >= 2 && r.random(4) == 0:
			section = "paluu"
		case p.at > 0 && r.random(5) == 0:
			section, to = "ennen", &parts[i].before
		}
		about := scenes[i]
		if section == "paluu" {
			about = r.together(scenes[open[0] : open[p.at-1]+1])
			for t := range about.traits {
				if !knownTopics[t] {
					about.traits[t] = scenes[i].traits[t]
				}
			}
			about.things = slices.DeleteFunc(about.things, func(x thing) bool {
				return slices.ContainsFunc(scenes[i].things, func(y thing) bool { return x.lemma == y.lemma })
			})
		}
		got, ok := r.added(section, about)
		if !ok && section != "jälkeen" {
			to = &parts[i].after
			got, ok = r.added("jälkeen", scenes[i])
		}
		if ok {
			*to = &got
			taken[p.at] = true
			budget--
		}
	}
}

func (r *teller) gag(scenes []*scene, parts []part, open []int, taken map[int]bool) int {
	n := len(open)
	from := r.random(max(1, n/3))
	first := scenes[open[from]]
	ps := r.draw(r.picks("pila", first), 1)
	if len(ps) == 0 {
		return 0
	}
	text := ps[0].line.text
	stages := strings.Split(r.fill(text, first), " || ")
	if len(stages) > n-from {
		return 0
	}
	r.use(text, ps[0].topic)
	for k, stage := range stages {
		at := from
		if k > 0 {
			at = from + k*(n-1-from)/(len(stages)-1)
		}
		p := Piece{Options: []string{stage}}
		parts[open[at]].after = &p
		taken[at] = true
	}
	return len(stages) - 1
}

func (r *teller) introduce(scenes []*scene, parts []part, open []int) {
	left := (len(open)*(1+max(r.amount, 0)) + r.random(6)) / 7
	if r.amount < 0 {
		return
	}
	for _, k := range r.shuffled(len(open)) {
		i := open[k]
		s := scenes[i]
		if left == 0 {
			return
		}
		if !s.traits["toteamus"] || parts[i].before != nil || parts[i].after != nil && len(open) > 2 || slices.Contains(joints, s.tokens[0].key) || slices.Contains(greetings, s.tokens[0].key) {
			continue
		}
		if p, ok := r.added("johdanto", s); ok {
			parts[i].intro = &p
			left--
		}
	}
}

func (r *teller) shuffled(n int) []int {
	out := make([]int, n)
	for i := range out {
		j := r.random(i + 1)
		out[i], out[j] = out[j], i
	}
	return out
}

func (r *teller) perform(s *scene, p part) []Piece {
	body := r.reword(s)
	if p.intro != nil && len(body) > 0 && len(s.tokens) > 0 && !r.isName(s, 0) {
		for i := range body {
			if body[i].Text != "" || len(body[i].Options) > 0 {
				recase(&body[i], false)
				break
			}
		}
	}
	out := []Piece{plain(s.lead)}
	if p.before != nil {
		out = append(out, *p.before, plain(" "))
	}
	if p.intro != nil {
		out = append(out, *p.intro, plain(" "))
	}
	out = append(out, body...)
	if p.after != nil {
		out = append(out, plain(" "), *p.after)
	}
	return append(out, plain(s.trail))
}

func (r *teller) reword(s *scene) []Piece {
	var dark Lexicon
	if s.traits["kuolema"] {
		dark = r.dark
	}
	found := swaps(r.t, r.ix, r.ex, r.own, r.rest, dark, r.clean, s.text, s.known)
	n := len(s.tokens)
	left := []int{r.random(2), 1, 1 + n/5, 1 + n/3, n}[r.amount+2]
	order := r.shuffled(len(found))
	slices.SortStableFunc(order, func(a, b int) int { return cmp.Compare(b2i(found[a].own == 0), b2i(found[b].own == 0)) })
	on := map[int]int{}
	for _, i := range order {
		x := found[i]
		near := func(j int) bool { _, ok := on[j]; return ok && absent(s.text, found, i, j) }
		at := slices.Index(x.Keys, r.chosen[x.Lemma])
		if x.dark > 0 && (at < 0 || x.deed) {
			at = r.option(x)
		} else if at < 0 && left > 0 && (r.amount > 1 || !near(i-1) && !near(i+1)) {
			chance := []int{50, 55, 65, 80, 100}[r.amount+2]
			if x.own == 0 && r.strict {
				chance /= 5
			}
			if r.random(100) < chance {
				if at = r.option(x); at >= 0 {
					left--
				}
			}
		}
		if at >= 0 {
			on[i] = at
			r.chosen[x.Lemma] = x.Keys[at]
		}
	}
	var out []Piece
	at := 0
	say := func(to int) {
		if to <= at {
			return
		}
		for _, t := range s.tokens {
			if t.from < at || t.to > to {
				continue
			}
			if again, ok := r.mentioned(s, t); ok {
				out = append(out, plain(s.text[at:t.from]), again, plain(" "))
				at = t.from
			}
		}
		out = append(out, plain(s.text[at:to]))
		at = to
	}
	for i, x := range found {
		say(x.From)
		if k := slices.IndexFunc(s.tokens, func(t token) bool { return t.from == x.From }); k >= 0 {
			if again, ok := r.mentioned(s, s.tokens[k]); ok {
				out = append(out, again, plain(" "))
			}
		}
		p := Piece{Text: s.text[x.From:x.To], Options: x.Options, At: len(x.Options)}
		if k, ok := on[i]; ok {
			p.At = k
			r.told = append(r.told, lineID(x.Keys[k]))
		}
		out = append(out, p)
		at = x.To
	}
	say(len(s.text))
	return out
}

func absent(text string, found []Swap, i, j int) bool {
	a, b := min(i, j), max(i, j)
	return a >= 0 && b < len(found) && strings.TrimSpace(text[found[a].To:found[b].From]) == ""
}

func (r *teller) option(x Swap) int {
	n := x.own
	if n == 0 || x.dark > 0 || !r.strict && r.random(3) == 0 {
		n = len(x.Options)
	}
	var fresh []int
	for i := range n {
		recent := 12
		if strings.Count(x.Keys[i], " ") > 2 {
			recent = 60
		}
		if at := r.seen[lineID(x.Keys[i])]; at == 0 || at > recent {
			fresh = append(fresh, i)
		}
	}
	if len(fresh) > 0 {
		return fresh[r.random(len(fresh))]
	}
	at := r.random(n)
	if x.dark > 0 {
		return at
	}
	if strings.Count(x.Keys[at], " ") > 2 || r.random(2) == 0 {
		return -1
	}
	return at
}

func (r *teller) mentioned(s *scene, t token) (Piece, bool) {
	if r.amount < 0 {
		return Piece{}, false
	}
	lemma, readings, ok := meant(r.ix, r.ex, t.text, t.found)
	if !ok || lemma == "olla" || !slices.ContainsFunc(s.things, func(x thing) bool { return x.lemma == lemma }) {
		return Piece{}, false
	}
	r.met[lemma]++
	k := slices.IndexFunc(s.tokens, func(x token) bool { return x.from == t.from })
	if r.met[lemma] < 2 || r.again >= 2 || k < 1 || s.text[s.tokens[k-1].to:t.from] != " " || r.random(2) == 0 {
		return Piece{}, false
	}
	if readings[0].Endings.Possessive != "" || slices.ContainsFunc(s.tokens[k-1].found, func(a dict.Analysis) bool {
		rec, ok := r.ix.Rec(a.ID)
		return !ok || rec.Pos&(morph.Adj|morph.Pron|morph.Num) != 0 || slices.ContainsFunc(a.Tags, func(t morph.Tag) bool {
			return t.Form == "gen.sg" || t.Form == "gen.pl" || strings.HasPrefix(t.Form, "pcp")
		})
	}) || len(s.tokens[k-1].found) == 0 {
		return Piece{}, false
	}
	var p Piece
	for _, i := range r.shuffled(len(remarks["toisto"])) {
		x := remarks["toisto"][i]
		if len(x.tags) > 0 && x.tags[0] != r.tone {
			continue
		}
		if w, ok := agree(r.t, r.ix, x.text, dict.Analysis{Tags: readings[0].Tags[:1]}); ok {
			p.Options = append(p.Options, w)
		}
	}
	if len(p.Options) == 0 {
		return Piece{}, false
	}
	r.again++
	return p, true
}

func plain(s string) Piece { return Piece{Text: s, Options: []string{}} }

func recase(p *Piece, up bool) {
	do := func(s string) string {
		if up {
			return morph.UpperFirst(s)
		}
		if _, rest, _ := cutFirst(s); morph.StartsUpper(rest) {
			return s
		}
		return morph.LowerFirst(s)
	}
	for i := range p.Options {
		p.Options[i] = do(p.Options[i])
	}
	p.Text = do(p.Text)
}
