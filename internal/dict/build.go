package dict

import (
	"bufio"
	"cmp"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"

	"github.com/blevesearch/vellum"

	"sana/internal/morph"
)

func EntryForms(t *morph.Tables, lemma string, cut int, specs [3]morph.Spec, front morph.Spec) morph.Out {
	pre, head := lemma[:cut], lemma[cut:]
	back, ok := morph.ListedHarmony(lemma)
	if !ok {
		back = morph.HarmonyOf(head)
	}
	var hf morph.Out
	for _, s := range specs {
		if s.TN != 0 {
			hf = append(hf, morph.FormsIn(t, head, s, back)...)
		}
	}
	var out morph.Out
	if front.TN != 0 && pre != "" {
		ff := morph.Forms(t, pre, front)
		for _, h := range hf {
			for _, f := range ff {
				if f.Tag == h.Tag {
					out = append(out, morph.Form{Tag: h.Tag, Text: f.Text + h.Text})
				}
			}
		}
	} else {
		out = make(morph.Out, len(hf))
		for i, h := range hf {
			out[i] = morph.Form{Tag: h.Tag, Text: pre + h.Text}
		}
	}
	if len(out) == 0 {
		out = append(out, morph.Form{Tag: "nom.sg", Text: lemma})
	}
	return out
}

func realType(tn uint8) bool {
	return !(tn == 0 || tn == 50 || tn == 51 || tn >= 99)
}

func sameClass(pos, head uint16) bool {
	nominal := morph.Subst | morph.Adj | morph.Num | morph.Pron
	return pos == 0 || pos&morph.Verb != 0 && head&morph.Verb != 0 || pos&nominal != 0 && head&nominal != 0
}

type row struct {
	cut   int
	specs [3]morph.Spec
	front morph.Spec
}

type pair struct {
	form string
	id   uint32
}

func comparePairs(a, b pair) int {
	return cmp.Or(strings.Compare(a.form, b.form), cmp.Compare(a.id, b.id))
}

type sortedSet []string

func (s sortedSet) has(x string) bool {
	_, ok := slices.BinarySearch(s, x)
	return ok
}

func analyse(entries []morph.Entry, t *morph.Tables, kotus sortedSet) ([]row, []pair, int, int) {
	typed := map[string]int{}
	for i, e := range entries {
		if realType(e.Specs[0].TN) {
			if _, ok := typed[e.Lemma]; !ok {
				typed[e.Lemma] = i
			}
		}
	}
	knownFront := func(f string) bool { return kotus.has(strings.TrimRight(morph.Norm(f), "-")) }
	resolve := func(e morph.Entry) (int, [3]morph.Spec, bool) {
		n := morph.Runes(e.Lemma)
		for _, extra := range [2]bool{false, true} {
			k := 0
			for cut := range e.Lemma {
				if k == 0 {
					k++
					continue
				}
				if n-k < 2 {
					break
				}
				k++
				h, ok := typed[e.Lemma[cut:]]
				if !ok || (entries[h].Source != 0) != extra {
					continue
				}
				if (extra || e.Source != 0) && !knownFront(e.Lemma[:cut]) {
					continue
				}
				if e.Source == 0 || sameClass(e.Pos, entries[h].Pos) {
					return cut, entries[h].Specs, true
				}
			}
		}
		return 0, [3]morph.Spec{}, false
	}

	rows := make([]row, 0, len(entries))
	nCompound, nUnresolved := 0, 0
	for _, e := range entries {
		tn := e.Specs[0].TN
		untyped := tn == 0 || tn == 50 || tn == 51
		if !untyped || !morph.MayInflect(e.Pos) || morph.IsPrefix(e.Lemma) {
			rows = append(rows, row{0, e.Specs, morph.Spec{}})
			continue
		}
		cut, specs, ok := resolve(e)
		if !ok {
			nUnresolved++
			rows = append(rows, row{})
			continue
		}
		nCompound++
		var front morph.Spec
		if tn == 51 {
			if h, ok := typed[e.Lemma[:cut]]; ok {
				front = entries[h].Specs[0]
			}
		}
		rows = append(rows, row{cut, specs, front})
	}

	lemmas := make(map[string]struct{}, len(entries))
	for _, e := range entries {
		lemmas[morph.Norm(e.Lemma)] = struct{}{}
	}
	own := func(f string) bool { _, ok := lemmas[morph.Norm(f)]; return ok }

	workers := runtime.GOMAXPROCS(0)
	chunk := (len(entries) + workers - 1) / workers
	parts := make([][]pair, workers)
	var wg sync.WaitGroup
	for w := range workers {
		from, to := w*chunk, min((w+1)*chunk, len(entries))
		if from >= to {
			continue
		}
		wg.Go(func() {
			var out []pair
			for id := from; id < to; id++ {
				e := entries[id]
				if morph.IsPrefix(e.Lemma) {
					continue
				}
				out = append(out, pair{morph.Norm(e.Lemma), uint32(id)})
				r := rows[id]
				fs := EntryForms(t, e.Lemma, r.cut, r.specs, r.front)
				if e.Pos&morph.Adj != 0 {
					if c, ok := morph.Compare(fs, e.Lemma, r.cut, r.specs); ok {
						for _, f := range c.AllForms(t, own) {
							out = append(out, pair{morph.Norm(f), uint32(id)})
						}
					}
				}
				for _, f := range fs {
					if f.Tag != morph.Stem {
						out = append(out, pair{morph.Norm(f.Text), uint32(id)})
					}
				}
			}
			slices.SortFunc(out, comparePairs)
			parts[w] = slices.Compact(out)
		})
	}
	wg.Wait()
	return rows, mergePairs(parts), nCompound, nUnresolved
}

