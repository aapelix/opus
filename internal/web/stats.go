package web

import (
	"strconv"
	"strings"

	"github.com/a-h/templ"

	"sana/internal/stats"
)

type tile struct{ Label, Value, Note string }

type bar struct {
	Label, Value, Title string
	Href                templ.SafeURL
	Width               templ.SafeCSS
	Vowel               bool
}

// decimal writes f with one decimal and a comma, as Finnish does.
func decimal(f float64) string {
	return strings.Replace(strconv.FormatFloat(f, 'f', 1, 64), ".", ",", 1)
}

func ratio(n, of int) float64 {
	if of == 0 {
		return 0
	}
	return float64(n) / float64(of)
}

// percent writes n of total as a percent; a share too small to show is "< 0,1 %".
func percent(n, total int) string {
	p := 100 * ratio(n, total)
	if p > 0 && p < 0.05 {
		return "< 0,1 %"
	}
	return decimal(p) + " %"
}

func width(n, most int) templ.SafeCSS {
	return templ.SafeCSS("--w:" + strconv.FormatFloat(100*ratio(n, most), 'f', 2, 64) + "%")
}

func most(cs []stats.Count) int {
	m := 0
	for _, c := range cs {
		m = max(m, c.N)
	}
	return m
}

// ranked makes bars of counts, each a share of total; link makes word links.
func ranked(cs []stats.Count, total int, link bool) []bar {
	top := most(cs)
	out := make([]bar, 0, len(cs))
	for _, c := range cs {
		b := bar{Label: c.K, Value: percent(c.N, total), Title: number(c.N), Width: width(c.N, top)}
		if link {
			b.Href = wordURL(c.K)
		}
		out = append(out, b)
	}
	return out
}

// perHundred makes bars of how many times each comes in a hundred words.
func perHundred(cs []stats.Count, words int) []bar {
	out := ranked(cs, words, false)
	for i, c := range cs {
		if n := 100 * ratio(c.N, words); n < 0.05 {
			out[i].Value = "< 0,1"
		} else {
			out[i].Value = decimal(n)
		}
	}
	return out
}

func letterBars(s *stats.Stats) []bar {
	out := ranked(s.Letter, letters(s), false)
	for i := range out {
		out[i].Vowel = isVowel(out[i].Label)
	}
	return out
}

// lengths makes a column for each length in h, from the first one used.
func lengths(h []int, unit string) []bar {
	total, top, from := 0, 0, len(h)
	for i, n := range h {
		total += n
		top = max(top, n)
		if n > 0 {
			from = min(from, i)
		}
	}
	var out []bar
	for i := from; i < len(h); i++ {
		label := itoa(i)
		if i == len(h)-1 {
			label += "+"
		}
		out = append(out, bar{Label: label, Value: percent(h[i], total), Title: label + " " + unit + ": " + percent(h[i], total), Width: templ.SafeCSS("--h:" + strconv.FormatFloat(100*ratio(h[i], top), 'f', 2, 64) + "%")})
	}
	return out
}

// tick says whether a length column gets its label under it.
func tick(i, n int) bool { return i == 0 || i == n-1 || (i+1)%5 == 0 }

func letters(s *stats.Stats) int {
	n := 0
	for _, c := range s.Letter {
		n += c.N
	}
	return n
}

func vowelShare(s *stats.Stats) float64 {
	n := 0
	for _, c := range s.Letter {
		if isVowel(c.K) {
			n += c.N
		}
	}
	return ratio(n, letters(s))
}

func firstOf(cs []stats.Count, ok func(string) bool) stats.Count {
	for _, c := range cs {
		if ok(c.K) {
			return c
		}
	}
	return stats.Count{}
}

func rarest(cs []stats.Count) stats.Count {
	for i := len(cs) - 1; i >= 0; i-- {
		if cs[i].N > 0 {
			return cs[i]
		}
	}
	return stats.Count{}
}

func isVowel(k string) bool { return strings.Contains(stats.Vowels, k) }

func tiles(s *stats.Stats) []tile {
	all := letters(s)
	top := firstOf(s.Letter, func(string) bool { return true })
	cons := firstOf(s.Letter, func(k string) bool { return !isVowel(k) })
	low := rarest(s.Letter)
	word := firstOf(s.Word, func(string) bool { return true })
	return []tile{
		{"Yleisin kirjain", top.K, percent(top.N, all) + " kirjaimista"},
		{"Yleisin konsonantti", cons.K, percent(cons.N, all) + " kirjaimista"},
		{"Harvinaisin kirjain", low.K, number(low.N) + " kertaa"},
		{"Vokaaleja", decimal(100*vowelShare(s)) + " %", "kaikista kirjaimista"},
		{"Sanan pituus", decimal(ratio(s.Chars, s.Words)), "kirjainta keskimäärin"},
		{"Lauseen pituus", decimal(ratio(s.Words, s.Sentences)), "sanaa keskimäärin"},
		{"Yleisin sana", word.K, percent(word.N, s.Words) + " sanoista"},
		{"Sanakirjan sana", decimal(ratio(s.LemmaChars, s.Lemmas)), "kirjainta keskimäärin"},
	}
}

var harmonyNames = [4]string{"Vain takavokaaleja (a, o, u)", "Vain etuvokaaleja (ä, ö, y)", "Vain e ja i", "Sekä taka- että etuvokaaleja"}

func harmonyBars(s *stats.Stats) []bar {
	cs := make([]stats.Count, len(s.Harmony))
	for i, n := range s.Harmony {
		cs[i] = stats.Count{K: harmonyNames[i], N: n}
	}
	return ranked(cs, s.Lemmas, false)
}

// statsData gives the page's script the numbers it compares a text with.
func statsData(s *stats.Stats) string {
	return strings.Join([]string{
		strconv.FormatFloat(ratio(s.Chars, s.Words), 'f', 3, 64),
		strconv.FormatFloat(ratio(s.Words, s.Sentences), 'f', 3, 64),
		strconv.FormatFloat(vowelShare(s), 'f', 4, 64),
		strconv.FormatFloat(ratio(s.LemmaChars, s.Lemmas), 'f', 3, 64),
		firstOf(s.Letter, func(string) bool { return true }).K,
		firstOf(s.Word, func(string) bool { return true }).K,
		firstOf(s.Start, func(string) bool { return true }).K,
	}, " ")
}
