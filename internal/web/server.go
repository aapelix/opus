package web

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"hash/crc32"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/a-h/templ"

	"sana/internal/app"
	"sana/internal/page"
	"sana/internal/spell"
	"sana/internal/thesaurus"
)

const (
	maxText  = 10_000
	day      = 24 * time.Hour
	patience = 5 * time.Second
)

type textRequest struct {
	Text string `json:"text"`
}

type wordRequest struct {
	Sentence string `json:"sentence"`
	Word     string `json:"word"`
}

type server struct {
	a       *app.App
	version string
	busy    chan struct{}
	mu      sync.Mutex
	today   uint64
	daily   *page.Daily
	files   []wordFile
	byPath  map[string][]byte
}

func Version(data string) string {
	h := crc32.NewIEEE()
	if exe, err := os.Executable(); err == nil {
		if b, err := os.ReadFile(exe); err == nil {
			h.Write(b)
		}
	}
	files, _ := filepath.Glob(filepath.Join(data, "*"))
	for _, f := range files {
		if st, err := os.Stat(f); err == nil {
			fmt.Fprintln(h, st.Name(), st.Size(), st.ModTime().UnixNano())
		}
	}
	return fmt.Sprintf("%08x", h.Sum32())
}

func cache(h http.Header, browser, edge time.Duration) {
	h.Set("Cache-Control", fmt.Sprintf("public, max-age=%d", int(browser.Seconds())))
	h.Set("Cloudflare-CDN-Cache-Control", fmt.Sprintf("public, max-age=%d, stale-while-revalidate=604800", int(edge.Seconds())))
}

func (s *server) fresh(w http.ResponseWriter, r *http.Request, tag string) bool {
	etag := `W/"` + s.version + tag + `"`
	w.Header().Set("ETag", etag)
	if !strings.Contains(r.Header.Get("If-None-Match"), etag) {
		return false
	}
	w.WriteHeader(http.StatusNotModified)
	return true
}

func render(w http.ResponseWriter, r *http.Request, status int, c templ.Component) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(status)
	if err := c.Render(r.Context(), w); err != nil && r.Context().Err() == nil {
		log.Printf("%s: %v", r.URL.Path, err)
	}
}

func (s *server) static(f func(r *http.Request) templ.Component) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cache(w.Header(), 5*time.Minute, day)
		if !s.fresh(w, r, "") {
			render(w, r, http.StatusOK, f(r))
		}
	}
}

func redirect(w http.ResponseWriter, r *http.Request, to string) {
	cache(w.Header(), 5*time.Minute, day)
	http.Redirect(w, r, to, http.StatusFound)
}

func (s *server) dailyOf(today uint64) *page.Daily {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.today != today || s.daily == nil {
		s.today, s.daily = today, page.DailyOf(s.a, today)
	}
	return s.daily
}

func (s *server) home(w http.ResponseWriter, r *http.Request) {
	now := time.Now()
	today := uint64(now.Unix() / 86400)
	d := s.dailyOf(today)
	left := now.Truncate(day).Add(day).Sub(now)
	h := w.Header()
	h.Set("Cache-Control", fmt.Sprintf("public, max-age=%d", int(min(left, 5*time.Minute).Seconds())))
	h.Set("Cloudflare-CDN-Cache-Control", fmt.Sprintf("public, max-age=%d", int(min(left, time.Hour).Seconds())))
	if !s.fresh(w, r, "-"+itoa(int(today))) {
		render(w, r, http.StatusOK, Home(d))
	}
}

func (s *server) word(w http.ResponseWriter, r *http.Request) {
	lemma := r.PathValue("lemma")
	p, ok := page.Word(s.a, lemma, r.URL.Query().Get("muoto"))
	if !ok {
		redirect(w, r, "/s?q="+page.PathEscape(lemma))
		return
	}
	cache(w.Header(), 5*time.Minute, day)
	if !s.fresh(w, r, "") {
		render(w, r, http.StatusOK, Word(p))
	}
}

func (s *server) form(w http.ResponseWriter, r *http.Request) {
	f := ""
	if page.IsFormOf(s.a, r.PathValue("lemma"), r.PathValue("form")) {
		f = r.PathValue("form")
	}
	cache(w.Header(), time.Hour, day)
	render(w, r, http.StatusOK, searched(f))
}

func (s *server) search(w http.ResponseWriter, r *http.Request) {
	p, to := page.Search(s.a, r.URL.Query().Get("q"))
	if to != "" {
		redirect(w, r, to)
		return
	}
	cache(w.Header(), 5*time.Minute, day)
	if !s.fresh(w, r, "") {
		render(w, r, http.StatusOK, Search(p))
	}
}

func (s *server) suggest(w http.ResponseWriter, r *http.Request) {
	cache(w.Header(), time.Hour, day)
	render(w, r, http.StatusOK, Suggestions(page.Suggest(s.a, r.URL.Query().Get("q"))))
}

func read(w http.ResponseWriter, r *http.Request, v any, texts ...*string) bool {
	err := json.UnmarshalRead(http.MaxBytesReader(w, r.Body, 1<<20), v)
	_, large := errors.AsType[*http.MaxBytesError](err)
	for _, t := range texts {
		large = large || utf8.RuneCountInString(*t) > maxText
	}
	switch {
	case large:
		http.Error(w, "too large", http.StatusRequestEntityTooLarge)
	case err != nil:
		http.Error(w, "bad request", http.StatusBadRequest)
	}
	return !large && err == nil
}

