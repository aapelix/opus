package senses

import (
	"path/filepath"

	"sana/internal/blob"
	"sana/internal/dict"
)

type Def struct {
	Text     string
	Register []string
}

type First struct{ b *blob.Blob }

func firstOf(ws []Wikt) (Sense, bool) {
	for _, w := range ws {
		for _, s := range w.Senses {
			if s.Kind == "def" && s.Text != "" {
				return s, true
			}
		}
	}
	return Sense{}, false
}

func BuildFirst(ss *Senses) []byte {
	var w blob.Writer
	offs := w.Reserve(ss.Len() + 1)
	for id := range ss.Len() {
		w.Put(offs+4*id, len(w.B))
		if d, ok := firstOf(ss.Get(id)); ok {
			w.Str(d.Text)
			for _, r := range d.Register {
				w.Str(r)
			}
		}
	}
	w.Put(offs+4*ss.Len(), len(w.B))
	return w.B
}

func OpenFirst(dir string) (*First, error) {
	b, err := dict.Map(filepath.Join(dir, "first.bin"))
	return &First{blob.Of(b)}, err
}

func FirstFrom(b []byte) *First { return &First{blob.Of(b)} }

func (f *First) Get(id uint32) (Def, bool) {
	at, end := f.b.U32(4*int(id)), f.b.U32(4*int(id)+4)
	if at == end {
		return Def{}, false
	}
	var d Def
	d.Text, at = f.b.Str(at)
	for at < end {
		var r string
		r, at = f.b.Str(at)
		d.Register = append(d.Register, r)
	}
	return d, true
}

func (f *First) Of(ix *dict.Index, lemma string) (Def, bool) {
	for _, id := range ix.ByLemma(lemma) {
		if d, ok := f.Get(id); ok {
			return d, true
		}
	}
	return Def{}, false
}
