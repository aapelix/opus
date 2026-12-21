package spell

import (
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"unicode/utf16"

	"sana/internal/app"
)

func TestCost(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want int
	}{
		{"kissa", "kissa", 0},
		{"kisa", "kissa", 1},
		{"paiva", "päivä", 2},
		{"ksisa", "kissa", 2},
		{"talo", "talot", 2},
		{"talo", "kalo", 2},
		{"", "ab", 4},
	} {
		if got := cost(c.a, c.b); got != c.want {
			t.Errorf("cost(%q, %q) = %d, want %d", c.a, c.b, got, c.want)
		}
	}
}

func TestAccents(t *testing.T) {
	got := accents("paiva")
	if !slices.Contains(got, "päivä") || len(got) != 3 {
		t.Errorf("accents(paiva) = %v", got)
	}
	if got := accents("kissin"); got != nil {
		t.Errorf("accents(kissin) = %v", got)
	}
}

func TestSentenceStart(t *testing.T) {
	for text, want := range map[string]bool{
		"Matti":              true,
		"Hei. Matti":         true,
		"Hän sanoi: \"Matti": true,
		"rivi\n- Matti":      true,
		"ja Matti":           false,
		"(ja) Matti":         false,
	} {
		if got := sentenceStart(text, strings.LastIndex(text, "Matti")); got != want {
			t.Errorf("%q: %v", text, got)
		}
	}
}

func TestGlued(t *testing.T) {
	for text, want := range map[string]bool{
		"sana":                  false,
		"(sana)":                false,
		"'sana'":                false,
		"sana.":                 false,
		"x sana. Y":             false,
		"esimerkki.sana":        true,
		"sana@posti.fi":         true,
		"https://sana.fi/polku": true,
		"show'sana":             true,
		"12sana":                true,
		"sana- ja":              true,
	} {
		at := strings.Index(text, "sana")
		if got := glued(text, at, at+4); got != want {
			t.Errorf("%q: %v", text, got)
		}
	}
}

func TestVariants(t *testing.T) {
	for w, want := range map[string]string{
		"kielten":      "kielien",
		"ollessaan":    "ollessa",
		"käytetä":      "käytetään",
		"joitain":      "joitakin",
		"ympärilleen":  "ympärille",
		"voittaakseen": "voittaa",
		"romaaneja":    "romaaneita",
		"talokin":      "talo",
	} {
		if got := variants(w); !slices.Contains(got, want) {
			t.Errorf("variants(%s) = %v, lacks %s", w, got, want)
		}
	}
}

var loaded = sync.OnceValues(func() (*app.App, error) { return app.Open(os.Getenv("SANA_DATA")) })

func check(t *testing.T, text string) map[string]Issue {
	t.Helper()
	if os.Getenv("SANA_DATA") == "" {
		t.Skip("SANA_DATA not set")
	}
	a, err := loaded()
	if err != nil {
		t.Fatal(err)
	}
	units := utf16.Encode([]rune(text))
	out := map[string]Issue{}
	for _, i := range Check(a.Index, a.Suggest.Weight, text) {
		out[string(utf16.Decode(units[i.Start:i.End]))] = i
	}
	return out
}

func TestFinds(t *testing.T) {
	for _, c := range []struct{ text, word, kind, fix string }{
		{"Menin kauppan.", "kauppan", "typo", "kaupan"},
		{"Paiva oli kaunis.", "Paiva", "typo", "Päivä"},
		{"Se on jarjestelma.", "jarjestelma", "typo", "järjestelmä"},
		{"Ksisa söi.", "Ksisa", "typo", "Kissa"},
		{"Olen väsyny.", "väsyny", "typo", "väsynyt"},
		{"Ostin uuden puhelimmen.", "puhelimmen", "typo", "puhelimen"},
		{"Kirjasotojärjestelmä kaatui.", "Kirjasotojärjestelmä", "typo", "Kirjastojärjestelmä"},
		{"SUOMEN KILEI", "KILEI", "", ""},
		{"Söin ja ja join.", " ja", "repeat", ""},
		{"Tämä on kirjotus.", "kirjotus", "typo", "kirjoitus"},
	} {
		got := check(t, c.text)
		i, ok := got[c.word]
		switch {
		case c.kind == "" && ok:
			t.Errorf("%q: %s flagged: %+v", c.text, c.word, i)
		case c.kind != "" && !ok:
			t.Errorf("%q: %s not flagged: %+v", c.text, c.word, got)
		case c.kind != "" && (i.Kind != c.kind || c.fix != "" && i.Fixes[0] != c.fix):
			t.Errorf("%q: %s: %+v, want %s %q", c.text, c.word, i, c.kind, c.fix)
		}
	}
}

func TestPasses(t *testing.T) {
	for _, text := range []string{
		"Kotikaupunkini on kaunis, ja koirankopissakin oli tilaa.",
		"Hän sanoi ollessaan kotona, ettei häntä käytetä enää.",
		"Useimmat kielten opettajat ovat suurempia kuin suurimmat.",
		"Aiheuttamia ongelmia oli monia, eikä niitä ratkaistu nopeasti.",
		"Esim. tämä, jne. EU:n jäsenmaat 1990-luvulla, www.example.com ja mail@x.fi.",
		"Matti ja Virtanen asuvat suomenkielisessä kaupungissa kahteenkymmeneen asti.",
		"Sähkö-auto ja ylä- ja alapää sekä en, et ja eivätkä.",
		"Ruokaa ei ollut, joten söimme joitain eväitä.",
	} {
		if got := check(t, text); len(got) > 0 {
			t.Errorf("%q: %+v", text, got)
		}
	}
}
