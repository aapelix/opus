package senses

import (
	"bufio"
	"cmp"
	"encoding/binary"
	"encoding/json/v2"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/morph"
)

func KotusPos(wikt string) uint16 {
	switch wikt {
	case "subst":
		return morph.Subst
	case "adj":
		return morph.Adj
	case "verb":
		return morph.Verb | morph.Neg
	case "adv", "part":
		return morph.Adv
	case "pron":
		return morph.Pron
	case "num":
		return morph.Num
	case "interj":
		return morph.Interj
	case "prep", "postp":
		return morph.Prep | morph.Postp
	case "conj":
		return morph.Conj
	case "abbr":
		return morph.Abbr
	}
	return 0
}

func samePos(wikt string, kotus uint16) bool { return kotus&KotusPos(wikt) != 0 }

func bestEntry(ix *dict.Index, w *Wikt, ids []int, slot [][]Wikt) (int, bool) {
	if len(ids) == 1 {
		r, ok := ix.Rec(uint32(ids[0]))
		if !ok {
			return 0, false
		}
		kotus := r.Pos
		noun := samePos("subst", kotus) && w.Pos == "adj" || samePos("adj", kotus) && w.Pos == "subst"
		fits := w.Type == nil || kotus == 0 || samePos(w.Pos, kotus) || noun
		return ids[0], fits
	}
	var fits []int
	for _, id := range ids {
		if r, ok := ix.Rec(uint32(id)); ok && samePos(w.Pos, r.Pos) {
			fits = append(fits, id)
		}
	}
	for _, id := range fits {
		if len(slot[id]) == 0 {
			return id, true
		}
	}
	if len(fits) > 0 {
		return fits[0], true
	}
	return 0, false
}

func isSaying(w *Wikt) bool {
	switch w.Pos {
	case "verb", "interj", "fraasi", "idiomi", "sanonta":
		return true
	}
	for _, s := range w.Senses {
		if s.Figurative {
			return true
		}
		for _, d := range s.Domain {
			if d == "idiomi" || d == "sanonta" || d == "fraasi" || d == "idiomaattinen" {
				return true
			}
		}
	}
	return false
}

func asIdiom(w *Wikt) (Idiom, bool) {
	var gloss []string
	var exs []IdiomEx
	for _, s := range w.Senses {
		if s.Kind != "def" {
			continue
		}
		if len(gloss) < 2 {
			gloss = append(gloss, s.Text)
		}
		for _, x := range s.Examples {
			if len(exs) < 2 {
				var src *string
				if x.Source != "" {
					src = &x.Source
				}
				exs = append(exs, IdiomEx{x.Text, src})
			}
		}
	}
	if len(gloss) == 0 {
		return Idiom{}, false
	}
	return Idiom{Phrase: w.Word, Gloss: strings.Join(gloss, "; "), Examples: exs}, true
}

func sayingKey(phrase string) string {
	words := slices.DeleteFunc(morph.Tokens(phrase), func(w string) bool {
		return w == "olla" || strings.HasPrefix(w, "jonk") || strings.HasPrefix(w, "jolle")
	})
	slices.Sort(words)
	return strings.Join(words, " ")
}

func sameSaying(a, b []rune) bool {
	longest := max(len(a), len(b))
	most := longest / 8
	diff := len(a) - len(b)
	if diff < 0 {
		diff = -diff
	}
	if most == 0 || diff > most {
		return false
	}
	row := make([]int, len(b)+1)
	for i := range row {
		row[i] = i
	}
	for i, x := range a {
		diagonal := row[0]
		row[0] = i + 1
		for j, y := range b {
			d := 0
			if x != y {
				d = 1
			}
			nw := min(diagonal+d, min(row[j], row[j+1])+1)
			diagonal, row[j+1] = row[j+1], nw
		}
	}
	return row[len(b)] <= most
}

func letters(phrase string) []rune {
	return []rune(strings.Join(morph.Tokens(phrase), " "))
}

