package app

import (
	"bufio"
	"bytes"
	"encoding/gob"
	"os"
	"path/filepath"

	"sana/internal/blob"
	"sana/internal/browse"
	"sana/internal/corpus"
	"sana/internal/dict"
	"sana/internal/etym"
	"sana/internal/rhymes"
	"sana/internal/senses"
	"sana/internal/stats"
	"sana/internal/suggest"
	"sana/internal/thesaurus"
)

type App struct {
	Index     *dict.Index
	Senses    *senses.Senses
	First     *senses.First
	Examples  *corpus.Examples
	Browse    *browse.Browse
	Thesaurus *thesaurus.Thesaurus
	Funny     *thesaurus.Funny
	Rhymes    *rhymes.Rhymes
	Etym      *etym.Etym
	Suggest   *suggest.Words
	Stats     *stats.Stats
	List      []byte
}

type Words struct {
	Thesaurus *thesaurus.Thesaurus
	Funny     *thesaurus.Funny
	Suggest   *suggest.Words
}

func readGob(path string, v any) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	return gob.NewDecoder(bufio.NewReaderSize(f, 1<<20)).Decode(v)
}

func writeGob(path string, v any) error {
	var b bytes.Buffer
	if err := gob.NewEncoder(&b).Encode(v); err != nil {
		return err
	}
	return blob.Write(path, b.Bytes())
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
	if a.First, err = senses.OpenFirst(dir); err != nil {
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
	if a.Stats, err = stats.Open(filepath.Join(dir, "stats.json")); err != nil {
		return nil, err
	}
	if a.List, err = os.ReadFile(filepath.Join(dir, "sanat.txt")); err != nil {
		return nil, err
	}
	var w Words
	if err := readGob(filepath.Join(dir, "words.gob"), &w); err != nil {
		return nil, err
	}
	a.Thesaurus, a.Funny, a.Suggest = w.Thesaurus, w.Funny, w.Suggest
	return a, readGob(filepath.Join(dir, "rhymes.gob"), &a.Rhymes)
}

var HotFiles = []string{
	"entries.bin", "postings.bin", "forms.fst", "lemmas.fst", "first.bin", "words.gob", "examples.hot", "browse.hot",
}

func Paged(files map[string][]byte, sizes map[string]int, p *blob.Pager) (*App, error) {
	a := &App{First: senses.FirstFrom(files["first.bin"])}
	var err error
	if a.Index, err = dict.Load(func(name string) ([]byte, error) { return files[name], nil }); err != nil {
		return nil, err
	}
	a.Examples = corpus.FromBlob(blob.Paged("examples.bin", files["examples.hot"], sizes["examples.bin"], p))
	a.Browse = browse.FromBlob(blob.Paged("browse.bin", files["browse.hot"], sizes["browse.bin"], p), a.Examples)
	var w Words
	if err := gob.NewDecoder(bytes.NewReader(files["words.gob"])).Decode(&w); err != nil {
		return nil, err
	}
	a.Thesaurus, a.Funny, a.Suggest = w.Thesaurus, w.Funny, w.Suggest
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
	if err := stats.Build(ix, ex).Write(filepath.Join(dir, "stats.json")); err != nil {
		return err
	}
	if err := blob.Write(filepath.Join(dir, "sanat.txt"), stats.List(ix)); err != nil {
		return err
	}
	done := make(chan error, 1)
	go func() {
		done <- blob.Write(filepath.Join(dir, "browse.bin"), browse.Build(ix, ss, ex))
	}()
	if err := blob.Write(filepath.Join(dir, "first.bin"), senses.BuildFirst(ss)); err != nil {
		return err
	}
	w := Words{thesaurus.New(ix, ss), thesaurus.NewFunny(ix), suggest.Build(ix, ss, ex)}
	if err := writeGob(filepath.Join(dir, "words.gob"), w); err != nil {
		return err
	}
	if err := writeGob(filepath.Join(dir, "rhymes.gob"), rhymes.Build(ix, ex)); err != nil {
		return err
	}
	return <-done
}
