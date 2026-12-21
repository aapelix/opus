package web

import (
	"strings"
	"testing"

	"github.com/a-h/templ"
)

func TestAccountShells(t *testing.T) {
	for _, c := range []struct {
		name  string
		page  templ.Component
		slots string
	}{
		{"signIn", SignIn(allSlots), "ne"},
		{"code", Code(allSlots), "ne"},
		{"ownFree", Own(allSlots, false), "neuu"},
		{"ownPlus", Own(allSlots, true), "neuud"},
	} {
		a, err := cutAccount(c.page)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if a.Slots != c.slots || len(a.Parts) != len(a.Slots)+1 {
			t.Errorf("%s: slots %q, want %q", c.name, a.Slots, c.slots)
		}
		if !strings.Contains(a.Parts[0], "<title>") || !strings.Contains(a.Parts[len(a.Parts)-1], "</html>") {
			t.Errorf("%s: the page is cut wrong", c.name)
		}
	}
}
