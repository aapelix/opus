package web

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json/v2"
	"fmt"
	"hash/fnv"
	"io/fs"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/a-h/templ"

	"sana/internal/app"
	"sana/internal/blob"
	"sana/internal/browse"
	"sana/internal/corpus"
	"sana/internal/morph"
	"sana/internal/page"
)

const (
	packs     = 16_384
	days      = 1200
	gap       = "\x00"
	anySite   = "https://site.invalid"
	wordSlots = 4
	hotPart   = 1 << 20
)

type shell struct {
	Version string   `json:"version"`
	Files   string   `json:"files"`
	Packs   int      `json:"packs"`
	Word    []string `json:"word"`
	Home    []string `json:"home"`
	Day     int      `json:"day"`
	Missing string   `json:"missing"`
	Account account  `json:"account"`
}

// account holds the account pages. Each is cut where its slots go; Slots
// names them in order: n note, e email, u used, d until.
type account struct {
	SignIn  accountShell `json:"signIn"`
	Code    accountShell `json:"code"`
	OwnFree accountShell `json:"ownFree"`
	OwnPlus accountShell `json:"ownPlus"`
}

type accountShell struct {
	Parts []string `json:"parts"`
	Slots string   `json:"slots"`
}

var allSlots = slots{Note: gap + "n", Email: gap + "e", Used: gap + "u", Until: gap + "d"}

func cutAccount(c templ.Component) (accountShell, error) {
	s, err := markup(c)
	if err != nil {
		return accountShell{}, err
	}
	pieces := strings.Split(s, gap)
	a := accountShell{Parts: []string{pieces[0]}}
	for _, p := range pieces[1:] {
		if p == "" || !strings.ContainsRune("neud", rune(p[0])) {
			return accountShell{}, fmt.Errorf("account page has a stray slot: %.20q", p)
		}
		a.Slots += p[:1]
		a.Parts = append(a.Parts, p[1:])
	}
	return a, nil
}

type data struct {
	Version string         `json:"version"`
	Files   string         `json:"files"`
	Hot     []string       `json:"hot"`
	Sizes   map[string]int `json:"sizes"`
	Part    int            `json:"part"`
}

type out struct {
	dir   string
	mu    sync.Mutex
	n     int
	bytes int64
	sums  map[string]string
}

func (o *out) write(name string, b []byte) error {
	p := filepath.Join(o.dir, name)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	o.mu.Lock()
	o.n++
	o.bytes += int64(len(b))
	o.sums[name] = digest(b)
	o.mu.Unlock()
	if old, err := os.ReadFile(p); err == nil && bytes.Equal(old, b) {
		return nil
	}
	return os.WriteFile(p, b, 0o644)
}

func digest(b []byte) string {
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:8])
}

func (o *out) manifest(root string) (string, error) {
	m := map[string]string{}
	for name, s := range o.sums {
		if rest, ok := strings.CutPrefix(name, root); ok && !strings.Contains(name, "sitemap") && !strings.HasSuffix(name, "robots.txt") {
			m[rest] = s
		}
	}
	b, err := json.Marshal(m, json.Deterministic(true))
	if err != nil {
		return "", err
	}
	return digest(b), o.write(root+"manifest", b)
}

func (o *out) prune() error {
	return filepath.WalkDir(o.dir, func(p string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		name, err := filepath.Rel(o.dir, p)
		if err != nil {
			return err
		}
		if name = filepath.ToSlash(name); o.sums[name] != "" || strings.HasPrefix(name, "a/") {
			return nil
		}
		return os.Remove(p)
	})
}

func markup(c templ.Component) (string, error) {
	var b bytes.Buffer
	err := c.Render(context.Background(), &b)
	return b.String(), err
}

var wordCuts = [wordSlots][2]string{
	{`<meta name="description" content="`, `"`},
	{`<title>`, `</title>`},
	{`<link rel="canonical" href="`, `"`},
	{`tabindex="-1" class="page">`, `</main>`},
}

