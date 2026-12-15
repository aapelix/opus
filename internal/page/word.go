package page

import (
	"slices"
	"strconv"
	"strings"

	"sana/internal/app"
	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/etym"
	"sana/internal/morph"
	"sana/internal/rhymes"
	"sana/internal/senses"
)

type Row struct {
	Label string   `json:"label"`
	Cells []string `json:"cells"`
}

type Table struct {
	Title string   `json:"title"`
	Cols  []string `json:"cols"`
	Rows  []Row    `json:"rows"`
}

type Panel struct {
	Label  string  `json:"label"`
	Tables []Table `json:"tables"`
}

type Source struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type Entry struct {
	Pos    string        `json:"pos"`
	Types  string        `json:"types"`
	Labels []string      `json:"labels"`
	Source *Source       `json:"source"`
	Panels []Panel       `json:"panels"`
	Wikt   []senses.Wikt `json:"wikt"`
}

type PartView struct {
	Surface string  `json:"surface"`
	Lemma   string  `json:"lemma"`
	Def     *string `json:"def"`
}

type WordPage struct {
	Lemma     string         `json:"lemma"`
	Form      string         `json:"form"`
	Syllables string         `json:"syllables"`
	Entries   []Entry        `json:"entries"`
	Parts     []PartView     `json:"parts"`
	Corpus    []corpus.Ex    `json:"corpus"`
	Rhymes    []rhymes.Group `json:"rhymes"`
	Origins   []etym.Origin  `json:"origins"`
}

type Hit struct {
	Lemma string `json:"lemma"`
	Form  string `json:"form"`
	Pos   string `json:"pos"`
	Def   string `json:"def"`
}

type Redirect struct {
	Redirect string `json:"redirect"`
}

type SearchPage struct {
	Q     string     `json:"q"`
	Note  string     `json:"note"`
	Hits  []Hit      `json:"hits"`
	Parts []PartView `json:"parts"`
}

type Suggestion struct {
	W string `json:"w"`
	D string `json:"d"`
}

var cases = [12][3]string{
	{"nom.sg", "nom.pl", "nominatiivi"},
	{"gen.sg", "gen.pl", "genetiivi"},
	{"par.sg", "par.pl", "partitiivi"},
	{"ess.sg", "ess.pl", "essiivi"},
	{"tra.sg", "tra.pl", "translatiivi"},
	{"ine.sg", "ine.pl", "inessiivi"},
	{"ela.sg", "ela.pl", "elatiivi"},
	{"ill.sg", "ill.pl", "illatiivi"},
	{"ade.sg", "ade.pl", "adessiivi"},
	{"abl.sg", "abl.pl", "ablatiivi"},
	{"all.sg", "all.pl", "allatiivi"},
	{"abe.sg", "abe.pl", "abessiivi"},
}

var (
	persons   = [7]string{"minä", "sinä", "hän", "me", "te", "he", "passiivi"}
	commanded = [6]string{"sinä", "hän", "me", "te", "he", "passiivi"}
	tenses    = []string{"preesens", "imperfekti", "perfekti", "pluskvamperfekti"}
	posNames  = [...]struct {
		bit  uint16
		name string
	}{
		{morph.Subst, "substantiivi"}, {morph.Adj, "adjektiivi"}, {morph.Verb, "verbi"}, {morph.Adv, "adverbi"},
		{morph.Interj, "interjektio"}, {morph.Pron, "pronomini"}, {morph.Num, "numeraali"},
		{morph.Conj, "konjunktio"}, {morph.Prep, "prepositio"}, {morph.Postp, "postpositio"},
		{morph.Abbr, "lyhenne"}, {morph.Neg, "kieltoverbi"},
	}
	labelNames = [7]string{"vanhentunut", "vanhahtava", "murteellinen", "arkinen", "slangia", "harvinainen", "runollinen"}
)

func PosNames(pos uint16) string {
	var out []string
	for _, p := range posNames {
		if pos&p.bit != 0 {
			out = append(out, p.name)
		}
	}
	return strings.Join(out, ", ")
}

func labelsOf(labels uint8) []string {
	out := []string{}
	for i, l := range morph.Labels {
		if labels&l.Bit != 0 {
			out = append(out, labelNames[i])
		}
	}
	return out
}

func sourceOf(s uint8) *Source {
	switch s {
	case morph.Wikt:
		return &Source{"englanninkielisestä Wikisanakirjasta", "https://en.wiktionary.org"}
	case morph.VKS:
		return &Source{"Vanhan kirjasuomen sanakirjasta", "https://kaino.kotus.fi/vks/"}
	case morph.SMS:
		return &Source{"Suomen murteiden sanakirjasta", "https://kaino.kotus.fi/sms/"}
	}
	return nil
}

