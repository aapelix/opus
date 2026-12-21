package web

import (
	"encoding/json/v2"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
	"unicode/utf16"

	"sana/internal/app"
	"sana/internal/page"
	"sana/internal/spell"
)

var loaded = sync.OnceValues(func() (http.Handler, error) {
	data := os.Getenv("SANA_DATA")
	a, err := app.Open(data)
	if err != nil {
		return nil, err
	}
	return Handler(a, Version(data)), nil
})

func send(t *testing.T, method, target, body string, header ...string) *httptest.ResponseRecorder {
	t.Helper()
	if os.Getenv("SANA_DATA") == "" {
		t.Skip("SANA_DATA not set")
	}
	h, err := loaded()
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	for i := 0; i < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestRoutes(t *testing.T) {
	for _, c := range []struct {
		path, has string
		status    int
	}{
		{"/", `href="/s"`, 200},
		{"/w/p%C3%A4iv%C3%A4", "<h1>päivä</h1>", 200},
		{"/w/eiolesana", "/s?q=eiolesana", 302},
		{"/s?q=kissalle", "/w/kissa?muoto=kissalle", 302},
		{"/s", " autofocus", 200},
		{"/s?q=kisss", "kissa", 200},
		{"/esimerkit?q=kala&sivu=2", "kala", 200},
		{"/tietoa", "Tietoa", 200},
		{"/tilastot", "saippuakauppias", 200},
		{"/sanat", "sanat-k.txt", 200},
		{"/tietoa/", "/tietoa", 301},
		{"/tyhmennys", "Arvo uudestaan", 200},
		{"/tyhmennys/kasin", "Kopioi", 200},
		{"/kaannos", "Englanniksi", 200},
		{"/lukija", "Luettava teksti", 200},
		{"/oikoluku", "Tarkistettava teksti", 200},
		{"/omat", "Omat sanat", 200},
		{"/w/kissa", `data-save="kissa"`, 200},
		{"/tili", "Lähetä koodi", 200},
		{"/tietosuoja", "Rekisterinpitäjä", 200},
		{"/ehdot", "Peruuttamisoikeus", 200},
		{"/api/suggest?q=ka", ">kala</b>", 200},
		{"/robots.txt", "https://example.com/sitemap.xml", 200},
		{"/sitemap.xml", "https://example.com/sitemap/0.xml", 200},
		{"/sitemap/0.xml", "<loc>https://example.com/w/", 200},
		{"/sitemap/99.xml", "", 404},
		{"/a/00000000/logo.png", "", 404},
		{asset("logo.png"), "PNG", 200},
		{"/ei/ole", "", 404},
	} {
		w := send(t, "GET", c.path, "")
		if w.Code != c.status || !strings.Contains(w.Body.String()+w.Header().Get("Location"), c.has) {
			t.Errorf("%s: %d %s %.200s", c.path, w.Code, w.Header().Get("Location"), w.Body)
		}
	}
}

func TestEscapes(t *testing.T) {
	for _, p := range []string{"/s?q=", "/esimerkit?q=", "/api/suggest?q=", "/w/kissa?muoto="} {
		w := send(t, "GET", p+"%22%3E%3Cimg+src%3Dx%3E", "")
		if strings.Contains(w.Body.String(), "<img src=x>") {
			t.Errorf("%s is not escaped", p)
		}
	}
	w := send(t, "POST", "/api/alternatives", `{"sentence":"<img src=x>","word":"<img src=x>"}`)
	if w.Code != 200 || strings.Contains(w.Body.String(), "<img src=x>") {
		t.Errorf("alternatives: %d %.200s", w.Code, w.Body)
	}
}

func TestReads(t *testing.T) {
	w := send(t, "POST", "/api/read", `{"text":"😀 Talossani asui <b>kissoja</b>."}`)
	var got page.ReadPage
	if err := json.Unmarshal(w.Body.Bytes(), &got); w.Code != 200 || err != nil {
		t.Fatalf("%d %v %.200s", w.Code, err, w.Body)
	}
	text := utf16.Encode([]rune("😀 Talossani asui <b>kissoja</b>."))
	var words []string
	for _, x := range got.Words {
		words = append(words, string(utf16.Decode(text[x[0]:x[1]])))
	}
	if strings.Join(words, " ") != "Talossani asui b kissoja b" {
		t.Errorf("words %q", words)
	}
	first := got.Found[got.Words[0][2]]
	if len(first.Readings) == 0 || first.Readings[0].Lemma != "talo" || !slices.Contains(first.Readings[0].Forms, "inessiivi, yksikkö, omistusliite -ni (minun)") {
		t.Errorf("talossani: %+v", first)
	}
}

func TestSpells(t *testing.T) {
	text := "😀 Menin kauppan <b>ja ja</b>."
	w := send(t, "POST", "/api/spell", fmt.Sprintf(`{"text":%q}`, text))
	var got []spell.Issue
	if err := json.Unmarshal(w.Body.Bytes(), &got); w.Code != 200 || err != nil || len(got) != 2 {
		t.Fatalf("%d %v %.200s", w.Code, err, w.Body)
	}
	units := utf16.Encode([]rune(text))
	if s := string(utf16.Decode(units[got[0].Start:got[0].End])); s != "kauppan" || got[0].Fixes[0] != "kaupan" {
		t.Errorf("typo: %q %+v", s, got[0])
	}
	if s := string(utf16.Decode(units[got[1].Start:got[1].End])); s != " ja" || got[1].Kind != "repeat" {
		t.Errorf("repeat: %q %+v", s, got[1])
	}
}

func TestRevalidates(t *testing.T) {
	for _, p := range []string{"/", "/w/kissa", "/tietoa"} {
		first := send(t, "GET", p, "")
		again := send(t, "GET", p, "", "If-None-Match", first.Header().Get("ETag"))
		if first.Header().Get("ETag") == "" || again.Code != 304 || again.Body.Len() != 0 {
			t.Errorf("%s: %q %d", p, first.Header().Get("ETag"), again.Code)
		}
		if !strings.Contains(first.Header().Get("Cloudflare-CDN-Cache-Control"), "max-age=") {
			t.Errorf("%s has no edge caching", p)
		}
	}
}

func TestLimitsText(t *testing.T) {
	long := `{"text":"` + strings.Repeat("ä", maxText) + `"}`
	for body, want := range map[string]int{
		`{"text":"Kissa nukkuu."}`: 200,
		long:                       200,
		`{"text":"a` + long[9:]:    413,
		`{"text":"` + strings.Repeat("a", 1<<20) + `"}`: 413,
		`{`: 400,
	} {
		if w := send(t, "POST", "/api/read", body); w.Code != want {
			t.Errorf("read %.20s… (%d bytes): %d, want %d", body, len(body), w.Code, want)
		}
		if w := send(t, "POST", "/api/spell", body); w.Code != want {
			t.Errorf("spell %.20s… (%d bytes): %d, want %d", body, len(body), w.Code, want)
		}
		if w := send(t, "POST", "/api/marks", body); w.Code != want {
			t.Errorf("%.20s… (%d bytes): %d, want %d", body, len(body), w.Code, want)
		}
	}
}

func TestSheds(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		s := &server{busy: make(chan struct{}, 1)}
		release := make(chan struct{})
		h := s.heavy(func(http.ResponseWriter, *http.Request) { <-release })
		go h(httptest.NewRecorder(), httptest.NewRequest("POST", "/", nil))
		synctest.Wait()
		w, start := httptest.NewRecorder(), time.Now()
		h(w, httptest.NewRequest("POST", "/", nil))
		if w.Code != http.StatusServiceUnavailable || w.Header().Get("Retry-After") == "" || time.Since(start) != patience {
			t.Errorf("%d after %v", w.Code, time.Since(start))
		}
		close(release)
	})
}