func (s *server) heavy(f http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		wait := time.NewTimer(patience)
		defer wait.Stop()
		select {
		case s.busy <- struct{}{}:
			defer func() { <-s.busy }()
			w.Header().Set("Cache-Control", "no-store")
			f(w, r)
		case <-r.Context().Done():
		case <-wait.C:
			w.Header().Set("Retry-After", "5")
			http.Error(w, "busy", http.StatusServiceUnavailable)
		}
	}
}

func sendJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.MarshalWrite(w, v)
}

func (s *server) funny(w http.ResponseWriter, r *http.Request) {
	var q thesaurus.Request
	if read(w, r, &q, &q.Text) {
		sendJSON(w, s.a.Funny.Rewrite(s.a.Thesaurus, s.a.Index, s.a.Examples, q))
	}
}

func (s *server) marks(w http.ResponseWriter, r *http.Request) {
	var q textRequest
	if read(w, r, &q, &q.Text) {
		sendJSON(w, s.a.Thesaurus.Marks(s.a.Index, s.a.First, q.Text))
	}
}

func (s *server) reading(w http.ResponseWriter, r *http.Request) {
	var q textRequest
	if read(w, r, &q, &q.Text) {
		sendJSON(w, page.Read(s.a, q.Text))
	}
}

func (s *server) spelling(w http.ResponseWriter, r *http.Request) {
	var q textRequest
	if read(w, r, &q, &q.Text) {
		sendJSON(w, spell.Check(s.a.Index, s.a.Suggest.Weight, q.Text))
	}
}

func (s *server) alternatives(w http.ResponseWriter, r *http.Request) {
	var q wordRequest
	if read(w, r, &q, &q.Sentence, &q.Word) {
		render(w, r, http.StatusOK, Alternatives(q.Word, s.a.Thesaurus.Suggest(s.a.Index, s.a.First, s.a.Examples, q.Sentence, q.Word)))
	}
}

func (s *server) file(w http.ResponseWriter, r *http.Request) {
	b, ok := s.byPath[r.URL.Path]
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	http.ServeContent(w, r, r.PathValue("name"), time.Time{}, bytes.NewReader(b))
}

func missing(w http.ResponseWriter, r *http.Request) {
	if p := strings.TrimRight(r.URL.Path, "/"); p != r.URL.Path && strings.HasPrefix(p, "/") && !strings.HasPrefix(p, "//") {
		r.URL.Path = p
		http.Redirect(w, r, r.URL.RequestURI(), http.StatusMovedPermanently)
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	render(w, r, http.StatusNotFound, Missing())
}

func Handler(a *app.App, version string) http.Handler {
	s := &server{a: a, version: version, busy: make(chan struct{}, runtime.GOMAXPROCS(0)), files: wordFiles(a.List), byPath: map[string][]byte{}}
	for _, f := range s.files {
		s.byPath[f.Path] = f.Body
	}
	for _, f := range files {
		s.byPath[f.path] = f.body
	}
	m := http.NewServeMux()
	m.HandleFunc("GET /{$}", s.home)
	m.HandleFunc("GET /w/{lemma}", s.word)
	m.HandleFunc("GET /s", s.search)
	m.HandleFunc("GET /esimerkit", s.static(func(r *http.Request) templ.Component {
		q := r.URL.Query()
		return Browse(page.Browse(a, q.Get("q"), q.Get("lahde"), q.Get("jarj"), q.Get("sivu")))
	}))
	m.HandleFunc("GET /tietoa", s.static(func(*http.Request) templ.Component { return About() }))
	m.HandleFunc("GET /tietosuoja", s.static(func(*http.Request) templ.Component { return Privacy() }))
	m.HandleFunc("GET /ehdot", s.static(func(*http.Request) templ.Component { return Terms() }))
	m.HandleFunc("GET /tyhmennys", s.static(func(*http.Request) templ.Component { return Funny() }))
	m.HandleFunc("GET /tyhmennys/kasin", s.static(func(*http.Request) templ.Component { return Manual() }))
	m.HandleFunc("GET /kaannos", s.static(func(*http.Request) templ.Component { return Translate() }))
	m.HandleFunc("GET /lukija", s.static(func(*http.Request) templ.Component { return Reader() }))
	m.HandleFunc("GET /oikoluku", s.static(func(*http.Request) templ.Component { return Spell() }))
	m.HandleFunc("GET /omat", s.static(func(*http.Request) templ.Component { return Mine() }))
	m.HandleFunc("GET /sanat", s.static(func(*http.Request) templ.Component { return Words(s.files) }))
	m.HandleFunc("GET /tilastot", s.static(func(*http.Request) templ.Component { return Stats(a.Stats) }))
	m.HandleFunc("GET /tili", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		render(w, r, http.StatusOK, SignIn(slots{}))
	})
	m.HandleFunc("GET /api/suggest", s.suggest)
	m.HandleFunc("POST /api/funny", s.heavy(s.funny))
	m.HandleFunc("POST /api/marks", s.heavy(s.marks))
	m.HandleFunc("POST /api/alternatives", s.heavy(s.alternatives))
	m.HandleFunc("POST /api/read", s.heavy(s.reading))
	m.HandleFunc("POST /api/spell", s.heavy(s.spelling))
	m.HandleFunc("GET /a/{hash}/{name}", s.file)
	m.HandleFunc("GET /logo.png", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=86400")
		http.ServeContent(w, r, "logo.png", time.Time{}, bytes.NewReader(files["logo.png"].body))
	})
	m.HandleFunc("GET /robots.txt", robots)
	m.HandleFunc("GET /sitemap.xml", s.sitemaps)
	m.HandleFunc("GET /sitemap/{part}", s.sitemap)
	m.HandleFunc("/", missing)
	m.HandleFunc("GET /api/form/{lemma}/{form}", s.form)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		m.ServeHTTP(w, r)
	})
}
