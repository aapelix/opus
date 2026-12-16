package morph

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

var dashes = strings.NewReplacer("\u2010", "-", "\u2011", "-")

func Norm(s string) string {
	return dashes.Replace(strings.ToLower(strings.TrimSpace(s)))
}

func Runes(s string) int { return utf8.RuneCountInString(s) }

func TakeRunes(s string, n int) string {
	if n <= 0 {
		return ""
	}
	for i := range s {
		if n == 0 {
			return s[:i]
		}
		n--
	}
	return s
}

func DropRunes(s string, n int) string {
	return TakeRunes(s, Runes(s)-n)
}

func DropChars(s string, n int) string {
	i := len(s)
	for k := 0; k < n; k++ {
		if i == 0 {
			return ""
		}
		_, size := utf8.DecodeLastRuneInString(s[:i])
		i -= size
	}
	return s[:i]
}

func LastRune(s string) (rune, bool) {
	if s == "" {
		return 0, false
	}
	r, _ := utf8.DecodeLastRuneInString(s)
	return r, true
}

func FirstRune(s string) (rune, bool) {
	if s == "" {
		return 0, false
	}
	r, _ := utf8.DecodeRuneInString(s)
	return r, true
}

func TrimSuffixAll(s, suffix string) string {
	if suffix == "" {
		return s
	}
	for strings.HasSuffix(s, suffix) {
		s = s[:len(s)-len(suffix)]
	}
	return s
}

func IsAlpha(r rune) bool {
	return unicode.IsLetter(r) || unicode.Is(unicode.Other_Alphabetic, r) || unicode.Is(unicode.Nl, r)
}

func IsUpper(r rune) bool {
	return unicode.IsUpper(r) || unicode.Is(unicode.Other_Uppercase, r)
}

func IsLower(r rune) bool {
	return unicode.IsLower(r) || unicode.Is(unicode.Other_Lowercase, r)
}

func StartsUpper(s string) bool {
	r, ok := FirstRune(s)
	return ok && IsUpper(r)
}

func IsSpace(r rune) bool { return unicode.Is(unicode.White_Space, r) }

func UpperFirst(s string) string {
	r, ok := FirstRune(s)
	if !ok {
		return s
	}
	return strings.ToUpper(string(r)) + s[utf8.RuneLen(r):]
}

func LowerFirst(s string) string {
	r, ok := FirstRune(s)
	if !ok {
		return s
	}
	return strings.ToLower(string(r)) + s[utf8.RuneLen(r):]
}

func Tokens(s string) []string {
	var out []string
	for _, w := range strings.FieldsFunc(s, func(r rune) bool { return !(IsAlpha(r) || r == '-') }) {
		w = strings.Trim(w, "-")
		if w != "" {
			out = append(out, Norm(w))
		}
	}
	return out
}

func Unique(v []string) []string {
	seen := make(map[string]bool, len(v))
	out := v[:0]
	for _, s := range v {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}
