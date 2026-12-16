package rhymes

import (
	"strings"
	"testing"
)

func TestRhyming(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want int
	}{
		{"ta·lo", "va·lo", 2},
		{"yö", "työ", 1},
		{"o·pet·ta·ja", "lo·pet·ta·ja", 4},
		{"ta·lo", "ki·vi·ta·lo", 0},
		{"ta·lo", "ta·lo", 0},
		{"ta·lo", "tal·lo", 0},
		{"ka·la", "kä·lä", 0},
	} {
		if got := rhyming(strings.Split(c.a, "·"), strings.Split(c.b, "·")); got != c.want {
			t.Errorf("rhyming(%s, %s) = %d, want %d", c.a, c.b, got, c.want)
		}
	}
}