func FirstDef(a *app.App, lemma string) (string, bool) {
	for _, id := range a.Index.ByLemma(lemma) {
		for _, w := range a.Senses.Get(int(id)) {
			for _, s := range w.Senses {
				if s.Kind == "def" && s.Text != "" {
					return s.Text, true
				}
			}
		}
	}
	return "", false
}

func Short(s string, n int) string {
	if morph.Runes(s) <= n {
		return s
	}
	c := morph.TakeRunes(s, n)
	if i := strings.LastIndexByte(c, ' '); i >= 0 {
		c = c[:i]
	}
	return strings.TrimRight(c, ",;: ") + "…"
}

func partViews(a *app.App, parts []dict.Part) []PartView {
	out := make([]PartView, len(parts))
	for i, p := range parts {
		out[i] = PartView{Surface: p.Surface, Lemma: p.Lemma}
		if d, ok := FirstDef(a, p.Lemma); ok {
			out[i].Def = &d
		}
	}
	return out
}

func PathEscape(s string) string {
	var b strings.Builder
	for i := range len(s) {
		c := s[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' {
			b.WriteByte(c)
		} else {
			b.WriteString("%" + strings.ToUpper(strconv.FormatUint(uint64(c)|0x100, 16)[1:]))
		}
	}
	return b.String()
}

type cells = [][]string

func table(title string, cols []string, rows []string, cs []cells) Table {
	t := Table{Title: title, Cols: cols, Rows: []Row{}}
	for i, label := range rows {
		r := Row{Label: label, Cells: make([]string, len(cs[i]))}
		any := false
		for j, c := range cs[i] {
			r.Cells[j] = strings.Join(c, ", ")
			any = any || r.Cells[j] != ""
		}
		if any {
			t.Rows = append(t.Rows, r)
		}
	}
	return t
}

func notEmpty(ts ...Table) []Table {
	return slices.DeleteFunc(ts, func(t Table) bool { return len(t.Rows) == 0 })
}

func all(forms morph.Out, tag string) []string {
	var v []string
	for _, f := range forms {
		if f.Tag == tag && !slices.Contains(v, f.Text) {
			v = append(v, f.Text)
		}
	}
	return v
}

func nounTables(forms morph.Out) []Table {
	var labels []string
	var cs []cells
	for _, c := range cases {
		labels = append(labels, c[2])
		cs = append(cs, cells{all(forms, c[0]), all(forms, c[1])})
	}
	labels = append(labels, "instruktiivi")
	cs = append(cs, cells{nil, all(forms, "ins.pl")})
	if len(all(forms, "ess.pl")) > 0 && len(all(forms, "acc.sg")) == 0 {
		labels = append(labels, "komitatiivi")
		cs = append(cs, cells{nil, morph.Possessive(forms, "com.pl", "nsa")})
	}
	labels = append(labels, "akkusatiivi")
	cs = append(cs, cells{all(forms, "acc.sg"), all(forms, "acc.pl")})
	return notEmpty(table("", []string{"yksikkö", "monikko"}, labels, cs))
}

func comparisonTable(lemma string, c morph.Comparison) Table {
	return table("Vertailu", []string{"positiivi", "komparatiivi", "superlatiivi"}, []string{"adjektiivi", "adverbi"}, []cells{
		{{lemma}, c.Comparative, c.Superlative},
		{c.Adverb, c.AdverbComparative, c.AdverbSuperlative},
	})
}

func possessiveTables(forms morph.Out) []Table {
	cols := []string{"minun", "sinun", "hänen, heidän", "meidän", "teidän"}
	of := func(tag string) [][]string {
		out := make([][]string, len(morph.Owners))
		for i, o := range morph.Owners {
			out[i] = morph.Possessive(forms, tag, o)
		}
		return out
	}
	var labels []string
	var sg, pl []cells
	for _, c := range cases {
		labels = append(labels, c[2])
		sg = append(sg, of(c[0]))
		pl = append(pl, of(c[1]))
	}
	pl = append(pl, of("com.pl"))
	return notEmpty(
		table("Yksikkö", cols, labels, sg),
		table("Monikko", cols, append(slices.Clip(labels), "komitatiivi"), pl),
	)
}

func one(title string, labels []string, cs [][]string) Table {
	rows := make([]cells, len(cs))
	for i, c := range cs {
		rows[i] = cells{c}
	}
	return table(title, []string{""}, labels, rows)
}

