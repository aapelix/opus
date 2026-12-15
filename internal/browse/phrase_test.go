package browse

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

func says(text, phrase string) bool {
	text = morph.Norm(plain(text))
	for from := 0; ; {
		i := strings.Index(text[from:], phrase)
		if i < 0 {
			return false
		}
		a, b := from+i, from+i+len(phrase)
		if first, last := morph.Tokens(text[:a]+"|"), morph.Tokens("|"+text[b:]); len(first)+len(last)+len(morph.Tokens(phrase)) == len(morph.Tokens(text)) {
			return true
		}
		from = a + 1
	}
}

func TestPhrasesMatchWholeWords(t *testing.T) {
	data := os.Getenv("SANA_DATA")
	if data == "" {
		t.Skip("SANA_DATA not set")
	}
	ix, err := dict.Open(data)
	if err != nil {
		t.Fatal(err)
	}
	ex, err := corpus.Open(filepath.Join(data, "examples.bin"))
	if err != nil {
		t.Fatal(err)
	}
	b, err := Open(filepath.Join(data, "browse.bin"), ex)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"ja on", "ei ole", "pitkin matkaa", "kuin kala", "koira haukkuu"} {
		n := 0
		for i := range b.Len() {
			if f := b.item(i); says(f.Text, q) || says(f.Gloss, q) {
				n++
			}
		}
		if got := b.Page(ix, `"`+q+`"`, nil, BySource, 0, 50).Total; got != n {
			t.Errorf("%q: %d, want %d", q, got, n)
		}
	}
}
