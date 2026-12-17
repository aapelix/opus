package thesaurus

import (
	"slices"
	"strings"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
)

type token struct {
	from, to  int
	text, key string
	found     []dict.Analysis
}

type thing struct {
	lemma  string
	topics []string
	forms  map[string]string
}

type scene struct {
	lead, text, trail string
	tokens            []token
	traits            map[string]bool
	things            []thing
	deeds             []uint32
	whole             bool
	known             map[int]string
	weight            map[string]int
	top               int
}

var (
	negative  = []string{"en", "et", "ei", "emme", "ette", "eivät"}
	questions = []string{
		"kuka", "mikä", "mitä", "missä", "mihin", "mistä", "miksi", "miten", "milloin", "kuinka", "onko", "kumpi", "kenen",
	}
	greetings = []string{"hei", "moi", "moikka", "terve", "heippa", "huomenta", "iltaa", "päivää", "anteeksi", "kiitos", "kiitti", "joo", "juu", "no", "hyvä", "hyvää", "rakas"}
	joints    = []string{
		"ja", "mutta", "koska", "että", "kun", "jos", "vaikka", "sekä", "tai", "vaan", "kunnes", "jotta", "eli", "sillä",
		"eikä", "enkä", "emmekä", "eivätkä",
	}
	plainDeeds = []string{"olla", "voida", "pitää", "täytyä", "saada", "tulla", "alkaa", "jäädä", "haluta", "aikoa", "taitaa"}
)

func sentences(text string) [][2]int {
	var out [][2]int
	from := 0
	rest := func(i int) (int, bool) {
		line := false
		for i < len(text) {
			c, n := utf8.DecodeRuneInString(text[i:])
			if !morph.IsSpace(c) {
				break
			}
			line = line || c == '\n'
			i += n
		}
		return i, line
	}
	for i, c := range text {
		if i < from {
			continue
		}
		if c != '\n' && c != '.' && c != '!' && c != '?' && c != '…' {
			continue
		}
		at := i + utf8.RuneLen(c)
		to, line := rest(at)
		if c != '\n' && !line {
			if to == at && to < len(text) {
				continue
			}
			next, _ := utf8.DecodeRuneInString(text[to:])
			if morph.IsLower(next) || next >= '0' && next <= '9' {
				continue
			}
		}
		out = append(out, [2]int{from, to})
		from = to
	}
	if from < len(text) {
		out = append(out, [2]int{from, len(text)})
	}
	return out
}

func (r *teller) read(text string) *scene {
	body := strings.TrimSpace(text)
	at := strings.Index(text, body)
	s := &scene{lead: text[:at], text: body, trail: text[at+len(body):], traits: map[string]bool{}}
	r.look(s)
	r.cause(s)
	return s
}

func (r *teller) look(s *scene) {
	s.tokens, s.things, s.deeds, s.weight = nil, nil, nil, map[string]int{}
	for _, w := range Words(s.text) {
		t := token{from: w[0], to: w[1], text: s.text[w[0]:w[1]]}
		t.key = morph.Norm(t.text)
		t.found = r.ix.Analyse(t.text)
		s.tokens = append(s.tokens, t)
	}
	end, _ := morph.LastRune(s.text)
	s.whole = len(s.tokens) > 1 && (end == '.' || end == '!' || end == '?' || end == '…') && !strings.ContainsAny(s.text, "\"”«»@/")
	s.traits["kysymys"] = end == '?'
	s.traits["huuto"] = end == '!'
	for i, t := range s.tokens {
		r.meaning(s, i, t)
	}
	tensed := false
	for i := range s.tokens {
		if tag, ok := r.finite(s, i); ok {
			tensed = true
			s.traits["mennyt"] = strings.HasPrefix(tag, "past.")
			break
		}
	}
	s.traits["nyt"] = tensed && !s.traits["mennyt"]
	s.traits["käsky"] = r.command(s)
	s.traits["minä"] = r.mentionsSelf(s)
	s.traits[r.tone], s.traits["törkeä"] = true, r.crude
	s.traits["toteamus"] = tensed && !s.traits["kysymys"] && !s.traits["käsky"]
}