func mergePairs(parts [][]pair) []pair {
	total := 0
	for _, p := range parts {
		total += len(p)
	}
	out := make([]pair, 0, total)
	for _, p := range parts {
		out = append(out, p...)
	}
	slices.SortFunc(out, comparePairs)
	return slices.Compact(out)
}

func Build(src string, dir string) (string, error) {
	entries, bad := morph.Parse(src)
	t := morph.NewTables()

	extra := func(e morph.Entry) bool { return e.Source != 0 }
	var kotus sortedSet
	nShadowed := 0
	if slices.ContainsFunc(entries, extra) {
		var ke []morph.Entry
		for _, e := range entries {
			if !extra(e) {
				ke = append(ke, e)
			}
		}
		_, kp, _, _ := analyse(ke, t, nil)
		for _, p := range kp {
			if len(kotus) == 0 || kotus[len(kotus)-1] != p.form {
				kotus = append(kotus, p.form)
			}
		}
		before := len(entries)
		entries = slices.DeleteFunc(entries, func(e morph.Entry) bool { return extra(e) && kotus.has(morph.Norm(e.Lemma)) })
		nShadowed = before - len(entries)
	}
	rows, pairs, nCompound, nUnresolved := analyse(entries, t, kotus)

	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	var lem []pair
	for id, e := range entries {
		if !morph.IsPrefix(e.Lemma) {
			lem = append(lem, pair{morph.Norm(e.Lemma), uint32(id)})
		}
	}
	slices.SortFunc(lem, comparePairs)
	lem = slices.CompactFunc(lem, func(a, b pair) bool { return a.form == b.form })
	if err := writeFST(filepath.Join(dir, "lemmas.fst"), func(add func(string, uint64) error) error {
		for _, p := range lem {
			if err := add(p.form, uint64(p.id)); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return "", err
	}

	postings := []byte{0}
	nForms, nAmb := 0, 0
	if err := writeFST(filepath.Join(dir, "forms.fst"), func(add func(string, uint64) error) error {
		for i := 0; i < len(pairs); {
			j := i + 1
			for j < len(pairs) && pairs[j].form == pairs[i].form {
				j++
			}
			var v uint64
			if j-i == 1 {
				v = uint64(pairs[i].id)<<1 | 1
			} else {
				nAmb++
				off := uint64(len(postings))
				ids := pairs[i:min(j, i+255)]
				postings = append(postings, byte(len(ids)))
				for _, p := range ids {
					postings = binary.LittleEndian.AppendUint32(postings, p.id)
				}
				v = off << 1
			}
			if err := add(pairs[i].form, v); err != nil {
				return err
			}
			nForms++
			i = j
		}
		return nil
	}); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(dir, "postings.bin"), postings, 0o644); err != nil {
		return "", err
	}

	var blob []byte
	offs := make([]uint32, 0, len(entries))
	for i, e := range entries {
		r := rows[i]
		offs = append(offs, uint32(len(blob)))
		blob = binary.LittleEndian.AppendUint16(blob, uint16(len(e.Lemma)))
		blob = append(blob, e.Lemma...)
		blob = binary.LittleEndian.AppendUint16(blob, e.Pos)
		blob = append(blob, e.Homonym, byte(r.cut))
		for _, s := range append(r.specs[:], r.front) {
			blob = append(blob, s.TN, s.AV, s.Flags)
		}
		blob = append(blob, e.Labels, e.Source)
	}
	out := binary.LittleEndian.AppendUint32(nil, uint32(len(entries)))
	for _, o := range offs {
		out = binary.LittleEndian.AppendUint32(out, o)
	}
	if err := os.WriteFile(filepath.Join(dir, "entries.bin"), append(out, blob...), 0o644); err != nil {
		return "", err
	}
	return fmt.Sprintf("%d entries (%d compounds resolved, %d unresolved, %d odd fields, %d extra words dropped as forms of Kotus words), %d forms (%d ambiguous)",
		len(entries), nCompound, nUnresolved, bad, nShadowed, nForms, nAmb), nil
}

func writeFST(path string, fill func(add func(string, uint64) error) error) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	defer f.Close()
	w := bufio.NewWriterSize(f, 1<<20)
	b, err := vellum.New(w, nil)
	if err != nil {
		return err
	}
	if err := fill(func(k string, v uint64) error { return b.Insert([]byte(k), v) }); err != nil {
		return err
	}
	if err := b.Close(); err != nil {
		return err
	}
	return w.Flush()
}