func cutWord(s string) (parts, slots []string, err error) {
	for _, c := range wordCuts {
		i := strings.Index(s, c[0])
		if i < 0 {
			return nil, nil, fmt.Errorf("no %s in the page", c[0])
		}
		i += len(c[0])
		j := strings.Index(s[i:], c[1])
		if j < 0 {
			return nil, nil, fmt.Errorf("no %s in the page", c[1])
		}
		parts, slots, s = append(parts, s[:i]), append(slots, s[i:i+j]), s[i+j:]
	}
	return append(parts, s), slots, nil
}

func shard(key string) int {
	h := fnv.New32a()
	h.Write([]byte(key))
	return int(h.Sum32() % packs)
}

func (o *out) words(a *app.App) ([]string, int, error) {
	type word struct{ key, lemma string }
	shards := make([][]word, packs)
	seen := map[string]bool{}
	for id := range uint32(a.Index.Len()) {
		r, ok := a.Index.Rec(id)
		if k := morph.Norm(r.Lemma); ok && !seen[k] {
			seen[k] = true
			shards[shard(k)] = append(shards[shard(k)], word{k, r.Lemma})
		}
	}
	p, _ := page.Word(a, "sana", "")
	s, err := markup(Word(p))
	if err != nil {
		return nil, 0, err
	}
	same, _, err := cutWord(s)
	if err != nil {
		return nil, 0, err
	}
	pack := func(i int) error {
		index := map[string][2]int{}
		var body, gz bytes.Buffer
		z, _ := gzip.NewWriterLevel(&gz, gzip.BestCompression)
		for _, w := range shards[i] {
			p, ok := page.Word(a, w.lemma, "")
			if !ok {
				continue
			}
			s, err := markup(Word(p))
			if err != nil {
				return err
			}
			parts, slots, err := cutWord(s)
			if err != nil {
				return err
			}
			if strings.Join(parts, gap) != strings.Join(same, gap) || strings.Contains(s, gap) {
				return fmt.Errorf("%s does not fit the shell", w.lemma)
			}
			gz.Reset()
			z.Reset(&gz)
			z.Write([]byte(strings.Join(slots, gap)))
			if err := z.Close(); err != nil {
				return err
			}
			index[w.key] = [2]int{body.Len(), gz.Len()}
			body.Write(gz.Bytes())
		}
		head, err := json.Marshal(index, json.Deterministic(true))
		if err != nil {
			return err
		}
		return o.write(fmt.Sprintf("_/w/%d", i), append(append(head, '\n'), body.Bytes()...))
	}
	next := make(chan int)
	errs := make(chan error, runtime.GOMAXPROCS(0))
	for range cap(errs) {
		go func() {
			var err error
			for i := range next {
				if err == nil {
					err = pack(i)
				}
			}
			errs <- err
		}()
	}
	for i := range packs {
		next <- i
	}
	close(next)
	for range cap(errs) {
		if e := <-errs; e != nil {
			err = e
		}
	}
	return same, len(seen), err
}

func cutHome(s string) (parts []string, daily string) {
	i, j := strings.Index(s, "<aside"), strings.Index(s, "</aside>")
	if i < 0 {
		i = strings.Index(s, "</main>")
		return []string{s[:i], s[i:]}, ""
	}
	j += len("</aside>")
	return []string{s[:i], s[j:]}, s[i:j]
}

