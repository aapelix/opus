package morph

import (
	"slices"
	"strings"
	"testing"
)

var tables = NewTables()

func TestInflectsByType(t *testing.T) {
	for _, c := range []struct {
		lemma     string
		tn        uint8
		av        byte
		tag, form string
	}{
		{"nukkua", 52, 'A', "pres.1sg", "nukun"},
		{"nukkua", 52, 'A', "pres.3sg", "nukkuu"},
		{"liukua", 52, 'D', "pres.1sg", "liu'un"},
		{"viedä", 64, 0, "past.3sg", "vei"},
		{"lyödä", 64, 0, "past.3sg", "löi"},
		{"juoda", 64, 0, "past.3sg", "joi"},
		{"myydä", 63, 0, "past.3sg", "myi"},
		{"jäädä", 63, 0, "past.3sg", "jäi"},
		{"saada", 63, 0, "past.3sg", "sai"},
		{"hylätä", 73, 'D', "pres.1sg", "hylkään"},
		{"maata", 73, 'D', "past.3sg", "makasi"},
		{"koota", 74, 'D', "pres.1sg", "kokoan"},
		{"paeta", 72, 'D', "pres.3sg", "pakenee"},
		{"olla", 67, 0, "pres.3sg", "on"},
		{"seistä", 66, 0, "past.3sg", "seisoi"},
		{"seistä", 66, 0, "pres.pass", "seistään"},
		{"pro", 18, 0, "gen.pl", "proiden"},
		{"paras", 41, 0, "gen.sg", "parhaan"},
		{"korsi", 28, 'K', "gen.sg", "korren"},
		{"korsi", 28, 'K', "par.sg", "kortta"},
		{"jälsi", 28, 'I', "nom.pl", "jället"},
		{"kynsi", 28, 'J', "gen.sg", "kynnen"},
		{"paras", 41, 0, "par.pl", "parhaita"},
		{"paras", 41, 0, "par.sg", "parasta"},
		{"toimenpide", 48, 'F', "par.sg", "toimenpidettä"},
		{"maa", 18, 0, "gen.pl", "maiden"},
		{"kaunis", 41, 0, "gen.sg", "kauniin"},
		{"kirves", 41, 0, "ill.sg", "kirveeseen"},
		{"hidas", 41, 'F', "gen.sg", "hitaan"},
		{"ruis", 41, 'D', "gen.sg", "rukiin"},
		{"varas", 41, 'D', "par.pl", "varkaita"},
		{"koe", 48, 'D', "gen.sg", "kokeen"},
		{"lahje", 48, 'L', "gen.sg", "lahkeen"},
		{"tytär", 32, 'C', "gen.sg", "tyttären"},
		{"ydin", 33, 'F', "gen.sg", "ytimen"},
		{"soitin", 33, 'C', "par.pl", "soittimia"},
		{"kannel", 49, 'J', "gen.sg", "kantelen"},
		{"aika", 9, 'D', "gen.sg", "ajan"},
		{"poika", 10, 'D', "ine.pl", "pojissa"},
		{"taika", 9, 'D', "gen.sg", "taian"},
		{"vaaka", 9, 'D', "gen.sg", "vaa'an"},
		{"reikä", 10, 'D', "ine.pl", "rei'issä"},
		{"koko", 1, 'D', "gen.sg", "koon"},
		{"blues", 5, 0, "gen.sg", "bluesin"},
		{"internet", 5, 0, "ine.sg", "internetissä"},
		{"housut", 1, 0, "nom.pl", "housut"},
		{"housut", 1, 0, "par.pl", "housuja"},
		{"sakset", 7, 0, "ine.pl", "saksissa"},
		{"häät", 18, 0, "ill.pl", "häihin"},
		{"tikkaat", 41, 'A', "par.pl", "tikkaita"},
		{"hohtimet", 33, 'F', "ade.pl", "hohtimilla"},
		{"avajaiset", 38, 0, "ine.pl", "avajaisissa"},
		{"urut", 1, 'D', "par.pl", "urkuja"},
	} {
		got := of(Forms(tables, c.lemma, Spec{TN: c.tn, AV: c.av}), c.tag)
		if !slices.Contains(got, c.form) {
			t.Errorf("%s %s: %v, not %s", c.lemma, c.tag, got, c.form)
		}
	}
}

func TestWeakInfinitive(t *testing.T) {
	for _, c := range []struct {
		lemma              string
		tn                 uint8
		av                 byte
		pres, past, passiv string
	}{
		{"ajatella", 67, 'C', "ajattelen", "ajatteli", "ajatellaan"},
		{"valehdella", 67, 'F', "valehtelen", "valehteli", "valehdellaan"},
		{"rangaista", 66, 'G', "rankaisen", "rankaisi", "rangaistaan"},
		{"startata", 73, 'C', "starttaan", "starttasi", "startataan"},
		{"kävellä", 67, 0, "kävelen", "käveli", "kävellään"},
	} {
		fs := Forms(tables, c.lemma, Spec{TN: c.tn, AV: c.av})
		if g := of(fs, "pres.1sg")[0]; g != c.pres {
			t.Errorf("%s pres %s", c.lemma, g)
		}
		if g := of(fs, "past.3sg")[0]; g != c.past {
			t.Errorf("%s past %s", c.lemma, g)
		}
		if g := of(fs, "pres.pass")[0]; g != c.passiv {
			t.Errorf("%s pass %s", c.lemma, g)
		}
	}
}

