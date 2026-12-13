package harvest

import "testing"

func TestIsName(t *testing.T) {
	for _, c := range []struct {
		lemma, text string
		want        bool
	}{
		{"kuusi", "Sen kirjoitti Matti Kuusi.", true},
		{"kuusi", "Kuusi humisi.", false},
		{"kuusi", "Hän sanoi: \"Kuusi humisi.\"", false},
		{"kuusi", "Siellä humisi kuusi.", false},
		{"Suomi", "Se on Suomi.", false},
	} {
		surface := "kuusi"
		if c.lemma == "Suomi" {
			surface = "suomi"
		}
		if got := isName(c.lemma, surface, c.text); got != c.want {
			t.Errorf("isName(%q) = %v, want %v", c.text, got, c.want)
		}
	}
}

func TestHighlight(t *testing.T) {
	if got := highlight("Iso -kissa- nukkui.", "kissa"); got != "Iso -**kissa**- nukkui." {
		t.Errorf("got %q", got)
	}
}
