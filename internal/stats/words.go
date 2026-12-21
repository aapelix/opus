package stats

import (
	"bytes"
	"cmp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"sana/internal/dict"
	"sana/internal/morph"
)

type word struct {
	Word string
	Pos  uint16
}

var finnish = strings.NewReplacer("-", "", "å", "{", "ä", "|", "ö", "}")

// modern gives each word of today's Finnish once, in Finnish alphabetical
// order, with the classes of all its entries. Words of other letters,
// phrases and suffixes are left out.
func modern(ix *dict.Index) []word {
	pos := map[string]uint16{}
	for id := range uint32(ix.Len()) {
		r, ok := ix.Rec(id)
		w := morph.Norm(r.Lemma)
		if !ok || r.Source > morph.Wikt || strings.HasPrefix(w, "-") || strings.IndexFunc(w, func(r rune) bool { return !letter(r) && r != '-' }) >= 0 {
			continue
		}
		pos[w] |= r.Pos
	}
	out := make([]word, 0, len(pos))
	for w, p := range pos {
		out = append(out, word{w, p})
	}
	slices.SortFunc(out, func(a, b word) int {
		return cmp.Or(strings.Compare(finnish.Replace(a.Word), finnish.Replace(b.Word)), strings.Compare(a.Word, b.Word))
	})
	return out
}

// List writes a line for each word of today's Finnish: the word, its
// syllables and its classes as morph's bits, apart by tabs.
func List(ix *dict.Index) []byte {
	var b []byte
	for _, w := range modern(ix) {
		b = append(b, w.Word...)
		b = append(b, '\t')
		b = strconv.AppendInt(b, int64(morph.Count(w.Word)), 10)
		b = append(b, '\t')
		b = strconv.AppendUint(b, uint64(w.Pos), 10)
		b = append(b, '\n')
	}
	return b
}

// Split cuts a list into one part for each first letter, in the order of
// the alphabet.
func Split(list []byte) []Part {
	var out []Part
	for at := 0; at < len(list); {
		end := at + bytes.IndexByte(list[at:], '\n') + 1
		r, _ := utf8.DecodeRune(list[at:])
		if len(out) == 0 || out[len(out)-1].Letter != string(r) {
			out = append(out, Part{Letter: string(r)})
		}
		out[len(out)-1].Lines = append(out[len(out)-1].Lines, list[at:end]...)
		at = end
	}
	return out
}

type Part struct {
	Letter string
	Lines  []byte
}
