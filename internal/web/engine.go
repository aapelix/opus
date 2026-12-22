package web

import (
	"encoding/json/v2"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/a-h/templ"

	"sana/internal/app"
	"sana/internal/blob"
	"sana/internal/browse"
	"sana/internal/corpus"
	"sana/internal/page"
)

const hotPart = 1 << 20

// engineFiles are the files the engine keeps in memory, in the order it
// numbers them. A .hot file is the start of a .bin file, whose rest the
// engine reads in blocks.
var engineFiles = []string{
	"entries.bin", "postings.bin", "forms.fst", "lemmas.fst", "first.bin", "words.bin", "pages.bin", "examples.hot", "browse.hot",
}

type data struct {
	Version string         `json:"version"`
	Files   string         `json:"files"`
	Hot     []string       `json:"hot"`
	Sizes   map[string]int `json:"sizes"`
	Part    int            `json:"part"`
}

// ExportEngine writes what the engine in engine/ reads.
func ExportEngine(a *app.App, src, dir string) error {
	o := newOut(filepath.Join(dir, "engine"))
	pages, err := enginePages()
	if err != nil {
		return err
	}
	made := map[string][]byte{"words.bin": app.EngineWords(a), "pages.bin": pages}
	hot := map[string]func([]byte) int{"browse.hot": browse.Hot, "examples.hot": corpus.Hot}
	d := data{Version: Version(src), Hot: engineFiles, Sizes: map[string]int{}, Part: hotPart}
	split := func(name string, b []byte, size int) error {
		for i := 0; i < len(b); i += size {
			if err := o.write(fmt.Sprintf("%s/%d", name, i/size), b[i:min(i+size, len(b))]); err != nil {
				return err
			}
		}
		return nil
	}
	for _, name := range engineFiles {
		full := strings.Replace(name, ".hot", ".bin", 1)
		b := made[name]
		if b == nil {
			if b, err = os.ReadFile(filepath.Join(src, full)); err != nil {
				return err
			}
		}
		if f, ok := hot[name]; ok {
			d.Sizes[full] = len(b)
			if err := split(full, b, blob.Block); err != nil {
				return err
			}
			b = b[:f(b)]
		}
		d.Sizes[name] = len(b)
		if err := split("hot/"+name, b, hotPart); err != nil {
			return err
		}
	}
	if d.Files, err = o.manifest(""); err != nil {
		return err
	}
	if err := o.prune(); err != nil {
		return err
	}
	fmt.Printf("engine %d files, %d MB\n", o.n, o.bytes>>20)
	return writeJSON(filepath.Join(dir, "data.json"), d)
}

// enginePages are the pages the engine answers with, each cut where the query
// and the content of <main> go; see engine/src/pages.rs.
func enginePages() ([]byte, error) {
	var w blob.Writer
	for _, p := range []struct {
		c     templ.Component
		parts int
	}{
		{Search(page.SearchPage{Q: gap}), 4},
		{Search(page.SearchPage{}), 0},
		{Browse(page.BrowsePage{Query: gap}), 3},
		{Browse(page.BrowsePage{}), 2},
		{Missing(), 0},
	} {
		s, err := markup(p.c)
		if err != nil {
			return nil, err
		}
		if p.parts == 0 {
			w.Str(s)
			continue
		}
		before, rest, _ := strings.Cut(s, mainOpen)
		_, after, ok := strings.Cut(rest, "</main>")
		parts := strings.Split(before+mainOpen+gap+"</main>"+after, gap)
		if !ok || len(parts) != p.parts {
			return nil, fmt.Errorf("a page for the engine is in %d parts, not %d", len(parts), p.parts)
		}
		for _, x := range parts {
			w.Str(x)
		}
	}
	return w.B, nil
}

func writeJSON(name string, v any) error {
	b, err := json.Marshal(v, json.Deterministic(true))
	if err != nil {
		return err
	}
	return os.WriteFile(name, b, 0o644)
}
