package morph

import "unicode"

func SyllableVowel(c rune) bool {
	switch c {
	case 'a', 'e', 'i', 'o', 'u', 'y', 'ä', 'ö', 'å', 'é', 'è', 'ê', 'ü', 'õ', 'à', 'á', 'ô':
		return true
	}
	return false
}

func together(w []rune, i int, first bool) bool {
	a, b := w[i], w[i+1]
	next := func(k int) (rune, bool) {
		if i+k < len(w) {
			return w[i+k], true
		}
		return 0, false
	}
	if a == b {
		return true
	}
	if c, ok := next(2); ok && c == b {
		return false
	}
	switch {
	case b == 'i' && (a == 'a' || a == 'e' || a == 'o' || a == 'u' || a == 'y' || a == 'ä' || a == 'ö'):
		return true
	case b == 'y' && (a == 'a' || a == 'o'):
		return true
	case a == 'i' && b == 'e', a == 'u' && b == 'o', a == 'y' && b == 'ö':
		return first
	case b == 'u' && (a == 'a' || a == 'e' || a == 'i' || a == 'o'), b == 'y' && (a == 'e' || a == 'i' || a == 'ä' || a == 'ö'):
		c2, ok2 := next(2)
		c3, ok3 := next(3)
		open := !ok2 || SyllableVowel(c2) || ok3 && SyllableVowel(c3)
		return first || open
	}
	return false
}

func Simple(word string, out []string) []string {
	orig := []rune(word)
	w := make([]rune, len(orig))
	for i, c := range orig {
		w[i] = unicode.ToLower(c)
	}
	cuts := []int{0}
	i := len(w)
	for k, c := range w {
		if SyllableVowel(c) {
			i = k
			break
		}
	}
	for i < len(w) {
		first := len(cuts) == 1
		if i+1 < len(w) && SyllableVowel(w[i+1]) && together(w, i, first) {
			i += 2
		} else {
			i++
		}
		k := -1
		for j := i; j < len(w); j++ {
			if SyllableVowel(w[j]) {
				k = j - i
				break
			}
		}
		if k < 0 {
			break
		}
		at := i + k
		if k > 0 && IsAlpha(w[i+k-1]) {
			at--
		}
		cuts = append(cuts, at)
		i += k
	}
	cuts = append(cuts, len(w))
	for j := 0; j+1 < len(cuts); j++ {
		out = append(out, string(orig[cuts[j]:cuts[j+1]]))
	}
	return out
}

func Count(word string) int {
	return len(Simple(word, nil))
}
