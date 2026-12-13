package main

import (
	"cmp"
	"encoding/json/v2"
	"fmt"
	"slices"
	"strings"

	"sana/internal/dict"
	"sana/internal/harvest"
	"sana/internal/morph"
)

type counted struct {
	n     uint64
	token string
	text  string
}

func readings(dir string, files []string) error {
	ix, err := dict.Open(dir)
	if err != nil {
		return err
	}
	freq := map[string]uint64{}
	err = harvest.EachLine(files, func(b []byte) error {
		var l struct {
			Text string `json:"text"`
		}
		if err := json.Unmarshal(b, &l); err != nil {
			return err
		}
		for _, t := range morph.Tokens(l.Text) {
			freq[strings.ToLower(t)]++
		}
		return nil
	})
	if err != nil {
		return err
	}
	lemmas := func(v []uint32) string {
		var out []string
		for _, i := range v {
			if r, ok := ix.Rec(i); ok {
				out = append(out, r.Lemma)
			}
		}
		return strings.Join(out, ",")
	}
	var n [3][2]uint64
	var both, only, old []counted
	var read [4]uint64
	for t, c := range freq {
		ids := ix.LookupAll(t)
		var extra, kotus []uint32
		for _, i := range ids {
			if ix.IsExtra(i) {
				extra = append(extra, i)
			} else {
				kotus = append(kotus, i)
			}
		}
		if len(ids) > 0 {
			k := 0
			switch {
			case len(extra) == 0:
			case len(kotus) == 0:
				k = 1
				only = append(only, counted{c, t, lemmas(extra)})
			default:
				k = 2
				both = append(both, counted{c, t, lemmas(kotus) + " | " + lemmas(extra)})
			}
			n[k][0]++
			n[k][1] += c
		}
		src := 3
		if l := ix.Lookup(t); len(l) > 0 {
			if r, ok := ix.Rec(l[0]); ok {
				src = int(min(r.Source, 2))
			}
		}
		read[src] += c
		if src == 2 {
			old = append(old, counted{c, t, ""})
		}
	}
	desc := func(a, b counted) int {
		return cmp.Or(cmp.Compare(b.n, a.n), strings.Compare(b.token, a.token), strings.Compare(b.text, a.text))
	}
	var all uint64
	for _, r := range read {
		all += r
	}
	pct := func(x, of uint64) float64 { return 100 * float64(x) / float64(of) }
	fmt.Printf("read by text analysis as Kotus %.2f%%, Wiktionary %.2f%%, VKS/SMS %.2f%%, unknown %.2f%% of tokens\n",
		pct(read[0], all), pct(read[1], all), pct(read[2], all), pct(read[3], all))
	slices.SortFunc(old, desc)
	var top []string
	for _, o := range old[:min(len(old), 40)] {
		top = append(top, fmt.Sprintf("%s %d", o.token, o.n))
	}
	fmt.Printf("most frequent read as VKS/SMS words: %s\n", strings.Join(top, ", "))
	var total uint64
	for _, x := range n {
		total += x[1]
	}
	for i, name := range []string{"Kotus only", "extra only", "both"} {
		fmt.Printf("%s: %d types, %d tokens (%.2f%% of known tokens)\n", name, n[i][0], n[i][1], pct(n[i][1], total))
	}
	for _, g := range []struct {
		title string
		v     []counted
	}{{"both (Kotus | extra)", both}, {"extra only", only}} {
		slices.SortFunc(g.v, desc)
		fmt.Printf("\nmost frequent, %s:\n", g.title)
		for _, c := range g.v[:min(len(g.v), 60)] {
			fmt.Printf("%8d %s: %s\n", c.n, c.token, c.text)
		}
	}
	return nil
}