func TestPossessive(t *testing.T) {
	for _, c := range []struct {
		lemma            string
		tn               uint8
		av               byte
		tag, owner, form string
	}{
		{"talo", 1, 0, "nom.sg", "ni", "taloni"},
		{"talo", 1, 0, "ine.sg", "nsa", "talossaan"},
		{"talo", 1, 0, "com.pl", "nsa", "taloineen"},
		{"talo", 1, 0, "com.pl", "ni", "taloineni"},
		{"katu", 1, 'F', "gen.sg", "si", "katusi"},
		{"katu", 1, 'F', "ade.sg", "si", "kadullasi"},
		{"vesi", 27, 0, "nom.sg", "mme", "vetemme"},
		{"koira", 10, 0, "ill.sg", "nsa", "koiraansa"},
		{"koira", 10, 0, "tra.sg", "nne", "koiraksenne"},
		{"housut", 1, 0, "nom.pl", "ni", "housuni"},
		{"sakset", 7, 0, "nom.pl", "nsa", "saksensa"},
	} {
		got := Possessive(Forms(tables, c.lemma, Spec{TN: c.tn, AV: c.av}), c.tag, c.owner)
		if !slices.Equal(got, []string{c.form}) {
			t.Errorf("%s %s %s: %v", c.lemma, c.tag, c.owner, got)
		}
	}
}

func eq(t *testing.T, got []string, want ...string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Errorf("%v, want %v", got, want)
	}
}

func TestNegativesAndPerfects(t *testing.T) {
	o := Forms(tables, "puhua", Spec{TN: 52})
	eq(t, Negative(o, Present, 0), "en puhu")
	eq(t, Negative(o, Present, 6), "ei puhuta")
	eq(t, Negative(o, PastMood, 1), "et puhunut")
	eq(t, Negative(o, PastMood, 5), "eivät puhuneet")
	eq(t, Negative(o, PastMood, 6), "ei puhuttu")
	eq(t, Negative(o, Conditional, 6), "ei puhuttaisi")
	eq(t, Negative(o, Potential, 2), "ei puhune")
	eq(t, Negative(o, Potential, 6), "ei puhuttane")
	eq(t, Perfect(tables, o, Present, 2), "on puhunut")
	eq(t, Perfect(tables, o, PastMood, 3), "olimme puhuneet")
	eq(t, Perfect(tables, o, Conditional, 6), "olisi puhuttu")
	eq(t, Perfect(tables, o, Potential, 0), "lienen puhunut")
	eq(t, NegativePerfect(o, PastMood, 4), "ette olleet puhuneet")
	eq(t, NegativeImperative(o, 0), "älä puhu")
	eq(t, NegativeImperative(o, 3), "älkää puhuko")
	eq(t, NegativeImperative(o, 5), "älköön puhuttako")
	eq(t, LongInfinitive(o), "puhuakseen")
	eq(t, FifthInfinitive(o), "puhumaisillaan")
	o = Forms(tables, "nukkua", Spec{TN: 52, AV: 'A'})
	eq(t, Negative(o, Present, 0), "en nuku")
	eq(t, Negative(o, Present, 6), "ei nukuta")
	eq(t, Negative(Forms(tables, "tehdä", Spec{TN: 71}), Present, 6), "ei tehdä")
}

func TestCompares(t *testing.T) {
	for _, c := range []struct {
		lemma      string
		tn         uint8
		av         byte
		more, most string
	}{
		{"suuri", 26, 0, "suurempi", "suurin"},
		{"vanha", 9, 0, "vanhempi", "vanhin"},
		{"mukava", 10, 0, "mukavampi", "mukavin"},
		{"kaunis", 41, 0, "kauniimpi", "kaunein"},
		{"helppo", 1, 'B', "helpompi", "helpoin"},
		{"kiltti", 5, 'C', "kiltimpi", "kiltein"},
		{"nopea", 15, 0, "nopeampi", "nopein"},
		{"vapaa", 17, 0, "vapaampi", "vapain"},
		{"punainen", 38, 0, "punaisempi", "punaisin"},
		{"uusi", 27, 0, "uudempi", "uusin"},
		{"halpa", 9, 'E', "halvempi", "halvin"},
		{"hyvä", 10, 0, "parempi", "paras"},
		{"lyhyt", 43, 0, "lyhyempi", "lyhyin"},
		{"rikas", 41, 'A', "rikkaampi", "rikkain"},
		{"lämmin", 35, 'H', "lämpimämpi", "lämpimin"},
	} {
		s := [3]Spec{{TN: c.tn, AV: c.av}}
		cmp, ok := Compare(Forms(tables, c.lemma, s[0]), c.lemma, 0, s)
		if !ok || cmp.Comparative[0] != c.more || cmp.Superlative[0] != c.most {
			t.Errorf("%s: %v", c.lemma, cmp)
		}
	}
	s := [3]Spec{{TN: 16, AV: 'H'}}
	if _, ok := Compare(Forms(tables, "suurempi", s[0]), "suurempi", 0, s); ok {
		t.Error("suurempi compares")
	}
}

func TestSyllables(t *testing.T) {
	for _, w := range []string{
		"ta·vu·tus", "kie·li", "yö", "ve·si", "kant·taa", "myrs·ky", "ai·e", "hy·ee·na", "kau·an",
		"lii·an", "va·pa·us", "va·pau·den", "val·ti·o", "kie·li·en", "he·ro·ii·ni", "ra·kas·tau·tu·a",
		"stra·te·gi·a", "e·lekt·ro·ni", "raa'·an", "Suo·mi", "i·de·oi·da",
	} {
		if got := strings.Join(Simple(strings.ReplaceAll(w, "·", ""), nil), "·"); got != w {
			t.Errorf("%s: %s", w, got)
		}
	}
}
