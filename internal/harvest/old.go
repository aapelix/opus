package harvest

import (
	"strings"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
)

var clitics = []string{"kaan", "kään", "kin", "han", "hän", "pas", "päs", "pa", "pä", "ko", "kö"}

var fixed = map[string]string{
	"ele": "älä", "elä": "älä", "elkää": "älkää", "elköön": "älköön", "elkämme": "älkäämme",
	"ompi": "on", "onpi": "on", "kuki": "kukin", "miki": "mikin", "äiä": "äijä", "äiän": "äijän",
	"äitin": "äidin", "kewiät": "kevät", "warahin": "varahin", "mettä": "metsä", "kell'": "kellä", "sill'": "sillä",
}

var comparatives = []string{"mpi", "mman", "mpaa", "mpää", "mma", "mmä", "mmi", "mpa", "mpä"}

func vowel(c rune) bool { return strings.ContainsRune("aeiouyäö", c) }

func isAdj(ix *dict.Index, f string) bool {
	for _, id := range ix.Lookup(f) {
		if r, ok := ix.Rec(id); ok && r.Pos&morph.Adj != 0 {
			return true
		}
	}
	return false
}

func comparative(ix *dict.Index, w string) bool {
	for _, m := range comparatives {
		i := strings.LastIndex(w, m)
		if i <= 2 || len(w)-i > len(m)+5 {
			continue
		}
		stem := w[:i]
		if isAdj(ix, stem) || isAdj(ix, stem+"n") {
			return true
		}
		if s, ok := strings.CutSuffix(stem, "e"); ok && (isAdj(ix, s+"a") || isAdj(ix, s+"ä")) {
			return true
		}
	}
	return false
}

func Resolve(ix *dict.Index, w string) []uint32 {
	direct := func(w string) []uint32 {
		if ids := ix.Lookup(w); len(ids) > 0 {
			return ids
		}
		for _, s := range dict.PossessiveStems(w) {
			if f := ix.Lookup(s); len(f) > 0 {
				return f
			}
		}
		return nil
	}
	if ids := direct(w); len(ids) > 0 {
		return ids
	}
	for _, c := range clitics {
		if s, ok := strings.CutSuffix(w, c); ok && utf8.RuneCountInString(s) >= 2 {
			if f := direct(s); len(f) > 0 {
				return f
			}
		}
	}
	return nil
}

func lastVowel(s string) (rune, bool) {
	c, ok := morph.LastRune(s)
	return c, ok && vowel(c)
}

func variants(ix *dict.Index, w string) []string {
	var v []string
	if s, ok := strings.CutSuffix(w, "'"); ok {
		ends := []string{"a", "ä", "i", "e", "n"}
		if _, ok := lastVowel(s); ok {
			ends = []string{"", "a", "ä", "e", "n"}
		}
		for _, e := range ends {
			v = append(v, s+e)
		}
		return v
	}
	if strings.HasSuffix(w, "ki") {
		v = append(v, w+"n")
	}
	if s, ok := strings.CutSuffix(w, "pi"); ok {
		if x, ok := lastVowel(s); ok {
			for _, form := range []string{s + string(x), s} {
				for _, id := range ix.Lookup(form) {
					if r, ok := ix.Rec(id); ok && dict.IsVerb(r) {
						v = append(v, form)
						break
					}
				}
			}
		}
	}
	for _, p := range [...][2]string{
		{"llen", "lle"}, {"mma", "mme"}, {"mmä", "mme"}, {"nunna", "nut"}, {"nynnä", "nyt"},
		{"tonna", "ton"}, {"tönnä", "tön"}, {"hia", "ita"}, {"hiä", "itä"}, {"hilla", "illa"}, {"hillä", "illä"},
	} {
		if s, ok := strings.CutSuffix(w, p[0]); ok {
			v = append(v, s+p[1])
		}
	}
	c := []rune(w)
	for i := 3; i+1 < len(c); i++ {
		if c[i] == 'h' && vowel(c[i-1]) && vowel(c[i+1]) {
			v = append(v, string(c[:i])+string(c[i+1:]))
		}
	}
	for _, e := range []string{"ta", "tä"} {
		if s, ok := strings.CutSuffix(w, e); ok {
			if x, ok := lastVowel(s); ok && (x == 'a' || x == 'ä') {
				v = append(v, s+string(x))
			}
		}
	}
	for _, p := range [...][2]string{{"oa", "aa"}, {"öä", "ää"}, {"eä", "ää"}} {
		if s, ok := strings.CutSuffix(w, p[0]); ok {
			v = append(v, s+p[1])
		}
	}
	for _, p := range [...][2]string{
		{"ia", "ea"}, {"iä", "eä"}, {"ia", "ija"}, {"iä", "ijä"}, {"iu", "eu"}, {"ios", "ijos"},
		{"oinen", "onen"}, {"oise", "ose"}, {"oist", "ost"}, {"one", "oine"}, {"öne", "öine"},
		{"ane", "aine"}, {"äne", "äine"}, {"ase", "aise"}, {"äse", "äise"},
		{"ua", "uva"}, {"uo", "uvo"}, {"yä", "yvä"}, {"yö", "yvö"},
	} {
		for at := 0; ; {
			j := strings.Index(w[at:], p[0])
			if j < 0 {
				break
			}
			i := at + j
			if i > 0 {
				v = append(v, w[:i]+p[1]+w[i+len(p[0]):])
			}
			at = i + len(p[0])
		}
	}
	return v
}

func Word(ix *dict.Index, old string) string {
	if n, ok := fixed[old]; ok {
		return n
	}
	w := strings.ReplaceAll(old, "w", "v")
	if s, ok := strings.CutSuffix(w, "'"); ok {
		w = strings.ReplaceAll(s, "'", "") + "'"
	} else {
		w = strings.ReplaceAll(w, "'", "")
	}
	known := func(w string) bool { return len(Resolve(ix, w)) > 0 || comparative(ix, w) }
	if known(w) {
		return w
	}
	if s, ok := strings.CutSuffix(w, "ki"); ok && utf8.RuneCountInString(s) >= 4 {
		if m := Word(ix, s); known(m) {
			return m + "kin"
		}
	}
	first := variants(ix, w)
	for _, x := range first {
		if known(x) {
			return x
		}
	}
	if utf8.RuneCountInString(w) >= 5 {
		for _, x := range first {
			for _, y := range variants(ix, x) {
				if known(y) {
					return y
				}
			}
		}
	}
	return w
}

// Modernise spells each word of s as it is written now. If careful, it
// changes only a word without apostrophes that the dictionary lacks, and
// only into one it has, so mostly modern text keeps its names and elisions.
func Modernise(ix *dict.Index, s string, careful bool) string {
	var out, cur strings.Builder
	flush := func() {
		if cur.Len() == 0 {
			return
		}
		c := cur.String()
		lc := strings.ToLower(c)
		n := Word(ix, lc)
		if careful && (strings.Contains(c, "'") || len(Resolve(ix, lc)) > 0 || len(Resolve(ix, n)) == 0) {
			out.WriteString(c)
			cur.Reset()
			return
		}
		if morph.StartsUpper(c) {
			f, size := utf8.DecodeRuneInString(n)
			out.WriteString(strings.ToUpper(string(f)))
			out.WriteString(n[size:])
		} else {
			out.WriteString(n)
		}
		cur.Reset()
	}
	for _, c := range s {
		if morph.IsAlpha(c) || c == '\'' && cur.Len() > 0 {
			cur.WriteRune(c)
			continue
		}
		flush()
		out.WriteRune(c)
	}
	flush()
	return out.String()
}
