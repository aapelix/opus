package app

import (
	"bufio"
	"encoding/gob"
	"os"
	"path/filepath"

	"sana/internal/browse"
	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/etym"
	"sana/internal/rhymes"
	"sana/internal/senses"
	"sana/internal/suggest"
	"sana/internal/thesaurus"
)

type App struct {
	Index     *dict.Index
	Senses    *senses.Senses
	Examples  *corpus.Examples
	Browse    *browse.Browse
	Thesaurus *thesaurus.Thesaurus
	Funny     *thesaurus.Funny
	Rhymes    *rhymes.Rhymes
	Etym      *etym.Etym
	Suggest   *suggest.Words
}

type words struct {
	Thesaurus *thesaurus.Thesaurus
	Funny     *thesaurus.Funny
	Rhymes    *rhymes.Rhymes
	Suggest   *suggest.Words
}

func Open(dir string) (*App, error) {
	a := &App{}
	var err error
	if a.Index, err = dict.Open(dir); err != nil {
		return nil, err
	}
	if a.Senses, err = senses.Open(dir); err != nil {
		return nil, err
	}
	if a.Examples, err = corpus.Open(filepath.Join(dir, "examples.bin")); err != nil {
		return nil, err
	}
	if a.Etym, err = etym.Open(filepath.Join(dir, "etym.bin")); err != nil {
		return nil, err
	}
	if a.Browse, err = browse.Open(filepath.Join(dir, "browse.bin"), a.Examples); err != nil {
		return nil, err
	}
	f, err := os.Open(filepath.Join(dir, "words.gob"))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var w words
	if err := gob.NewDecoder(bufio.NewReaderSize(f, 1<<20)).Decode(&w); err != nil {
		return nil, err
	}
	a.Thesaurus, a.Funny, a.Rhymes, a.Suggest = w.Thesaurus, w.Funny, w.Rhymes, w.Suggest
	return a, nil
}

func Derive(dir string) error {
	ix, err := dict.Open(dir)
	if err != nil {
		return err
	}
	ss, err := senses.Open(dir)
	if err != nil {
		return err
	}
	ex, err := corpus.ReadJSONL(filepath.Join(dir, "examples.jsonl"))
	if err != nil {
		return err
	}
	if err := ex.Write(filepath.Join(dir, "examples.bin")); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() {
		done <- browse.Write(filepath.Join(dir, "browse.bin"), browse.Build(ix, ss, ex))
	}()
	w := words{thesaurus.New(ix, ss), thesaurus.NewFunny(ix, ss), rhymes.Build(ix, ex), suggest.Build(ix, ss, ex)}
	if err := <-done; err != nil {
		return err
	}
	tmp := filepath.Join(dir, "words.gob.tmp")
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	b := bufio.NewWriterSize(f, 1<<20)
	if err := gob.NewEncoder(b).Encode(w); err != nil {
		f.Close()
		return err
	}
	if err := b.Flush(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(dir, "words.gob"))
}
