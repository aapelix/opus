package app

import (
	"os"
	"reflect"
	"regexp"
	"strings"
	"sync"
	"testing"

	"sana/internal/thesaurus"
)

var loaded = sync.OnceValues(func() (*App, error) { return Open(os.Getenv("SANA_DATA")) })

func open(t *testing.T) *App {
	t.Helper()
	if os.Getenv("SANA_DATA") == "" {
		t.Skip("SANA_DATA not set")
	}
	a, err := loaded()
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func (a *App) tell(q thesaurus.Request) (string, thesaurus.Telling) {
	told := a.Funny.Rewrite(a.Thesaurus, a.Index, a.Examples, q)
	var b strings.Builder
	for _, p := range told.Pieces {
		if p.At < len(p.Options) {
			b.WriteString(p.Options[p.At])
		} else {
			b.WriteString(p.Text)
		}
	}
	return b.String(), told
}

var texts = []string{
	"Eilen kävin kaupassa ja ostin maitoa. Matkalla kotiin alkoi sataa, enkä löytänyt sateenvarjoa. Kun pääsin kotiin, kissa oli syönyt kinkun pöydältä. Olin todella vihainen, mutta en jaksanut siivota. Lopulta menin nukkumaan.",
	"Muistutus: hammaslääkäri tiistaina 14.3. klo 9.15. Peruuta aika viimeistään vuorokautta ennen.",
	"Suomi on tasavalta. Pääkaupunki on Helsinki, ja siellä asuu noin 680 000 ihmistä. Suomessa on yli 100 000 järveä. Suomi itsenäistyi vuonna 1917.",
	"Moi, tuletko Villen kanssa leffaan kello 18.30? Lippu maksaa 12,50 euroa!",
	"Kokous on perjantaina. Olen siellä kello 9.",
	"Keitä 500 g perunoita. Kuori ja paloittele ne. Sekoita joukkoon 2 dl kermaa.",
}

var facts = regexp.MustCompile(`\d[\d.,: ]*\d|\d`)

var settings = func() []thesaurus.Request {
	var out []thesaurus.Request
	for _, amount := range []int{-2, 0, 2} {
		for _, tone := range []int{-2, 0, 2} {
			for rude := -1; rude <= 1; rude++ {
				out = append(out, thesaurus.Request{Amount: amount, Tone: tone, Rude: rude})
			}
		}
	}
	return out
}()

func TestKeepsFacts(t *testing.T) {
	a := open(t)
	for _, q := range settings {
		for _, text := range texts {
			for seed := range uint64(20) {
				q.Text, q.Seed = text, seed
				got, _ := a.tell(q)
				for _, f := range append(facts.FindAllString(text, -1), "Helsinki", "Suomessa", "Villen", "perjantaina", "tiistaina") {
					if strings.Contains(text, f) && !strings.Contains(got, f) {
						t.Errorf("lost %q:\n%s", f, got)
					}
				}
				if strings.ContainsAny(got, "{}|") || strings.Contains(got, "  ") {
					t.Errorf("left a hole:\n%s", got)
				}
			}
		}
	}
}

func TestJokesAboutDeathToo(t *testing.T) {
	a := open(t)
	for _, q := range settings {
		ends := map[string]bool{}
		for seed := range uint64(60) {
			q.Text, q.Seed = "Vaimoni kuoli.", seed
			got, told := a.tell(q)
			for _, p := range told.Pieces {
				sad := strings.ToLower(p.Text)
				if !strings.Contains(sad, "kuol") && !strings.Contains(sad, "vaimo") {
					continue
				}
				if p.At >= len(p.Options) {
					t.Errorf("left %q alone: %s", p.Text, got)
				} else if strings.Contains(sad, "kuol") {
					ends[p.Options[p.At]] = true
				}
			}
		}
		if len(ends) < 15 {
			t.Errorf("only %d ways to die", len(ends))
		}
	}
}

func TestStaysInTheWritersVoice(t *testing.T) {
	a := open(t)
	for _, c := range []struct{ text, has string }{
		{"Mieheni kuoli syöpään.", " syövän takia"},
		{"Ukki kuoli kirjastoon.", " kirjastossa"},
		{"Anna ja Pekka menivät naimisiin.", "Anna ja Pekka menivät naimisiin"},
		{"Otin yhteyttä pankkiin.", "otin yhteyttä"},
		{"Kun söin, en jaksanut lukea.", "en jaksanut "},
	} {
		for seed := range uint64(40) {
			if got, _ := a.tell(thesaurus.Request{Text: c.text, Seed: seed}); !strings.Contains(strings.ToLower(got), strings.ToLower(c.has)) {
				t.Errorf("%q without %q: %s", c.text, c.has, got)
			}
		}
	}
}

func TestSettingsMatter(t *testing.T) {
	a := open(t)
	changes := func(q thesaurus.Request) (n int, all string) {
		for seed := range uint64(60) {
			q.Text, q.Seed = texts[0], seed
			got, told := a.tell(q)
			all += " " + strings.ToLower(got)
			for _, p := range told.Pieces {
				if p.At < len(p.Options) {
					n++
				}
			}
		}
		return n, all
	}
	before := 0
	for amount := -2; amount <= 2; amount++ {
		n, _ := changes(thesaurus.Request{Amount: amount})
		if n <= before {
			t.Errorf("amount %d changes %d places, the one below %d", amount, n, before)
		}
		before = n
	}
	swearing := regexp.MustCompile(`pers[ei]|paska|helvet|perkele|saatana`)
	if _, all := changes(thesaurus.Request{Amount: 2, Rude: -1}); swearing.MatchString(all) {
		t.Errorf("swears when told not to: %s", swearing.FindString(all))
	}
	if _, all := changes(thesaurus.Request{Amount: 2, Rude: 1}); !swearing.MatchString(all) {
		t.Error("never swears when told to")
	}
	_, casual := changes(thesaurus.Request{Tone: -2})
	_, grand := changes(thesaurus.Request{Tone: 2})
	if !strings.Contains(casual, "himaan") || strings.Contains(grand, "himaan") || !strings.Contains(grand, "kotilieden") || strings.Contains(casual, "kotilieden") {
		t.Error("the tones mix")
	}
}

func TestRepeatsOnlyOnRequest(t *testing.T) {
	a := open(t)
	q := thesaurus.Request{Text: texts[0], Seed: 42}
	_, first := a.tell(q)
	_, again := a.tell(q)
	if !reflect.DeepEqual(first, again) {
		t.Error("the same seed gave another telling")
	}
	counts := map[string]int{}
	for seed := range uint64(10) {
		q.Seed = seed
		_, told := a.tell(q)
		q.Seen = append(told.Told, q.Seen...)
		for _, p := range told.Pieces {
			if p.Text == "" && p.At < len(p.Options) && strings.HasSuffix(p.Options[p.At], ".") {
				counts[p.Options[p.At]]++
			}
		}
	}
	for line, k := range counts {
		if k > 1 {
			t.Errorf("said %d times in 10: %s", k, line)
		}
	}
}

func TestSurvivesOddText(t *testing.T) {
	a := open(t)
	for _, text := range []string{"", " ", "?", "...", "- a\n- b\n\n\n", "😀😀", "HEI KAIKKI!!! TULKAA SYÖMÄÄN!!!", "\"", "minun", "Minun.", "{asia} {kissa:par}", strings.Repeat("Söin kalaa. ", 800)} {
		for _, q := range settings {
			q.Text = text
			a.tell(q)
		}
	}
}
