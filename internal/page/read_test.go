package page

import (
	"testing"

	"sana/internal/morph"
)

func TestFormName(t *testing.T) {
	for _, c := range []struct {
		tag         morph.Tag
		end         morph.Endings
		word, lemma string
		want        string
	}{
		{morph.Tag{Form: "nom.sg"}, morph.Endings{}, "Talo", "talo", "perusmuoto"},
		{morph.Tag{Form: "inf1"}, morph.Endings{}, "juosta", "juosta", "perusmuoto"},
		{morph.Tag{Form: "nom.sg"}, morph.Endings{Possessive: "ni"}, "taloni", "talo", "nominatiivi, yksikkö, omistusliite -ni (minun)"},
		{morph.Tag{Form: "ine.pl"}, morph.Endings{}, "taloissa", "talo", "inessiivi, monikko"},
		{morph.Tag{Form: "ins.pl"}, morph.Endings{}, "jalan", "jalka", "instruktiivi"},
		{morph.Tag{Form: "past.3sg"}, morph.Endings{}, "asui", "asua", "imperfekti, hän"},
		{morph.Tag{Form: "cond.1sg"}, morph.Endings{Clitic: "ko"}, "menisinkö", "mennä", "konditionaali, minä, liitepartikkeli -kö"},
		{morph.Tag{Form: "imp.pass"}, morph.Endings{}, "mentäköön", "mennä", "imperatiivi, passiivi"},
		{morph.Tag{Form: "inf3.ill"}, morph.Endings{}, "syömään", "syödä", "3. infinitiivin illatiivi"},
		{morph.Tag{Form: "inf2.pass"}, morph.Endings{}, "syötäessä", "syödä", "2. infinitiivi, passiivi"},
		{morph.Tag{Form: "pcp.past.pass", Case: "nom.sg"}, morph.Endings{}, "luettu", "lukea", "partisiippi, menneisyys, passiivi"},
		{morph.Tag{Form: "pcp.pres.act", Case: "gen.sg"}, morph.Endings{}, "juoksevan", "juosta", "partisiippi, nykyisyys, aktiivi, genetiivi, yksikkö"},
		{morph.Tag{Form: "inf4", Case: "par.sg"}, morph.Endings{}, "syömistä", "syödä", "4. infinitiivi, partitiivi, yksikkö"},
		{morph.Tag{Form: "ade.sg"}, morph.Endings{Possessive: "nsa", Clitic: "kaan"}, "äidilläänkään", "äiti", "adessiivi, yksikkö, omistusliite -nsä (hänen, heidän), liitepartikkeli -kään"},
		{morph.Tag{Form: "odd.tag"}, morph.Endings{}, "x", "y", "odd.tag"},
	} {
		if got := FormName(c.tag, c.end, c.word, c.lemma); got != c.want {
			t.Errorf("%s %+v: %q, want %q", c.word, c.tag, got, c.want)
		}
	}
}
