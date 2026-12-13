package api

import (
	"encoding/json/v2"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/klauspost/compress/gzhttp"

	"sana/internal/app"
)

const maxText = 10_000

type TextRequest struct {
	Text string `json:"text"`
	Seed uint32 `json:"seed"`
}

type WordRequest struct {
	Sentence string `json:"sentence"`
	Word     string `json:"word"`
}

type server struct {
	a     *app.App
	mu    sync.Mutex
	day   uint64
	daily *Daily
}

func send(w http.ResponseWriter, status int, cache string, v any) {
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", cache)
	w.WriteHeader(status)
	json.MarshalWrite(w, v)
}

func read(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.UnmarshalRead(http.MaxBytesReader(w, r.Body, 1<<20), v); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			http.Error(w, "too large", http.StatusRequestEntityTooLarge)
		} else {
			http.Error(w, "bad request", http.StatusBadRequest)
		}
		return false
	}
	return true
}

func tooLong(w http.ResponseWriter, s string, n int) bool {
	if utf8.RuneCountInString(s) > n {
		http.Error(w, "too large", http.StatusRequestEntityTooLarge)
		return true
	}
	return false
}

const (
	noStore = "no-store"
	hour    = "public, max-age=3600, s-maxage=86400"
)

func (s *server) word(w http.ResponseWriter, r *http.Request) {
	lemma := r.PathValue("lemma")
	p, ok := Word(s.a, lemma, r.URL.Query().Get("muoto"))
	if !ok {
		send(w, http.StatusNotFound, "public, max-age=300", Redirect{"/s?q=" + PathEscape(lemma)})
		return
	}
	send(w, http.StatusOK, "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800", p)
}

func (s *server) search(w http.ResponseWriter, r *http.Request) {
	p, to := Search(s.a, r.URL.Query().Get("q"))
	if to != "" {
		send(w, http.StatusOK, "public, max-age=60, s-maxage=3600", Redirect{to})
		return
	}
	send(w, http.StatusOK, "public, max-age=60, s-maxage=3600", p)
}

func (s *server) suggest(w http.ResponseWriter, r *http.Request) {
	send(w, http.StatusOK, hour, Suggest(s.a, r.URL.Query().Get("q")))
}

func (s *server) browse(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	send(w, http.StatusOK, hour, Browse(s.a, q.Get("q"), q.Get("lahde"), q.Get("jarj"), q.Get("sivu")))
}

func (s *server) today(w http.ResponseWriter, r *http.Request) {
	day := uint64(time.Now().Unix() / 86400)
	s.mu.Lock()
	if s.day != day || s.daily == nil {
		s.day, s.daily = day, DailyOf(s.a, day)
	}
	d := s.daily
	s.mu.Unlock()
	send(w, http.StatusOK, "no-cache", d)
}

func (s *server) funny(w http.ResponseWriter, r *http.Request) {
	var p TextRequest
	if !read(w, r, &p) || tooLong(w, p.Text, maxText) {
		return
	}
	a := s.a
	send(w, http.StatusOK, noStore, a.Funny.Rewrite(a.Thesaurus, a.Index, a.Examples, p.Text, uint64(p.Seed)))
}

func (s *server) marks(w http.ResponseWriter, r *http.Request) {
	var p TextRequest
	if !read(w, r, &p) || tooLong(w, p.Text, maxText) {
		return
	}
	send(w, http.StatusOK, noStore, s.a.Thesaurus.Marks(s.a.Index, s.a.Senses, p.Text))
}

func (s *server) alternatives(w http.ResponseWriter, r *http.Request) {
	var p WordRequest
	if !read(w, r, &p) || tooLong(w, p.Sentence, maxText) || tooLong(w, p.Word, 200) {
		return
	}
	a := s.a
	send(w, http.StatusOK, noStore, a.Thesaurus.Suggest(a.Index, a.Senses, a.Examples, p.Sentence, p.Word))
}

func Handler(a *app.App, web string) http.Handler {
	s := &server{a: a}
	api := http.NewServeMux()
	api.HandleFunc("GET /api/word/{lemma}", s.word)
	api.HandleFunc("GET /api/search", s.search)
	api.HandleFunc("GET /api/suggest", s.suggest)
	api.HandleFunc("GET /api/browse", s.browse)
	api.HandleFunc("GET /api/daily", s.today)
	api.HandleFunc("POST /api/funny", s.funny)
	api.HandleFunc("POST /api/marks", s.marks)
	api.HandleFunc("POST /api/alternatives", s.alternatives)
	api.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	mux := http.NewServeMux()
	mux.Handle("/api/", gzhttp.GzipHandler(api))
	mux.Handle("/", files(os.DirFS(web)))
	return mux
}

func files(fsys fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		cache := "public, max-age=3600"
		if strings.HasPrefix(name, "_app/immutable/") {
			cache = "public, max-age=31536000, immutable"
		}
		if st, err := fs.Stat(fsys, name); name == "" || err != nil || st.IsDir() {
			if _, err := fs.Stat(fsys, name+".html"); name != "" && err == nil {
				name = name + ".html"
			} else if path.Ext(name) != "" {
				http.NotFound(w, r)
				return
			} else {
				name, cache = "200.html", "no-cache"
			}
		}
		h := w.Header()
		h.Set("Cache-Control", cache)
		h.Add("Vary", "Accept-Encoding")
		accept := r.Header.Get("Accept-Encoding")
		for _, enc := range [...][2]string{{"br", ".br"}, {"gzip", ".gz"}} {
			if !strings.Contains(accept, enc[0]) {
				continue
			}
			if f, err := fsys.Open(name + enc[1]); err == nil {
				defer f.Close()
				h.Set("Content-Encoding", enc[0])
				serve(w, r, name, f)
				return
			}
		}
		f, err := fsys.Open(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		serve(w, r, name, f)
	})
}

func serve(w http.ResponseWriter, r *http.Request, name string, f fs.File) {
	st, err := f.Stat()
	rs, ok := f.(interface {
		Read([]byte) (int, error)
		Seek(int64, int) (int64, error)
	})
	if err != nil || !ok {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, name, st.ModTime(), rs)
}
