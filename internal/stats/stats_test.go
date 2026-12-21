package stats

import (
	"strings"
	"testing"
)

func TestWord(t *testing.T) {
	for _, c := range []struct {
		w                 string
		harmony, vow, con int
		pal               bool
	}{
		{"talo", 0, 1, 1, false},
		{"kylä", 1, 1, 1, false},
		{"tie", 2, 2, 1, false},
		{"hääyöaie", 3, 7, 1, false},
		{"saippuakauppias", 0, 2, 2, true},
		{"ångström", 1, 1, 5, false},
	} {
		if h := harmony(c.w); h != c.harmony {
			t.Errorf("harmony(%s) = %d, want %d", c.w, h, c.harmony)
		}
		if n := runs(c.w, vowel); n != c.vow {
			t.Errorf("vowels in a row in %s = %d, want %d", c.w, n, c.vow)
		}
		if n := runs(c.w, func(r rune) bool { return letter(r) && !vowel(r) }); n != c.con {
			t.Errorf("consonants in a row in %s = %d, want %d", c.w, n, c.con)
		}
		if p := palindrome([]rune(c.w)); p != c.pal {
			t.Errorf("palindrome(%s) = %v", c.w, p)
		}
	}
}

func TestSplit(t *testing.T) {
	parts := Split([]byte("aamu\t2\t1\nauto\t2\t1\näiti\t2\t1\nöljy\t2\t1\n"))
	var got []string
	for _, p := range parts {
		got = append(got, p.Letter+":"+string(p.Lines))
	}
	want := []string{"a:aamu\t2\t1\nauto\t2\t1\n", "ä:äiti\t2\t1\n", "ö:öljy\t2\t1\n"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("Split = %q", got)
	}
}