func moodTable(title string, f func(p int) cells) Table {
	cs := make([]cells, 7)
	for p := range 7 {
		cs[p] = f(p)
	}
	return table(title, []string{"preesens", "perfekti"}, persons[:], cs)
}

func negativeTables(forms morph.Out) []Table {
	no := func(m morph.Mood, p int) []string { return morph.Negative(forms, m, p) }
	noPerf := func(m morph.Mood, p int) []string { return morph.NegativePerfect(forms, m, p) }
	ind := make([]cells, 7)
	for p := range 7 {
		ind[p] = cells{no(morph.Present, p), no(morph.PastMood, p), noPerf(morph.Present, p), noPerf(morph.PastMood, p)}
	}
	mood := func(title string, m morph.Mood) Table {
		return moodTable(title, func(p int) cells { return cells{no(m, p), noPerf(m, p)} })
	}
	imp := make([][]string, 6)
	for p := range 6 {
		imp[p] = morph.NegativeImperative(forms, p)
	}
	return notEmpty(
		table("Indikatiivi", tenses, persons[:], ind),
		mood("Konditionaali", morph.Conditional),
		mood("Potentiaali", morph.Potential),
		one("Imperatiivi", commanded[:], imp),
	)
}

func verbTables(t *morph.Tables, forms morph.Out) []Table {
	get := func(tag string) []string { return all(forms, tag) }
	perf := func(m morph.Mood, p int) []string { return morph.Perfect(t, forms, m, p) }
	ind := make([]cells, 7)
	for p := range 7 {
		ind[p] = cells{get(morph.Pres[p]), get(morph.Past[p]), perf(morph.Present, p), perf(morph.PastMood, p)}
	}
	mood := func(title string, tags [7]string, m morph.Mood) Table {
		return moodTable(title, func(p int) cells { return cells{get(tags[p]), perf(m, p)} })
	}
	imp := make([][]string, 6)
	for p := range 6 {
		imp[p] = get(morph.Imp[p])
	}
	return notEmpty(
		table("Indikatiivi", tenses, persons[:], ind),
		mood("Konditionaali", morph.Cond, morph.Conditional),
		mood("Potentiaali", morph.Pot, morph.Potential),
		one("Imperatiivi", commanded[:], imp),
		one("Infinitiivit", []string{
			"1. infinitiivi", "1. pitkä muoto (hän)", "2. inessiivi", "2. instruktiivi", "2. passiivi",
			"3. inessiivi", "3. elatiivi", "3. illatiivi", "3. adessiivi", "3. abessiivi", "3. instruktiivi",
			"4. infinitiivi", "5. infinitiivi (hän)",
		}, [][]string{
			get("inf1"), morph.LongInfinitive(forms), get("inf2.ine"), get("inf2.ins"), get("inf2.pass"),
			get("inf3.ine"), get("inf3.ela"), get("inf3.ill"), get("inf3.ade"), get("inf3.abe"), get("inf3.ins"),
			get("inf4"), morph.FifthInfinitive(forms),
		}),
		one("Partisiipit", []string{
			"nykyisyys, aktiivi", "nykyisyys, passiivi", "menneisyys, aktiivi", "menneisyys, passiivi",
			"agenttipartisiippi", "kielteinen partisiippi",
		}, [][]string{
			get("pcp.pres.act"), get("pcp.pres.pass"), get("pcp.past.act"), get("pcp.past.pass"),
			get("pcp.agent"), get("pcp.neg"),
		}),
	)
}

func types(specs [3]morph.Spec) string {
	var out []string
	for _, s := range specs {
		if s.TN == 0 {
			continue
		}
		t := strconv.Itoa(int(s.TN))
		if s.AV != 0 {
			t += "*" + string(rune(s.AV))
		}
		out = append(out, t)
	}
	return strings.Join(out, ", ")
}

