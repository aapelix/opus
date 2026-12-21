package page

import (
	"slices"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"sana/internal/app"
	"sana/internal/morph"
	"sana/internal/thesaurus"
)

// Reading is one dictionary word a word of a text can be, and the forms of it
// the word can be.
type Reading struct {
	Lemma string   `json:"lemma"`
	Pos   string   `json:"pos,omitempty"`
	Forms []string `json:"forms,omitempty"`
	Def   string   `json:"def,omitempty"`
}

// Found is what is known of one word of a text: its readings, or failing
// those the parts of a compound it seems to be.
type Found struct {
	Word     string     `json:"word"`
	Readings []Reading  `json:"readings"`
	Parts    []PartView `json:"parts,omitempty"`
}

// ReadPage is a text read word by word. Each of Words is where a word starts
// and ends in the text, counted in UTF-16 code units as JavaScript counts
// them, and which of Found it is.
type ReadPage struct {
	Words [][3]int `json:"words"`
	Found []Found  `json:"found"`
}

const readDef = 160

// Read reads every word of a text.
func Read(a *app.App, text string) ReadPage {
	p := ReadPage{Words: [][3]int{}, Found: []Found{}}
	seen := map[string]int{}
	at, units := 0, 0
	unitsAt := func(to int) int {
		for at < to {
			r, n := utf8.DecodeRuneInString(text[at:])
			at += n
			units += utf16.RuneLen(r)
		}
		return units
	}
	for _, w := range thesaurus.Words(text) {
		word := text[w[0]:w[1]]
		key := morph.Norm(word)
		i, ok := seen[key]
		if !ok {
			i = len(p.Found)
			seen[key] = i
			p.Found = append(p.Found, readWord(a, key))
		}
		from := unitsAt(w[0])
		p.Words = append(p.Words, [3]int{from, unitsAt(w[1]), i})
	}
	return p
}

func readWord(a *app.App, key string) Found {
	ix := a.Index
	f := Found{Word: key, Readings: []Reading{}}
	add := func(id uint32, form string) {
		r, ok := ix.Rec(id)
		if !ok {
			return
		}
		pos := PosNames(r.Pos)
		i := slices.IndexFunc(f.Readings, func(x Reading) bool { return x.Lemma == r.Lemma && x.Pos == pos })
		if i < 0 {
			i = len(f.Readings)
			f.Readings = append(f.Readings, Reading{Lemma: r.Lemma, Pos: pos})
		}
		if form != "" && !slices.Contains(f.Readings[i].Forms, form) {
			f.Readings[i].Forms = append(f.Readings[i].Forms, form)
		}
	}
	for _, an := range ix.Analyse(key) {
		r, _ := ix.Rec(an.ID)
		for _, t := range an.Tags {
			add(an.ID, FormName(t, an.Endings, key, r.Lemma))
		}
	}
	if len(f.Readings) == 0 {
		for _, id := range ix.Lookup(key) {
			r, _ := ix.Rec(id)
			tagged := false
			for _, x := range ix.AllForms(id) {
				if morph.Norm(x.Text) == key {
					add(id, FormName(x.Tag, morph.Endings{}, key, r.Lemma))
					tagged = true
				}
			}
			if !tagged {
				add(id, "")
			}
		}
	}
	for i := range f.Readings {
		if d, ok := FirstDef(a, f.Readings[i].Lemma); ok && d != "" {
			f.Readings[i].Def = Short(d, readDef)
		}
	}
	if len(f.Readings) == 0 {
		f.Parts = partViews(a, ix.PartsOfUnknown(key))
	}
	return f
}

var (
	caseNames = map[string]string{
		"nom": "nominatiivi", "gen": "genetiivi", "par": "partitiivi", "acc": "akkusatiivi",
		"ess": "essiivi", "tra": "translatiivi", "ine": "inessiivi", "ela": "elatiivi",
		"ill": "illatiivi", "ade": "adessiivi", "abl": "ablatiivi", "all": "allatiivi",
		"abe": "abessiivi", "ins": "instruktiivi", "com": "komitatiivi",
	}
	numbers = map[string]string{"sg": "yksikkö", "pl": "monikko"}
	moods   = map[string]string{
		"pres": "preesens", "past": "imperfekti", "cond": "konditionaali", "pot": "potentiaali", "imp": "imperatiivi",
	}
	whoNames = map[string]string{
		"1sg": "minä", "2sg": "sinä", "3sg": "hän", "1pl": "me", "2pl": "te", "3pl": "he", "pass": "passiivi",
	}
	participles = map[string]string{
		"pcp.pres.act":  "partisiippi, nykyisyys, aktiivi",
		"pcp.pres.pass": "partisiippi, nykyisyys, passiivi",
		"pcp.past.act":  "partisiippi, menneisyys, aktiivi",
		"pcp.past.pass": "partisiippi, menneisyys, passiivi",
		"pcp.agent":     "agenttipartisiippi",
		"pcp.neg":       "kielteinen partisiippi",
	}
	ownerNames = map[string]string{"ni": "minun", "si": "sinun", "nsa": "hänen, heidän", "mme": "meidän", "nne": "teidän"}
)

// caseName names a case and number tag such as "ine.sg".
func caseName(tag string) (string, bool) {
	c, n, _ := strings.Cut(tag, ".")
	name, ok := caseNames[c]
	if !ok {
		return "", false
	}
	if num, ok := numbers[n]; ok && c != "ins" && c != "com" {
		name += ", " + num
	}
	return name, true
}

// verbName names a tag of a verb, such as "past.3sg" or "inf3.ill".
func verbName(tag string) (string, bool) {
	if name, ok := participles[tag]; ok {
		return name, true
	}
	head, rest, _ := strings.Cut(tag, ".")
	if mood, ok := moods[head]; ok {
		if who, ok := whoNames[rest]; ok {
			return mood + ", " + who, true
		}
		return "", false
	}
	if len(head) == 4 && strings.HasPrefix(head, "inf") {
		n := head[3:] + ". infinitiivi"
		switch {
		case rest == "":
			return n, true
		case rest == "pass":
			return n + ", passiivi", true
		case caseNames[rest] != "":
			return n + "n " + caseNames[rest], true
		}
	}
	return "", false
}

// FormName says in Finnish which form of lemma the word is: for example
// "inessiivi, yksikkö" with "omistusliite -ni (minun)".
func FormName(t morph.Tag, e morph.Endings, word, lemma string) string {
	if e.Possessive == "" && e.Clitic == "" && t.Case == "" && (t.Form == "nom.sg" || t.Form == "inf1") && morph.Norm(word) == morph.Norm(lemma) {
		return "perusmuoto"
	}
	name, ok := caseName(t.Form)
	if !ok {
		name, ok = verbName(t.Form)
	}
	if !ok {
		name = t.Form
	}
	if t.Case != "" && t.Case != "nom.sg" {
		if c, ok := caseName(t.Case); ok {
			name += ", " + c
		}
	}
	if e.Possessive != "" {
		end := e.Possessive
		if end == "nsa" && strings.ContainsAny(word, "äöy") && !strings.ContainsAny(word, "aou") {
			end = "nsä"
		}
		name += ", omistusliite -" + end
		if who := ownerNames[e.Possessive]; who != "" {
			name += " (" + who + ")"
		}
	}
	if e.Clitic != "" {
		end := e.Clitic
		if front := morph.Harmony(false, end); strings.HasSuffix(morph.Norm(word), front) {
			end = front
		}
		name += ", liitepartikkeli -" + end
	}
	return name
}
