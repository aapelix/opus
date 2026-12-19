package web

import (
	"strings"
	"testing"

	"github.com/a-h/templ"
)

func TestAccountShells(t *testing.T) {
	for name, c := range map[string]func(note, email string) templ.Component{"signIn": SignIn, "code": Code, "own": Own} {
		parts, err := cutAccount(c)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !strings.Contains(parts[0], `class="notice">`) {
			t.Errorf("%s: the note is not the first slot", name)
		}
		if !strings.Contains(parts[2], "</html>") || !strings.Contains(parts[0], "<title>") {
			t.Errorf("%s: the page is cut wrong", name)
		}
	}
}