func Word(a *app.App, lemma, muoto string) (WordPage, bool) {
	ix := a.Index
	examples := a.Examples.Get(lemma)
	shownSenses := map[string]bool{}
	var p WordPage
	anyWikt := false
	ids := ix.ByLemma(lemma)
	for _, id := range ids {
		r, forms, ok := ix.Paradigm(id)
		if !ok {
			continue
		}
		if p.Lemma == "" {
			p.Lemma = r.Lemma
		}
		verb := slices.ContainsFunc(r.Specs[:], func(s morph.Spec) bool { return s.TN >= 52 && s.TN <= 78 })
		var panels []Panel
		switch {
		case len(forms) <= 1:
		case verb:
			for _, t := range verbTables(ix.Tables, forms) {
				panels = append(panels, Panel{t.Title, []Table{t}})
			}
			panels = append(panels, Panel{"Kielteiset", negativeTables(forms)})
		default:
			panels = append(panels, Panel{"Sijamuodot", nounTables(forms)})
			if r.Pos&morph.Adj != 0 {
				if c, ok := morph.Compare(forms, r.Lemma, r.Cut, r.Specs); ok {
					panels = append(panels, Panel{"Vertailu", notEmpty(comparisonTable(r.Lemma, c))})
				}
			}
			if r.Pos == 0 || r.Pos&morph.Subst != 0 {
				panels = append(panels, Panel{"Omistusmuodot", possessiveTables(forms)})
			}
		}
		panels = slices.DeleteFunc(panels, func(p Panel) bool { return len(p.Tables) == 0 })
		if panels == nil {
			panels = []Panel{}
		}
		wikt := a.Senses.Get(int(id))
		anyWikt = anyWikt || len(wikt) > 0
		for wi := range wikt {
			for si := range wikt[wi].Senses {
				s := &wikt[wi].Senses[si]
				s.Corpus = []corpus.Ex{}
				if s.Kind != "def" {
					continue
				}
				key := senses.Key(s.Text)
				shownSenses[key] = true
				for _, x := range examples {
					if x.Sense == key {
						s.Corpus = append(s.Corpus, x)
					}
				}
			}
		}
		if wikt == nil {
			wikt = []senses.Wikt{}
		}
		p.Entries = append(p.Entries, Entry{PosNames(r.Pos), types(r.Specs), labelsOf(r.Labels), sourceOf(r.Source), panels, wikt})
	}
	if len(p.Entries) == 0 {
		return p, false
	}
	p.Parts = []PartView{}
	if !anyWikt {
		for _, id := range ids {
			if parts := ix.PartsOfEntry(id); parts != nil {
				p.Parts = partViews(a, parts)
				break
			}
		}
	}
	if s := ix.Syllables(ids[0]); len(s) > 1 {
		p.Syllables = strings.NewReplacer("-·", "-", " ·", " ").Replace(strings.Join(s, "·"))
	}
	p.Corpus = []corpus.Ex{}
	for _, x := range examples {
		if x.Sense == "" || !shownSenses[x.Sense] {
			p.Corpus = append(p.Corpus, x)
		}
	}
	p.Rhymes = a.Rhymes.Of(ix, ids[0])
	p.Origins = a.Etym.Get(p.Lemma)
	if len(p.Origins) == 0 {
		for _, id := range ids {
			if parts := ix.PartsOfEntry(id); len(parts) > 1 {
				last := parts[len(parts)-1].Lemma
				for _, o := range a.Etym.Get(last) {
					if o.Via == "" {
						o.Via = last
					}
					p.Origins = append(p.Origins, o)
				}
				break
			}
		}
	}
	if muoto != "" && slices.ContainsFunc(ix.Exact(muoto), func(h dict.Hit) bool { return h.Lemma == p.Lemma && h.Form != h.Lemma }) {
		p.Form = muoto
	}
	return p, true
}

func Search(a *app.App, q string) (SearchPage, string) {
	ix := a.Index
	q = strings.TrimSpace(q)
	if hits := ix.Exact(q); len(hits) == 1 && len(ix.ByLemma(hits[0].Lemma)) > 0 {
		to := "/w/" + PathEscape(hits[0].Lemma)
		if hits[0].Form != hits[0].Lemma {
			to += "?muoto=" + PathEscape(hits[0].Form)
		}
		return SearchPage{}, to
	}
	hits, note := ix.Search(q)
	p := SearchPage{Q: q, Note: note, Hits: make([]Hit, len(hits))}
	for i, h := range hits {
		var pos string
		if r, ok := ix.Rec(h.ID); ok {
			pos = PosNames(r.Pos)
		}
		def, _ := FirstDef(a, h.Lemma)
		if def != "" {
			def = Short(def, 140)
		}
		p.Hits[i] = Hit{h.Lemma, h.Form, pos, def}
	}
	p.Parts = partViews(a, ix.PartsOfUnknown(q))
	if len(hits) == 0 && len(p.Parts) > 0 {
		p.Note = ""
	}
	return p, ""
}

func Suggest(a *app.App, q string) []Suggestion {
	words := a.Suggest.For(a.Index, q)
	out := make([]Suggestion, len(words))
	for i, w := range words {
		d, _ := FirstDef(a, w)
		if d != "" {
			d = Short(d, 64)
		}
		out[i] = Suggestion{w, d}
	}
	return out
}
