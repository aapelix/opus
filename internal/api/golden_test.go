package api

import (
	"bufio"
	"encoding/json/v2"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"

	"sana/internal/app"
	"sana/internal/thesaurus"
)

var loaded = sync.OnceValues(func() (*app.App, error) { return app.Open(os.Getenv("SANA_DATA")) })

func golden(t *testing.T, name string, each func(line map[string]any) (want, got any)) {
	dir := os.Getenv("SANA_GOLDEN")
	if dir == "" || os.Getenv("SANA_DATA") == "" {
		t.Skip("SANA_GOLDEN and SANA_DATA not set")
	}
	a, err := loaded()
	if err != nil {
		t.Fatal(err)
	}
	_ = a
	f, err := os.Open(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	s.Buffer(nil, 1<<28)
	bad, n := 0, 0
	for s.Scan() {
		var line map[string]any
		if err := json.Unmarshal(s.Bytes(), &line); err != nil {
			t.Fatal(err)
		}
		want, got := each(line)
		n++
		w, g := normal(want), normal(roundtrip(t, got))
		if !reflect.DeepEqual(w, g) {
			bad++
			if bad <= 3 {
				wb, _ := json.Marshal(w)
				gb, _ := json.Marshal(g)
				t.Errorf("line %d\nwant %s\ngot  %s", n, cut(wb), cut(gb))
			}
		}
	}
	if bad > 0 {
		t.Errorf("%s: %d of %d differ", name, bad, n)
	}
}

func cut(b []byte) string {
	if len(b) > 3000 {
		return string(b[:3000]) + "…"
	}
	return string(b)
}

func roundtrip(t *testing.T, v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func normal(v any) any {
	switch x := v.(type) {
	case map[string]any:
		for k, e := range x {
			if e == nil {
				delete(x, k)
			} else {
				x[k] = normal(e)
			}
		}
	case []any:
		for i := range x {
			x[i] = normal(x[i])
		}
	}
	return v
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

func TestGoldenWrite(t *testing.T) {
	golden(t, "write.jsonl", func(l map[string]any) (any, any) {
		a, _ := loaded()
		text := str(l["text"])
		var funny []any
		for _, seed := range []uint64{0, 1, 7, 123456789} {
			funny = append(funny, a.Funny.Rewrite(a.Thesaurus, a.Index, a.Examples, text, seed))
		}
		var alts []any
		for i, w := range thesaurus.Words(text) {
			if i == 6 {
				break
			}
			word := text[w[0]:w[1]]
			alts = append(alts, map[string]any{"word": word, "s": a.Thesaurus.Suggest(a.Index, a.Senses, a.Examples, text, word)})
		}
		return l, map[string]any{"text": text, "funny": funny, "marks": a.Thesaurus.Marks(a.Index, a.Senses, text), "alternatives": alts}
	})
}

func TestGoldenBrowse(t *testing.T) {
	golden(t, "browse.jsonl", func(l map[string]any) (any, any) {
		a, _ := loaded()
		out := map[string]any{"q": l["q"], "page": Browse(a, str(l["q"]), str(l["lahde"]), str(l["jarj"]), str(l["sivu"]))}
		for _, k := range []string{"lahde", "jarj", "sivu"} {
			if v, ok := l[k]; ok {
				out[k] = v
			}
		}
		return l, out
	})
}

func TestGoldenDaily(t *testing.T) {
	golden(t, "daily.jsonl", func(l map[string]any) (any, any) {
		a, _ := loaded()
		return l, map[string]any{"day": l["day"], "daily": DailyOf(a, uint64(l["day"].(float64)))}
	})
}

func TestGoldenWord(t *testing.T) {
	golden(t, "word.jsonl", func(l map[string]any) (any, any) {
		a, _ := loaded()
		out := map[string]any{"lemma": l["lemma"]}
		for _, k := range []string{"muoto"} {
			if v, ok := l[k]; ok {
				out[k] = v
			}
		}
		if p, ok := Word(a, str(l["lemma"]), str(l["muoto"])); ok {
			out["page"] = p
		}
		return l, out
	})
}

func TestGoldenSearchPage(t *testing.T) {
	golden(t, "search.jsonl", func(l map[string]any) (any, any) {
		a, _ := loaded()
		q := str(l["q"])
		want := map[string]any{"page": l["page"], "suggest": l["suggest"]}
		var page any
		p, to := Search(a, q)
		if to != "" {
			page = Redirect{to}
		} else {
			page = p
		}
		got := map[string]any{"page": page, "suggest": Suggest(a, q)}
		if p, ok := l["page"].(map[string]any); ok && str(p["note"]) != "" {
			delete(want, "page")
			delete(got, "page")
		}
		return want, got
	})
}