func SayingLemmas(ix *dict.Index, phrase string) []string {
	var out []string
	for _, t := range morph.Tokens(phrase) {
		var found []string
		empty := false
		for _, id := range ix.Lookup(t) {
			r, ok := ix.Rec(id)
			if !ok {
				continue
			}
			empty = empty || r.Pos&(morph.Conj|morph.Neg|morph.Pron) != 0 || r.Lemma == "olla"
			if !slices.Contains(found, r.Lemma) {
				found = append(found, r.Lemma)
			}
		}
		if len(found) == 1 && !empty && !slices.Contains(out, found[0]) {
			out = append(out, found[0])
		}
	}
	return out
}

func eachLine(paths []string, f func([]byte) error) error {
	for _, p := range paths {
		file, err := os.Open(p)
		if err != nil {
			return err
		}
		sc := bufio.NewScanner(file)
		sc.Buffer(nil, 1<<28)
		for sc.Scan() {
			if err := f(sc.Bytes()); err != nil {
				file.Close()
				return err
			}
		}
		file.Close()
		if err := sc.Err(); err != nil {
			return err
		}
	}
	return nil
}

type Built struct {
	ByType, ByWord, Dropped, Sayings int
}

func Build(jsonls []string, ix *dict.Index, dir string) (Built, error) {
	type key struct {
		lemma string
		tn    uint32
	}
	byKey := map[key][]int{}
	byLemma := map[string][]int{}
	for id := range ix.Len() {
		r, _ := ix.Rec(uint32(id))
		k := key{strings.ToLower(r.Lemma), uint32(r.Specs[0].TN)}
		byKey[k] = append(byKey[k], id)
		byLemma[r.Lemma] = append(byLemma[r.Lemma], id)
	}
	slot := make([][]Wikt, ix.Len())
	var b Built
	var rest, sayings []Wikt
	err := eachLine(jsonls, func(line []byte) error {
		var w Wikt
		if err := json.Unmarshal(line, &w); err != nil {
			return err
		}
		var ids []int
		typed := false
		if w.Type != nil {
			ids, typed = byKey[key{strings.ToLower(w.Word), *w.Type}]
		}
		switch {
		case typed:
			for _, id := range ids {
				slot[id] = append(slot[id], w)
				b.ByType++
			}
		case byLemma[w.Word] != nil:
			rest = append(rest, w)
		case strings.Contains(w.Word, " ") && isSaying(&w):
			sayings = append(sayings, w)
		}
		return nil
	})
	if err != nil {
		return b, err
	}
	for i := range rest {
		w := &rest[i]
		if id, ok := bestEntry(ix, w, byLemma[w.Word], slot); ok {
			slot[id] = append(slot[id], *w)
			b.ByWord++
		} else {
			b.Dropped++
		}
	}
	pages := map[string]Idiom{}
	for i := range sayings {
		if idiom, ok := asIdiom(&sayings[i]); ok {
			pages[strings.ToLower(sayings[i].Word)] = idiom
		}
	}
	for _, ws := range slot {
		for k := range ws {
			for n := range ws[k].Idioms {
				i := &ws[k].Idioms[n]
				if i.Gloss == "" {
					if p, ok := pages[strings.ToLower(i.Phrase)]; ok {
						i.Gloss = p.Gloss
					}
				}
			}
		}
	}
	for i := range sayings {
		w := &sayings[i]
		idiom, ok := asIdiom(w)
		if !ok {
			continue
		}
		for _, l := range SayingLemmas(ix, w.Word) {
			ids := byLemma[l]
			known := false
			for _, id := range ids {
				for _, x := range slot[id] {
					for _, i := range x.Idioms {
						known = known || asciiLower(i.Phrase) == asciiLower(idiom.Phrase)
					}
				}
			}
			if known {
				continue
			}
			for _, id := range ids {
				if len(slot[id]) > 0 {
					slot[id][0].Idioms = append(slot[id][0].Idioms, idiom)
					b.Sayings++
					break
				}
			}
		}
	}
	return b, write(slot, dir)
}

func asciiLower(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + 32
		}
		return r
	}, s)
}

type Added struct {
	Idioms, Proverbs, Known int
	Homeless                []string
}

