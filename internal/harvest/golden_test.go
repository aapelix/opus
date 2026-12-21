package harvest

import (
	"bufio"
	"encoding/json/v2"
	"os"
	"path/filepath"
	"testing"

	"sana/internal/dict"
)

func TestGoldenOld(t *testing.T) {
	dir, data := os.Getenv("SANA_GOLDEN"), os.Getenv("SANA_DATA")
	if dir == "" || data == "" {
		t.Skip("SANA_GOLDEN and SANA_DATA not set")
	}
	ix, err := dict.Open(data)
	if err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(filepath.Join(dir, "old.jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	bad, n := 0, 0
	for s.Scan() {
		var l struct{ Text, Modern string }
		if err := json.Unmarshal(s.Bytes(), &l, json.MatchCaseInsensitiveNames(true)); err != nil {
			t.Fatal(err)
		}
		n++
		if got := Modernise(ix, l.Text, false); got != l.Modern {
			bad++
			if bad <= 5 {
				t.Errorf("%q\nwant %q\ngot  %q", l.Text, l.Modern, got)
			}
		}
	}
	if bad > 0 {
		t.Errorf("%d of %d differ", bad, n)
	}
}
