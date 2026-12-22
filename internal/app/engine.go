package app

import (
	"maps"
	"slices"

	"sana/internal/blob"
	"sana/internal/thesaurus"
)

// EngineWords lays out the thesaurus, the funny texts and the suggestions so
// that the engine in engine/ reads them in place; see engine/src/words.rs.
func EngineWords(a *App) []byte {
	var w blob.Writer
	head := w.Reserve(11)
	next := head
	mark := func() {
		w.Put(next, len(w.B))
		next += 4
	}

	mark()
	for _, n := range a.Suggest.Weight {
		w.B = append(w.B, byte(n), byte(n>>8))
	}
	mark()
	table(&w, a.Suggest.Top, func(ids []uint32) { numbers(&w, ids) })

	t := a.Thesaurus
	mark()
	ids := slices.Sorted(maps.Keys(t.Synonyms))
	w.U32(len(ids))
	at := w.Reserve(2 * len(ids))
	for i, id := range ids {
		w.Put(at+8*i, int(id))
		w.Put(at+8*i+4, len(w.B))
		strs(&w, t.Synonyms[id])
	}

	word := map[string]int{}
	for i, k := range slices.Sorted(maps.Keys(t.Meaning)) {
		word[k] = i
	}
	mark()
	w.U32(len(t.Sayings))
	at = w.Reserve(len(t.Sayings))
	for i, s := range t.Sayings {
		w.Put(at+4*i, len(w.B))
		w.Str(s.Phrase)
		w.Str(s.Gloss)
		w.Str(s.Lemma)
		w.Uvarint(len(s.Clauses))
		for _, c := range s.Clauses {
			w.Uvarint(2*len(c.Words) + flag(c.Headed))
			for _, set := range c.Words {
				w.Uvarint(len(set))
				for _, l := range set {
					w.Uvarint(word[l])
				}
			}
		}
	}
	mark()
	table(&w, t.Meaning, func(at [][2]int32) {
		w.Uvarint(len(at))
		for _, x := range at {
			w.Uvarint(int(x[0]))
			w.Uvarint(int(x[1]))
		}
	})
	mark()
	table(&w, t.OfWord, func(is []int32) { numbers(&w, is) })

	f := a.Funny
	for _, l := range []thesaurus.Lexicon{f.Shared, f.Dark, f.Styles["rento"], f.Styles["juhlava"], f.Styles["törkeä"]} {
		mark()
		at := w.Reserve(2)
		w.Put(at, len(w.B))
		table(&w, l.Idioms, func(is []thesaurus.Idiom) {
			w.Uvarint(len(is))
			for _, i := range is {
				w.Uvarint(2*int(i.Way) + flag(i.Rude))
				strs(&w, i.Phrase)
				strs(&w, i.Then)
				w.Str(i.Like)
			}
		})
		w.Put(at+4, len(w.B))
		table(&w, l.Fixed, func(fs []thesaurus.Fixed) {
			w.Uvarint(len(fs))
			for _, x := range fs {
				w.Uvarint(flag(x.Rude))
				strs(&w, x.Then)
				w.Str(x.Instead)
			}
		})
	}
	return w.B
}

// table writes the keys of m in order, each with what put writes of it.
func table[V any](w *blob.Writer, m map[string]V, put func(V)) {
	keys := slices.Sorted(maps.Keys(m))
	w.U32(len(keys))
	at := w.Reserve(len(keys))
	for i, k := range keys {
		w.Put(at+4*i, len(w.B))
		w.Str(k)
		put(m[k])
	}
}

func strs(w *blob.Writer, s []string) {
	w.Uvarint(len(s))
	for _, x := range s {
		w.Str(x)
	}
}

func numbers[N int32 | uint32](w *blob.Writer, ns []N) {
	w.Uvarint(len(ns))
	for _, n := range ns {
		w.Uvarint(int(n))
	}
}

func flag(b bool) int {
	if b {
		return 1
	}
	return 0
}
