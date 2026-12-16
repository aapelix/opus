package browse

import "testing"

func TestDate(t *testing.T) {
	for _, c := range []struct {
		source string
		want   int
	}{
		{"Eduskunnan täysistunto 24.10.2025 (PTK 102/2025 vp)", 20251024},
		{"Aleksis Kivi: Seitsemän veljestä (1870)", 18700000},
		{"Ps. 25:3", 0},
	} {
		if got := date(c.source); got != c.want {
			t.Errorf("date(%q) = %d, want %d", c.source, got, c.want)
		}
	}
}
