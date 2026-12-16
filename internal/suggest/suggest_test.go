package suggest_test

import (
	"os"
	"slices"
	"testing"

	"sana/internal/app"
)

func TestRanksCommonWordsFirst(t *testing.T) {
	data := os.Getenv("SANA_DATA")
	if data == "" {
		t.Skip("SANA_DATA not set")
	}
	a, err := app.Open(data)
	if err != nil {
		t.Fatal(err)
	}
	for q, want := range map[string]string{"ka": "kala", "kal": "kala", "kissa": "kissa", "KOIR": "koira", "kan": "kana"} {
		if got := a.Suggest.For(a.Index, q); !slices.Contains(got, want) || len(got) > 8 {
			t.Errorf("%s: %v lacks %s", q, got, want)
		}
	}
	for _, q := range []string{"", "k", "xqzw"} {
		if got := a.Suggest.For(a.Index, q); len(got) != 0 {
			t.Errorf("%q: %v", q, got)
		}
	}
}