func Export(a *app.App, src, dir string) error {
	site, engine := &out{dir: filepath.Join(dir, "site"), sums: map[string]string{}}, &out{dir: filepath.Join(dir, "engine"), sums: map[string]string{}}
	sh := shell{Version: Version(src), Packs: packs, Day: int(time.Now().Unix()/86400) - 1}
	var n int
	var err error
	if sh.Word, n, err = site.words(a); err != nil {
		return err
	}
	var said []string
	for d := range days {
		s, err := markup(Home(page.DailyOf(a, uint64(sh.Day+d))))
		if err != nil {
			return err
		}
		var daily string
		sh.Home, daily = cutHome(s)
		said = append(said, daily)
	}
	b, err := json.Marshal(said)
	if err != nil {
		return err
	}
	if err := site.write("_/daily", b); err != nil {
		return err
	}
	if sh.Missing, err = markup(Missing()); err != nil {
		return err
	}
	for _, p := range []struct {
		to *accountShell
		c  templ.Component
	}{
		{&sh.Account.SignIn, SignIn(allSlots)},
		{&sh.Account.Code, Code(allSlots)},
		{&sh.Account.OwnFree, Own(allSlots, false)},
		{&sh.Account.OwnPlus, Own(allSlots, true)},
	} {
		if *p.to, err = cutAccount(p.c); err != nil {
			return err
		}
	}
	h := Handler(a, sh.Version)
	paths := []string{"/tietoa", "/tietosuoja", "/ehdot", "/tyhmennys", "/tyhmennys/kasin", "/kaannos", "/lukija", "/omat", "/sanat", "/tilastot", "/esimerkit", "/robots.txt", "/sitemap.xml"}
	for i := range (a.Index.Len() + perSitemap - 1) / perSitemap {
		paths = append(paths, fmt.Sprintf("/sitemap/%d.xml", i))
	}
	for _, p := range paths {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", anySite+p, nil))
		if w.Code != 200 {
			return fmt.Errorf("%s: %d", p, w.Code)
		}
		if err := site.write("_/page/"+strings.ReplaceAll(p[1:], "/", "-"), w.Body.Bytes()); err != nil {
			return err
		}
	}
	for name, at := range assets {
		b, err := fs.ReadFile(staticFS, "static/"+name)
		if err != nil {
			return err
		}
		if err := site.write(strings.TrimPrefix(at, "/"), b); err != nil {
			return err
		}
		if name == "logo.png" {
			if err := site.write(name, b); err != nil {
				return err
			}
		}
	}
	for _, f := range wordFiles(a.List) {
		if err := site.write(strings.TrimPrefix(f.Path, "/"), f.Body); err != nil {
			return err
		}
	}
	if err := site.write("_headers", []byte("/a/*\n  Cache-Control: public, max-age=31536000, immutable\n/logo.png\n  Cache-Control: public, max-age=86400\n")); err != nil {
		return err
	}
	d := data{Version: sh.Version, Hot: app.HotFiles, Sizes: map[string]int{}, Part: hotPart}
	hot := map[string]func([]byte) int{"browse.bin": browse.Hot, "examples.bin": corpus.Hot}
	for _, name := range app.HotFiles {
		full := strings.Replace(name, ".hot", ".bin", 1)
		b, err := os.ReadFile(filepath.Join(src, full))
		if err != nil {
			return err
		}
		if f, ok := hot[full]; ok {
			d.Sizes[full] = len(b)
			for i := 0; i < len(b); i += blob.Block {
				if err := engine.write(fmt.Sprintf("%s/%d", full, i/blob.Block), b[i:min(i+blob.Block, len(b))]); err != nil {
					return err
				}
			}
			b = b[:f(b)]
		}
		d.Sizes[name] = len(b)
		for i := 0; i < len(b); i += hotPart {
			if err := engine.write(fmt.Sprintf("hot/%s/%d", name, i/hotPart), b[i:min(i+hotPart, len(b))]); err != nil {
				return err
			}
		}
	}
	if sh.Files, err = site.manifest("_/"); err != nil {
		return err
	}
	if d.Files, err = engine.manifest(""); err != nil {
		return err
	}
	for _, o := range []*out{site, engine} {
		if err := o.prune(); err != nil {
			return err
		}
	}
	for name, v := range map[string]any{"shell.json": sh, "data.json": d} {
		b, err := json.Marshal(v, json.Deterministic(true))
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(dir, name), b, 0o644); err != nil {
			return err
		}
	}
	fmt.Printf("%d words; site %d files, %d MB; engine %d files, %d MB\n", n, site.n, site.bytes>>20, engine.n, engine.bytes>>20)
	return nil
}