func (r *teller) command(s *scene) bool {
	if len(s.tokens) == 0 || r.isName(s, 0) {
		return false
	}
	for _, t := range s.tokens {
		if len(t.found) > 0 && !slices.ContainsFunc(t.found, func(a dict.Analysis) bool { return a.Tags[0].Form != "imp.2pl" }) {
			return true
		}
	}
	first := s.tokens[0]
	if strings.HasPrefix(first.key, "älä") || strings.HasPrefix(first.key, "älk") {
		return true
	}
	order := len(first.found) > 0 && !slices.ContainsFunc(first.found, func(a dict.Analysis) bool {
		return !slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form == "imp.2sg" })
	})
	if !order {
		return false
	}
	if !slices.ContainsFunc(first.found, func(a dict.Analysis) bool {
		return slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return !strings.HasPrefix(t.Form, "imp.") })
	}) {
		return true
	}
	for i := 1; i < len(s.tokens); i++ {
		if _, ok := r.finite(s, i); ok {
			return false
		}
	}
	return true
}

func topicWord(ix *dict.Index, id uint32, lemma string) string {
	if topics[lemma] != nil {
		return lemma
	}
	parts := ix.PartsOfEntry(id)
	if len(parts) < 2 {
		return lemma
	}
	return morph.Norm(parts[len(parts)-1].Lemma)
}

func (r *teller) meaning(s *scene, i int, t token) {
	if r.isName(s, i) {
		return
	}
	if slices.ContainsFunc(t.found, func(a dict.Analysis) bool {
		rec, ok := r.ix.Rec(a.ID)
		return ok && rec.Pos&morph.Num != 0
	}) {
		return
	}
	about := map[string]bool{}
	for _, topic := range topics[t.key] {
		about[topic] = true
	}
	defer func() {
		for topic := range about {
			s.traits[topic] = true
			s.weight[topic]++
		}
	}()
	if i > 0 && instructive(s.tokens[i-1].found, t.found) {
		return
	}
	lemma, readings, ok := meant(r.ix, r.ex, t.text, t.found)
	if !ok {
		return
	}
	known := topicWord(r.ix, readings[0].ID, lemma)
	for _, topic := range topics[known] {
		about[topic] = true
	}
	rec, ok := r.ix.Rec(readings[0].ID)
	if !ok || lemma == "olla" {
		return
	}
	if dict.IsVerb(rec) {
		if !slices.Contains(plainDeeds, lemma) {
			s.deeds = append(s.deeds, readings[0].ID)
		}
		return
	}
	if rec.Pos&morph.Subst == 0 {
		return
	}
	of := kinds[known]
	if len(of) == 0 || slices.ContainsFunc(s.things, func(x thing) bool { return x.lemma == lemma }) {
		return
	}
	s.things = append(s.things, thing{lemma, of, r.forms(readings[0].ID)})
}

func (r *teller) forms(id uint32) map[string]string {
	out := map[string]string{}
	for _, f := range r.ix.AllForms(id) {
		k := f.Tag.Form
		if f.Tag.Case != "" {
			k += "." + f.Tag.Case
		}
		if out[k] == "" {
			out[k] = f.Text
		}
	}
	return out
}

func (r *teller) isName(s *scene, i int) bool {
	t := s.tokens[i]
	if !morph.StartsUpper(t.text) {
		return false
	}
	if i > 0 && !strings.ContainsAny(s.text[s.tokens[i-1].to:t.from], ".!?:") {
		return true
	}
	if slices.Contains(topics[t.key], "nimi") {
		if !slices.ContainsFunc(t.found, func(a dict.Analysis) bool { return slices.Contains(a.Tags, morph.Tag{Form: "imp.2sg"}) }) {
			return true
		}
		for k := i + 1; k < len(s.tokens); k++ {
			if _, ok := r.finite(s, k); ok {
				return true
			}
		}
		return false
	}
	if len(t.found) == 0 {
		_, known := toBe(t.key)
		return !known && !slices.Contains(negations, t.key) && topics[t.key] == nil && len(r.ix.Lookup(t.key)) == 0
	}
	return slices.ContainsFunc(t.found, func(a dict.Analysis) bool {
		rec, ok := r.ix.Rec(a.ID)
		return ok && slices.Contains(topics[morph.Norm(rec.Lemma)], "nimi")
	})
}

func (r *teller) clause(s *scene, i int) (int, int) {
	broken := func(k int) bool {
		return strings.ContainsAny(s.text[s.tokens[k].to:s.tokens[k+1].from], ",.!?;:–\n") || slices.Contains(joints, s.tokens[k+1].key)
	}
	from, to := i, i
	for from > 0 && !broken(from-1) {
		from--
	}
	for to+1 < len(s.tokens) && !broken(to) {
		to++
	}
	return from, to + 1
}

func finiteTag(t morph.Tag) bool {
	return t.Case == "" && hasAnyPrefix(t.Form, "pres.", "past.", "cond.")
}

