package thesaurus

import (
	"embed"
	"slices"
	"strings"
)

//go:embed lines.txt topics.txt
var scripts embed.FS

type line struct {
	text string
	tags []string
}

var styles = []string{"rento", "juhlava", "törkeä"}

var remarks = readLines()

var topics, kinds = readTopics()

func sections(name string, each func(name string, tags []string, text string)) {
	b, err := scripts.ReadFile(name)
	if err != nil {
		panic(err)
	}
	var head []string
	for l := range strings.Lines(string(b)) {
		l = strings.TrimSpace(l)
		if l == "" || strings.HasPrefix(l, "#") {
			continue
		}
		if h, ok := strings.CutPrefix(l, "["); ok {
			head = strings.Fields(strings.TrimSuffix(h, "]"))
			continue
		}
		each(head[0], head[1:], l)
	}
}

func readLines() map[string][]line {
	out := map[string][]line{}
	sections("lines.txt", func(name string, tags []string, text string) {
		out[name] = append(out[name], line{text, tags})
	})
	return out
}

func readTopics() (map[string][]string, map[string][]string) {
	of, nouns := map[string][]string{}, map[string][]string{}
	sections("topics.txt", func(name string, tags []string, text string) {
		for _, w := range strings.Fields(text) {
			if slices.Contains(tags, "asia") && !slices.Contains(nouns[w], name) {
				nouns[w] = append(nouns[w], name)
			}
			if !slices.Contains(of[w], name) {
				of[w] = append(of[w], name)
			}
		}
	})
	return of, nouns
}

func (r *teller) choose(q Request, f *Funny) {
	r.amount, r.clean = min(max(q.Amount, -2), 2), q.Rude < 0
	tone := min(max(q.Tone, -2), 2)
	at := r.random(100)
	switch {
	case tone < 0 && at < 40-tone*30, tone == 0 && at < 30:
		r.tone = "rento"
	case tone > 0 && at < 40+tone*30, tone == 0 && at >= 80:
		r.tone = "juhlava"
	}
	r.crude = q.Rude > 0 || q.Rude == 0 && r.random(5) == 0
	r.strict = tone == 2
	if q.Rude > 0 {
		r.own = append(r.own, f.Styles["törkeä"])
	}
	if r.tone != "" {
		r.own = append(r.own, f.Styles[r.tone])
	}
	if len(r.own) == 0 {
		r.own = []Lexicon{f.Shared}
	} else {
		r.rest = append(r.rest, f.Shared)
	}
	if r.crude && q.Rude == 0 {
		r.rest = append(r.rest, f.Styles["törkeä"])
	}
}
