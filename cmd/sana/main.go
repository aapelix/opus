package main

import (
	"bufio"
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime/debug"
	"strings"
	"syscall"
	"time"

	"github.com/klauspost/compress/gzhttp"

	"sana/internal/app"
	"sana/internal/dict"
	"sana/internal/etym"
	"sana/internal/harvest"
	"sana/internal/senses"
	"sana/internal/web"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

const usage = `usage:
  sana serve [data]
  sana build <tsv...> <dir>
  sana build-senses <jsonl...> <dir>
  sana add-sayings <sayings.jsonl> <dir>
  sana build-etym <etym.jsonl> <dir>
  sana derive <dir>
  sana export <dir> <out>
  sana export-engine <dir> <out>
  sana harvest <dir> <sentences.jsonl...> <out.jsonl>
  sana modernise <dir>
  sana harmony <dir> <sentences.jsonl...>
  sana lookup <dir>
  sana readings <dir> <sentences.jsonl...>`

func run(args []string) error {
	if len(args) == 0 {
		return errors.New(usage)
	}
	arg := func(i int, def string) string {
		if i < len(args) {
			return args[i]
		}
		return def
	}
	switch cmd := args[0]; {
	case cmd == "serve":
		return serve(arg(1, "data"))
	case cmd == "build" && len(args) >= 3:
		return build(args[1:len(args)-1], args[len(args)-1])
	case cmd == "build-senses" && len(args) >= 3:
		dir := args[len(args)-1]
		ix, err := dict.Open(dir)
		if err != nil {
			return err
		}
		b, err := senses.Build(args[1:len(args)-1], ix, dir)
		if err != nil {
			return err
		}
		fmt.Printf("%d Wiktionary entries attached by inflection type, %d by word, %d left out; %d sayings added to words\n", b.ByType, b.ByWord, b.Dropped, b.Sayings)
		return nil
	case cmd == "add-sayings" && len(args) == 3:
		ix, err := dict.Open(args[2])
		if err != nil {
			return err
		}
		a, err := senses.AddSayings(args[1], ix, args[2])
		if err != nil {
			return err
		}
		fmt.Printf("%d idioms and %d proverbs added, %d already there, %d without a word: %v\n", a.Idioms, a.Proverbs, a.Known, len(a.Homeless), a.Homeless)
		return nil
	case cmd == "build-etym" && len(args) == 3:
		arts, words, err := etym.Build(args[1], filepath.Join(args[2], "etym.bin"))
		if err != nil {
			return err
		}
		fmt.Printf("%d etymologies for %d words\n", arts, words)
		return nil
	case cmd == "harvest" && len(args) >= 4:
		return harvestCmd(args[1], args[2:len(args)-1], args[len(args)-1])
	case cmd == "modernise" && len(args) == 2:
		ix, err := dict.Open(args[1])
		if err != nil {
			return err
		}
		return eachStdin(func(l string) { fmt.Printf("%s\n  -> %s\n", l, harvest.Modernise(ix, l, false)) })
	case cmd == "harmony" && len(args) >= 3:
		ix, err := dict.Open(args[1])
		if err != nil {
			return err
		}
		counts, err := harvest.Counts(args[2:])
		if err != nil {
			return err
		}
		for _, h := range harvest.LearnHarmony(ix, counts) {
			fmt.Printf("%s %s\n", h.Word, map[bool]string{true: "a", false: "ä"}[h.Back])
			fmt.Fprintf(os.Stderr, "%s: %d against %d\n", h.Word, h.So, h.Other)
		}
		return nil
	case cmd == "lookup" && len(args) == 2:
		ix, err := dict.Open(args[1])
		if err != nil {
			return err
		}
		return eachStdin(func(w string) {
			var lemmas []string
			for _, h := range ix.Exact(w) {
				lemmas = append(lemmas, h.Lemma)
			}
			fmt.Printf("%s\t%s\n", w, strings.Join(lemmas, ","))
		})
	case cmd == "readings" && len(args) >= 3:
		return readings(args[1], args[2:])
	case (cmd == "export" || cmd == "export-engine") && len(args) == 3:
		a, err := app.Open(args[1])
		if err != nil {
			return err
		}
		if err := web.ExportEngine(a, args[1], args[2]); err != nil || cmd == "export-engine" {
			return err
		}
		return web.ExportSite(a, args[1], args[2])
	case cmd == "derive" && len(args) == 2:
		t := time.Now()
		if err := app.Derive(args[1]); err != nil {
			return err
		}
		fmt.Printf("derived in %v\n", time.Since(t))
		return nil
	}
	return errors.New(usage)
}

func build(files []string, dir string) error {
	var src strings.Builder
	for _, p := range files {
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		src.Write(b)
		if !strings.HasSuffix(src.String(), "\n") {
			src.WriteByte('\n')
		}
	}
	t := time.Now()
	msg, err := dict.Build(src.String(), dir)
	if err != nil {
		return err
	}
	fmt.Printf("%s in %v\n", msg, time.Since(t))
	return nil
}

func serve(data string) error {
	t := time.Now()
	a, err := app.Open(data)
	if err != nil {
		return err
	}
	debug.FreeOSMemory()
	addr := ":" + cmp.Or(os.Getenv("PORT"), "3000")
	srv := &http.Server{
		Addr:              addr,
		Handler:           gzhttp.GzipHandler(web.Handler(a, web.Version(data))),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	log.Printf("listening on %s, loaded in %v", addr, time.Since(t).Round(time.Millisecond))
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
	}
	shut, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shut)
}

func eachStdin(f func(string)) error {
	s := bufio.NewScanner(os.Stdin)
	s.Buffer(make([]byte, 1<<20), 1<<26)
	for s.Scan() {
		f(s.Text())
	}
	return s.Err()
}

func harvestCmd(dir string, inputs []string, out string) error {
	ix, err := dict.Open(dir)
	if err != nil {
		return err
	}
	ss, err := senses.Open(dir)
	if err != nil {
		return err
	}
	debug.SetGCPercent(25)
	t := time.Now()
	st, err := harvest.Run(ix, ss, inputs, out)
	if err != nil {
		return err
	}
	fmt.Printf("%d sentences, %d Finnish, %d lemmas with an example (%d only via compound heads); %d examples under a sense, %d with the sense unknown, in %v\n%s\n",
		st.Sentences, st.Finnish, st.Lemmas, st.WeakOnly, st.WithSense, st.WithoutSense, time.Since(t).Round(time.Millisecond), st.Test)
	return nil
}