func AddSayings(jsonl string, ix *dict.Index, dir string) (Added, error) {
	var a Added
	old, err := Open(dir)
	if err != nil {
		return a, err
	}
	slot := make([][]Wikt, ix.Len())
	for id := range slot {
		slot[id] = old.Get(id)
	}
	for _, ws := range slot {
		for k := range ws {
			ws[k].Idioms = slices.DeleteFunc(ws[k].Idioms, func(i Idiom) bool { return i.Source != nil })
			for n := range ws[k].Idioms {
				ws[k].Idioms[n].En = ""
			}
		}
	}
	type at struct{ id, k, n int }
	known := map[string][]at{}
	type spelling struct {
		letters []rune
		key     string
	}
	var spelled []spelling
	for id, ws := range slot {
		for k, w := range ws {
			for n, i := range w.Idioms {
				key := sayingKey(i.Phrase)
				spelled = append(spelled, spelling{letters(i.Phrase), key})
				known[key] = append(known[key], at{id, k, n})
			}
		}
	}
	quoted := map[string]bool{}
	if path := filepath.Join(dir, "examples.jsonl"); exists(path) {
		ex, err := corpus.ReadJSONL(path)
		if err != nil {
			return a, err
		}
		for i := range ex.Len() {
			if x := ex.Ex(i); corpus.FromOldBooks(x.Source) {
				quoted[sayingKey(x.Text)] = true
			}
		}
	}
	home := func(l string) (int, bool) {
		for _, id := range ix.ByLemma(l) {
			if len(slot[id]) > 0 {
				return int(id), true
			}
		}
		return 0, false
	}
	seen := map[string]bool{}
	err = eachLine([]string{jsonl}, func(line []byte) error {
		var i Idiom
		if err := json.Unmarshal(line, &i); err != nil {
			return err
		}
		key := sayingKey(i.Phrase)
		old, ok := known[key]
		if !ok {
			l := letters(i.Phrase)
			for _, s := range spelled {
				if sameSaying(s.letters, l) {
					old, ok = known[s.key]
					break
				}
			}
		}
		if ok {
			a.Known++
			for _, p := range old {
				o := &slot[p.id][p.k].Idioms[p.n]
				if o.Gloss == "" {
					o.En = i.En
				}
			}
			return nil
		}
		if quoted[key] {
			a.Known++
			return nil
		}
		if seen[key] {
			return nil
		}
		seen[key] = true
		var homes []int
		for _, l := range SayingLemmas(ix, i.Phrase) {
			if id, ok := home(l); ok {
				homes = append(homes, id)
			}
		}
		if len(homes) == 0 {
			words := morph.Tokens(i.Phrase)
			slices.SortStableFunc(words, func(a, b string) int { return cmp.Compare(morph.Runes(b), morph.Runes(a)) })
		find:
			for _, w := range words {
				for _, id := range ix.Lookup(w) {
					if r, ok := ix.Rec(id); ok {
						if h, ok := home(r.Lemma); ok {
							homes = append(homes, h)
							break find
						}
					}
				}
			}
		}
		for _, id := range homes {
			slot[id][0].Idioms = append(slot[id][0].Idioms, i)
		}
		switch {
		case len(homes) == 0:
			a.Homeless = append(a.Homeless, i.Phrase)
		case i.Proverb:
			a.Proverbs++
		default:
			a.Idioms++
		}
		return nil
	})
	if err != nil {
		return a, err
	}
	return a, write(slot, dir)
}

func exists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}

func write(slot [][]Wikt, dir string) error {
	n := len(slot)
	var blob []byte
	offs := make([]uint32, n)
	for i, s := range slot {
		offs[i] = uint32(len(blob))
		if len(s) > 0 {
			b, err := json.Marshal(s)
			if err != nil {
				return err
			}
			blob = append(blob, b...)
		}
	}
	base := uint32(4 + 4*n)
	out := binary.LittleEndian.AppendUint32(make([]byte, 0, 4+4*n+len(blob)), uint32(n))
	for _, o := range offs {
		out = binary.LittleEndian.AppendUint32(out, base+o)
	}
	out = append(out, blob...)
	tmp := filepath.Join(dir, "senses.bin.tmp")
	if err := os.WriteFile(tmp, out, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "senses.bin"))
}