func TestWordFiles(t *testing.T) {
	page := send(t, "GET", "/sanat", "").Body.String()
	path := regexp.MustCompile(`/a/[0-9a-f]+/sanat-k\.txt`).FindString(page)
	if path == "" {
		t.Fatal("no file for k on /sanat")
	}
	w := send(t, "GET", path, "")
	if w.Code != 200 || !strings.Contains(w.Body.String(), "\nkissa\t2\t") || w.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
		t.Errorf("%s: %d %q %.100s", path, w.Code, w.Header().Get("Cache-Control"), w.Body)
	}
	if w := send(t, "GET", "/a/00000000/sanat-k.txt", ""); w.Code != 404 {
		t.Errorf("a stale word file: %d", w.Code)
	}
}

func TestAssets(t *testing.T) {
	ref := regexp.MustCompile(`/a/[0-9a-f]{8}/[\w.-]+`)
	for _, p := range []string{"/", "/w/kissa", "/tyhmennys", "/tyhmennys/kasin", "/kaannos", "/lukija", "/oikoluku", "/omat", "/sanat", "/tilastot", "/esimerkit", "/tili"} {
		page := send(t, "GET", p, "").Body.String()
		if strings.Contains(page, "<style>") {
			t.Errorf("%s has inline styles", p)
		}
		for _, path := range ref.FindAllString(page, -1) {
			w := send(t, "GET", path, "")
			if w.Code != 200 || w.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
				t.Errorf("%s: %s: %d", p, path, w.Code)
			}
			for _, inner := range ref.FindAllString(w.Body.String(), -1) {
				if send(t, "GET", inner, "").Code != 200 {
					t.Errorf("%s: %s: %s is missing", p, path, inner)
				}
			}
		}
	}
}