func certain(found []dict.Analysis) (string, bool) {
	tag := ""
	for _, a := range found {
		for _, t := range a.Tags {
			switch {
			case finiteTag(t):
				if tag == "" {
					tag = t.Form
				}
			case t.Form == "ins.pl", strings.HasPrefix(t.Form, "imp."), strings.HasPrefix(t.Form, "pot."):
			default:
				return "", false
			}
		}
	}
	return tag, tag != ""
}

func (r *teller) finite(s *scene, i int) (string, bool) {
	t := s.tokens[i]
	if tag, ok := s.known[t.from]; ok {
		return tag, true
	}
	if tag, ok := toBe(t.key); ok {
		return tag, true
	}
	if at := slices.Index([]string{"en", "et", "ei", "emme", "ette", "eivät"}, strings.TrimSuffix(strings.TrimSuffix(t.key, "kä"), "kö")); at >= 0 {
		return "pres." + []string{"1sg", "2sg", "3sg", "1pl", "2pl", "3pl"}[at], true
	}
	if i > 0 && instructive(s.tokens[i-1].found, t.found) {
		return "", false
	}
	if tag, ok := certain(t.found); ok {
		return tag, true
	}
	tag := ""
	for _, a := range t.found {
		if j := slices.IndexFunc(a.Tags, finiteTag); j >= 0 {
			if slices.ContainsFunc(a.Tags, func(t morph.Tag) bool { return t.Form == "inf1" }) {
				return "", false
			}
			tag = a.Tags[j].Form
		}
	}
	if tag == "" {
		return "", false
	}
	from, to := r.clause(s, i)
	for k := from; k < to; k++ {
		if k == i {
			continue
		}
		u := s.tokens[k]
		if _, ok := toBe(u.key); ok || slices.Contains(negations, u.key) {
			return "", false
		}
		if _, ok := certain(u.found); ok {
			return "", false
		}
	}
	return tag, true
}

func (r *teller) mentionsSelf(s *scene) bool {
	for i, t := range s.tokens {
		if tag, ok := r.finite(s, i); ok && (strings.HasSuffix(tag, ".1sg") || strings.HasSuffix(tag, ".1pl")) {
			return true
		}
		if slices.ContainsFunc(t.found, func(a dict.Analysis) bool {
			rec, ok := r.ix.Rec(a.ID)
			return a.Endings.Possessive == "ni" || a.Endings.Possessive == "mme" || ok && rec.Pos&morph.Pron != 0 && (rec.Lemma == "minä" || rec.Lemma == "me")
		}) {
			return true
		}
	}
	return false
}

var deadly = []string{
	"syöpä", "keuhkosyöpä", "rintasyöpä", "sydänkohtaus", "sydäninfarkti", "infarkti", "aivoinfarkti", "flunssa", "korona", "influenssa", "kuume",
	"keuhkokuume", "tauti", "sairaus", "vanhuus", "nälkä", "jano", "nauru", "häpeä", "tylsyys", "suru", "ikävä", "kylmyys", "kateus", "myrkytys", "vamma",
}

func (r *teller) cause(s *scene) {
	if !s.traits["kuolema"] {
		return
	}
	for i := 1; i < len(s.tokens); i++ {
		lemma, _, ok := meant(r.ix, r.ex, s.tokens[i-1].text, s.tokens[i-1].found)
		if !ok || lemma != "kuolla" && lemma != "menehtyä" {
			continue
		}
		t := s.tokens[i]
		for _, a := range t.found {
			rec, ok := r.ix.Rec(a.ID)
			if !ok || a.Tags[0].Form != "ill.sg" {
				continue
			}
			to, after := "ine.sg", ""
			if slices.Contains(deadly, morph.Norm(rec.Lemma)) {
				to, after = "gen.sg", " takia"
			}
			all := r.ix.AllForms(a.ID)
			j := slices.IndexFunc(all, func(x morph.Tagged) bool { return x.Tag == morph.Tag{Form: to} })
			if j < 0 {
				continue
			}
			if w, ok := morph.Spell(all, all[j].Tag, all[j].Text, a.Endings); ok {
				s.text = s.text[:t.from] + w + after + s.text[t.to:]
				r.look(s)
			}
			return
		}
	}
}

func (r *teller) recall(s *scene) {
	for i, t := range s.tokens {
		tag, ok := r.finite(s, i)
		person, now := strings.CutPrefix(tag, "pres.")
		if ok && now && slices.ContainsFunc(t.found, func(a dict.Analysis) bool {
			return slices.Contains(a.Tags, morph.Tag{Form: tag}) && slices.Contains(a.Tags, morph.Tag{Form: "past." + person})
		}) {
			if s.known == nil {
				s.known = map[int]string{}
			}
			s.known[t.from] = "past." + person
		}
	}
}
