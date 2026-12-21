package app_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"sana/internal/app"
	"sana/internal/blob"
	"sana/internal/browse"
	"sana/internal/corpus"
	"sana/internal/web"
)

const rounds = 30

func paged(t *testing.T, dir string, local func(r blob.Ref) bool) (http.Handler, func() ([]blob.Ref, bool)) {
	files, sizes, whole := map[string][]byte{}, map[string]int{}, map[string][]byte{}
	read := func(name string) []byte {
		b, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		return b
	}
	for _, name := range app.HotFiles {
		full := strings.Replace(name, ".hot", ".bin", 1)
		b := read(full)
		switch full {
		case "browse.bin":
			whole[full], b = b, b[:browse.Hot(b)]
		case "examples.bin":
			whole[full], b = b, b[:corpus.Hot(b)]
		}
		files[name] = b
		sizes[full] = len(whole[full])
	}
	p := blob.NewPager(128)
	part := func(r blob.Ref) []byte {
		b := whole[r.Name]
		return b[r.Block*blob.Block : min(len(b), (r.Block+1)*blob.Block)]
	}
	p.Read = func(r blob.Ref, b []byte) bool {
		return local(r) && copy(b, part(r)) == len(b)
	}
	a, err := app.Paged(files, sizes, p)
	if err != nil {
		t.Fatal(err)
	}
	return web.Handler(a, "v"), func() ([]blob.Ref, bool) {
		m := p.Missing()
		for _, r := range m {
			b := part(r)
			copy(p.Put(r, len(b)), b)
		}
		return m, len(m) > 0
	}
}

func TestPagedMatchesWhole(t *testing.T) {
	t.Run("remote", func(t *testing.T) { match(t, func(blob.Ref) bool { return false }) })
	t.Run("local", func(t *testing.T) { match(t, func(blob.Ref) bool { return true }) })
	t.Run("mixed", func(t *testing.T) {
		seen := map[blob.Ref]bool{}
		match(t, func(r blob.Ref) bool {
			ok := seen[r] || r.Block%3 > 0
			seen[r] = true
			return ok
		})
	})
}

func match(t *testing.T, local func(r blob.Ref) bool) {
	dir := os.Getenv("SANA_DATA")
	if dir == "" {
		t.Skip("SANA_DATA not set")
	}
	a, err := app.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	whole := web.Handler(a, "v")
	part, load := paged(t, dir, local)
	type call struct{ method, path, body string }
	var calls []call
	long := ""
	for i := range a.Examples.Len() {
		if t := strings.NewReplacer("**", "", `"`, "").Replace(a.Examples.Ex(i).Text); len(strings.Fields(t)) > 28 && len(t) < 195 {
			long = `"` + t + `"`
			break
		}
	}
	for _, q := range []string{
		long, "", "kala", "kala*", `"pitkin matkaa"`, `"ja on"`, `"ei ole"`, `"ei se, joka"`, `"että se on"`, "a*", "k*", "ja", "kis* kas*",
		"syödä leipää", `"kuin kala" vesi`, "xyzzy", `"-"`, "ä*", "k* s* t* p* v* m* h* a*", `"se on ollut aina niin kuin on"`, "ahvenanmaalainen",
	} {
		for _, k := range []string{"", "kirjat", "sanonnat", "wikipedia"} {
			for _, s := range []string{"lahde", "aakkoset", "lyhyin", "uusin", "pisin", "vanhin"} {
				for _, n := range []string{"1", "40"} {
					v := url.Values{"q": {q}, "lahde": {k}, "jarj": {s}, "sivu": {n}}
					calls = append(calls, call{"GET", "/esimerkit?" + v.Encode(), ""})
				}
			}
		}
	}
	for _, q := range []string{"ka", "kan", "kissa", "kisss", "kalamaljakko", "ei", "xqzw"} {
		calls = append(calls, call{"GET", "/s?q=" + q, ""}, call{"GET", "/api/suggest?q=" + q, ""})
	}
	for i := 7; i < a.Examples.Len(); i += 9001 {
		text := strings.ReplaceAll(strings.ReplaceAll(a.Examples.Ex(i).Text, "**", ""), `"`, "")
		word, _, _ := strings.Cut(text, " ")
		calls = append(calls,
			call{"POST", "/api/funny", fmt.Sprintf(`{"text":%q,"seed":%d}`, text, i)},
			call{"POST", "/api/marks", fmt.Sprintf(`{"text":%q}`, text)},
			call{"POST", "/api/spell", fmt.Sprintf(`{"text":%q}`, text)},
			call{"POST", "/api/alternatives", fmt.Sprintf(`{"sentence":%q,"word":%q}`, text, word)})
	}
	worst, most := 0, 0
	for _, c := range calls {
		want := httptest.NewRecorder()
		whole.ServeHTTP(want, httptest.NewRequest(c.method, c.path, strings.NewReader(c.body)))
		var got *httptest.ResponseRecorder
		n, blocks := 0, 0
		for ; n <= rounds && got == nil; n++ {
			func() {
				defer func() {
					if x := recover(); x != nil {
						if _, ok := x.(blob.Miss); !ok {
							panic(x)
						}
						got = nil
					}
				}()
				got = httptest.NewRecorder()
				part.ServeHTTP(got, httptest.NewRequest(c.method, c.path, strings.NewReader(c.body)))
			}()
			if got == nil {
				m, _ := load()
				blocks += len(m)
			}
		}
		if got == nil {
			t.Errorf("%s %.80s: still missing after %d rounds, %d blocks", c.path, c.body, n, blocks)
			continue
		}
		worst, most = max(worst, n-1), max(most, blocks)
		if got.Code != want.Code || got.Body.String() != want.Body.String() {
			t.Errorf("%s %.80s: %d %d bytes, want %d %d bytes", c.path, c.body, got.Code, got.Body.Len(), want.Code, want.Body.Len())
		}
	}
	t.Logf("%d calls, at most %d rounds and %d blocks", len(calls), worst, most)
}
