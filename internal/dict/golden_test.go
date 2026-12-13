package dict

import (
	"bufio"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
)

var opened = sync.OnceValues(func() (*Index, error) { return Open(os.Getenv("SANA_DATA")) })

func golden(t *testing.T, name string, f func(line map[string]any) map[string]any) {
	dir := os.Getenv("SANA_GOLDEN")
	if dir == "" || os.Getenv("SANA_DATA") == "" {
		t.Skip("SANA_GOLDEN and SANA_DATA not set")
	}
	file, err := os.Open(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	sc := bufio.NewScanner(file)
	sc.Buffer(nil, 1<<28)
	bad := 0
	for sc.Scan() {
		var line map[string]any
		if err := json.Unmarshal(sc.Bytes(), &line); err != nil {
			t.Fatal(err)
		}
		got := f(line)
		if n, ok := got["note"]; ok && (n != "" || line["note"] != "") {
			delete(got, "note")
			delete(got, "hits")
		}
		for k, v := range got {
			b, _ := json.Marshal(v)
			var g any
			json.Unmarshal(b, &g)
			if !reflect.DeepEqual(g, line[k]) {
				want, _ := json.Marshal(line[k])
				t.Errorf("%v %s:\n got %s\nwant %s", line["q"], k, b, want)
				bad++
			}
		}
		if bad > 20 {
			t.Fatal("too many")
		}
	}
}

func TestGoldenParadigm(t *testing.T) {
	ix, err := opened()
	if err != nil {
		t.Skip(err)
	}
	golden(t, "paradigm.jsonl", func(l map[string]any) map[string]any {
		id := uint32(l["id"].(float64))
		r, fs, _ := ix.Paradigm(id)
		forms := make([][2]string, len(fs))
		for i, f := range fs {
			forms[i] = [2]string{f.Tag, f.Text}
		}
		var syl any
		if s, h := ix.SyllablesAndHead(id); s != nil {
			syl = []any{s, h}
		}
		var parts any
		if p := ix.PartsOfEntry(id); p != nil {
			v := make([][2]string, len(p))
			for i, x := range p {
				v[i] = [2]string{x.Surface, x.Lemma}
			}
			parts = v
		}
		return map[string]any{"lemma": r.Lemma, "forms": forms, "syllables": syl, "parts": parts}
	})
}

func hitsJSON(h []Hit) []map[string]any {
	out := []map[string]any{}
	for _, x := range h {
		out = append(out, map[string]any{"id": x.ID, "lemma": x.Lemma, "form": x.Form})
	}
	return out
}

func orEmpty[T any](v []T) []T {
	if v == nil {
		return []T{}
	}
	return v
}

func TestGoldenSearch(t *testing.T) {
	ix, err := opened()
	if err != nil {
		t.Skip(err)
	}
	golden(t, "search.jsonl", func(l map[string]any) map[string]any {
		q := l["q"].(string)
		hits, note := ix.Search(q)
		var split, unknown any
		if s := ix.SplitCompound(q); s != nil {
			split = s
		}
		if p := ix.PartsOfUnknown(q); p != nil {
			v := make([][2]string, len(p))
			for i, x := range p {
				v[i] = [2]string{x.Surface, x.Lemma}
			}
			unknown = v
		}
		return map[string]any{
			"exact": hitsJSON(ix.Exact(q)), "hits": hitsJSON(hits), "note": note,
			"lookup": orEmpty(ix.Lookup(q)), "lookupAll": orEmpty(ix.LookupAll(q)),
			"split": split, "unknown": unknown, "suggest50": orEmpty(ix.Suggest(q, 50)),
		}
	})
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func TestGoldenAnalyse(t *testing.T) {
	ix, err := opened()
	if err != nil {
		t.Skip(err)
	}
	golden(t, "analyse.jsonl", func(l map[string]any) map[string]any {
		w := l["w"].(string)
		var as []map[string]any
		for _, a := range ix.Analyse(w) {
			tags := make([][2]string, len(a.Tags))
			for i, x := range a.Tags {
				tags[i] = [2]string{x.Form, x.Case}
			}
			as = append(as, map[string]any{"id": a.ID, "tags": tags, "possessive": nullable(a.Endings.Possessive), "clitic": nullable(a.Endings.Clitic)})
		}
		var split any
		if s := ix.SplitCompound(w); s != nil {
			split = s
		}
		return map[string]any{"a": orEmpty(as), "lookup": orEmpty(ix.Lookup(w)), "split": split}
	})
}
