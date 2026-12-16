package harvest

import (
	"cmp"
	"fmt"
	"math"
	"slices"
	"strings"

	"sana/internal/dict"
	"sana/internal/morph"
	"sana/internal/senses"
)

const (
	dim       = 128
	epochs    = 4
	contexts  = 5
	negatives = 5
	nearBy    = 3
	sure      = 0.9
	sureOld   = 0.93
	rarer     = 0.5
	marked    = 0.7
)

type vec = *[dim]float32

type Lemmas struct {
	ix    *dict.Index
	first []uint32
	cache map[string][]uint32
}

func NewLemmas(ix *dict.Index) *Lemmas {
	first := make([]uint32, ix.Len())
	by := map[string]uint32{}
	for id := range uint32(ix.Len()) {
		r, _ := ix.Rec(id)
		l := morph.Norm(r.Lemma)
		f, ok := by[l]
		if !ok {
			f = id
			by[l] = id
		}
		first[id] = f
	}
	return &Lemmas{ix, first, map[string][]uint32{}}
}

func (l *Lemmas) Of(w string) []uint32 {
	if v, ok := l.cache[w]; ok {
		return v
	}
	ids := Resolve(l.ix, w)
	if len(ids) == 0 {
		for _, p := range l.ix.SplitCompound(w) {
			ids = append(ids, l.ix.Lookup(p)...)
		}
	}
	v := make([]uint32, len(ids))
	for i, id := range ids {
		v[i] = l.first[id]
	}
	slices.Sort(v)
	v = slices.Compact(v)
	if len(v) > 4 {
		v = nil
	}
	l.cache[w] = v
	return v
}

func (l *Lemmas) Bag(text string) []uint32 {
	var out []uint32
	for _, t := range morph.Tokens(text) {
		out = append(out, l.Of(t)...)
	}
	slices.Sort(out)
	return slices.Compact(out)
}

type Space struct {
	idf []float32
	vec []float32
}

type rng uint64

func (r *rng) next() uint64 {
	*r ^= *r << 13
	*r ^= *r >> 7
	*r ^= *r << 17
	return uint64(*r) * 0x2545F4914F6CDD1D >> 32
}

func (r *rng) below(n int) int { return int(r.next() * uint64(n) >> 32) }

func (r *rng) unit() float32 { return float32(r.next()) / 4294967296.0 }

func row(m []float32, w uint32) vec { return (*[dim]float32)(m[int(w)*dim:]) }

func dot(a, b vec) float32 {
	var s [8]float32
	for i := 0; i < dim; i += 8 {
		s[0] += a[i] * b[i]
		s[1] += a[i+1] * b[i+1]
		s[2] += a[i+2] * b[i+2]
		s[3] += a[i+3] * b[i+3]
		s[4] += a[i+4] * b[i+4]
		s[5] += a[i+5] * b[i+5]
		s[6] += a[i+6] * b[i+6]
		s[7] += a[i+7] * b[i+7]
	}
	return s[0] + s[1] + s[2] + s[3] + s[4] + s[5] + s[6] + s[7]
}

func sigmoid(x float32) float32 { return 1 / (1 + exp(-x)) }

func exp(x float32) float32 { return float32(math.Exp(float64(x))) }

func unit(v []float32) {
	var n float32
	for _, x := range v {
		n += x * x
	}
	n = float32(math.Sqrt(float64(n)))
	if n > 0 {
		for i := range v {
			v[i] /= n
		}
	}
}

func Train(n int, bags [][]uint32) *Space {
	df := make([]uint32, n)
	for _, b := range bags {
		for _, w := range b {
			df[w]++
		}
	}
	total := ln(float32(len(bags)))
	idf := make([]float32, n)
	var sum, smooth float32
	for w, d := range df {
		if d > 0 {
			idf[w] = max(total-ln(float32(d))-2.5, 0)
		}
		sum += float32(d)
		smooth += pow75(d)
	}
	keep := make([]float32, n)
	for w, d := range df {
		keep[w] = min(float32(math.Sqrt(float64(1e-4*sum/max(float32(d), 1)))), 1)
	}
	var noise []uint32
	for w, d := range df {
		k := int(math.Ceil(float64(pow75(d) / smooth * 4e6)))
		for range k {
			noise = append(noise, uint32(w))
		}
	}
	r := rng(0x9E3779B97F4A7C15)
	vecs := make([]float32, n*dim)
	for i := range vecs {
		vecs[i] = (r.unit() - 0.5) / dim
	}
	out := make([]float32, n*dim)
	var left []uint32
	var step [dim]float32
	steps := float32(epochs * len(bags))
	for e := range epochs {
		for i, b := range bags {
			rate := 0.03 * max(1-float32(e*len(bags)+i)/steps, 0.01)
			left = left[:0]
			for _, w := range b {
				if r.unit() < keep[w] {
					left = append(left, w)
				}
			}
			if len(left) < 2 {
				continue
			}
			for x := range left {
				v := row(vecs, left[x])
				for range min(contexts, len(left)-1) {
					y := r.below(len(left) - 1)
					if y >= x {
						y++
					}
					step = [dim]float32{}
					for k := 0; k <= negatives; k++ {
						w, label := left[y], float32(1)
						if k > 0 {
							w, label = noise[r.below(len(noise))], 0
							if w == left[y] {
								continue
							}
						}
						o := row(out, w)
						g := rate * (label - sigmoid(dot(v, o)))
						for d := range dim {
							step[d] += g * o[d]
							o[d] += g * v[d]
						}
					}
					for d := range dim {
						v[d] += step[d]
					}
				}
			}
		}
	}
	mean := make([]float32, dim)
	for w := range n {
		v := vecs[w*dim : (w+1)*dim]
		unit(v)
		if df[w] < 3 {
			clear(v)
		}
		for d, x := range v {
			mean[d] += x / float32(n)
		}
	}
	unit(mean)
	m := (*[dim]float32)(mean)
	for w := range n {
		v := row(vecs, uint32(w))
		d := dot(v, m)
		for i := range dim {
			v[i] -= d * m[i]
		}
		unit(v[:])
	}
	return &Space{idf, vecs}
}

func pow75(d uint32) float32 { return float32(math.Pow(float64(float32(d)), 0.75)) }

func (s *Space) Tells(w uint32) bool { return s.idf[w] > 2 }

func (s *Space) of(w uint32) vec { return row(s.vec, w) }

func (s *Space) mean(bag []uint32, skip uint32) vec {
	var out [dim]float32
	for _, w := range bag {
		if w == skip {
			continue
		}
		v, f := s.of(w), s.idf[w]
		for d := range dim {
			out[d] += v[d] * f
		}
	}
	unit(out[:])
	return &out
}

type Def struct {
	Sense   senses.Sense
	Under   []uint32
	Classes uint8
}

func Definitions(ix *dict.Index, ss *senses.Senses, lemma string) []Def {
	var defs []Def
	for _, id := range ix.ByLemma(lemma) {
		var pos uint16
		if r, ok := ix.Rec(id); ok {
			pos = r.Pos
		}
		entry := Classes(pos)
		for _, w := range ss.Get(int(id)) {
			own := Classes(senses.KotusPos(w.Pos))
			classes := own & entry
			if classes == 0 {
				classes = cmp.Or(own, entry)
			}
			for _, s := range w.Senses {
				if s.Kind != "def" {
					continue
				}
				if i := slices.IndexFunc(defs, func(d Def) bool { return d.Sense.Text == s.Text }); i >= 0 {
					defs[i].Under = append(defs[i].Under, id)
					defs[i].Classes |= classes
				} else {
					defs = append(defs, Def{s, []uint32{id}, classes})
				}
			}
		}
	}
	return defs
}

type SenseBag struct {
	Key                        string
	gloss, examples            []uint32
	vec, glossVec, examplesVec vec
	marked                     bool
}

type Context struct {
	bag          []uint32
	vec, nearVec vec
}

func NewContext(s *Space, l *Lemmas, target uint32, text string) *Context {
	bag := l.Bag(text)
	return &Context{bag, s.mean(bag, target), s.mean(near(l, target, text), target)}
}

func ContextOfBag(s *Space, target uint32, bag []uint32) *Context {
	v := s.mean(bag, target)
	return &Context{bag, v, v}
}

func near(l *Lemmas, target uint32, text string) []uint32 {
	toks := morph.Tokens(text)
	ids := make([][]uint32, len(toks))
	at := -1
	for i, t := range toks {
		ids[i] = l.Of(t)
		if at < 0 && slices.Contains(ids[i], target) {
			at = i
		}
	}
	if at < 0 {
		return nil
	}
	var out []uint32
	for _, v := range ids[max(at-nearBy, 0):min(at+nearBy+1, len(ids))] {
		for _, w := range v {
			if w != target {
				out = append(out, w)
			}
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func SenseBags(s *Space, l *Lemmas, target uint32, defs []Def) []SenseBag {
	out := make([]SenseBag, len(defs))
	for i, d := range defs {
		out[i] = senseBag(s, l, target, &d.Sense, -1)
	}
	return out
}

var noBold = strings.NewReplacer("**", "")

func senseBag(s *Space, l *Lemmas, target uint32, d *senses.Sense, without int) SenseBag {
	gloss := l.Bag(d.Text + " " + strings.Join(d.Domain, " "))
	var examples []uint32
	for i, x := range d.Examples {
		if without < 0 || i != without && d.Examples[without].Text != x.Text {
			examples = append(examples, l.Bag(noBold.Replace(x.Text))...)
		}
	}
	slices.Sort(examples)
	examples = slices.Compact(examples)
	all := slices.Concat(gloss, examples)
	slices.Sort(all)
	all = slices.Compact(all)
	return SenseBag{
		Key:         senses.Key(d.Text),
		gloss:       gloss,
		examples:    examples,
		vec:         s.mean(all, target),
		glossVec:    s.mean(gloss, target),
		examplesVec: s.mean(examples, target),
		marked:      d.Figurative || len(d.Register) > 0,
	}
}

const nf = 7

type feats = [nf]float32

func features(s *Space, c *Context, b *SenseBag, target uint32) feats {
	shared := func(a, o []uint32) float32 {
		var sum float32
		for _, w := range a {
			if _, ok := slices.BinarySearch(o, w); w != target && ok {
				sum += s.idf[w]
			}
		}
		return min(sum, 15)
	}
	telling := func(w uint32) bool { return w != target && s.Tells(w) }
	var like []float32
	for _, w := range c.bag {
		if !telling(w) {
			continue
		}
		best := float32(0)
		for _, own := range [2][]uint32{b.gloss, b.examples} {
			for _, x := range own {
				if telling(x) {
					best = max(best, dot(s.of(w), s.of(x)))
				}
			}
		}
		like = append(like, best)
	}
	slices.SortFunc(like, func(a, b float32) int { return cmp.Compare(b, a) })
	var top float32
	for _, x := range like[:min(len(like), 3)] {
		top += x
	}
	return feats{
		dot(c.vec, b.vec),
		dot(c.vec, b.glossVec),
		dot(c.vec, b.examplesVec),
		dot(c.nearVec, b.vec),
		shared(c.bag, b.gloss) / 10,
		shared(c.bag, b.examples) / 10,
		top / 3,
	}
}

type known struct {
	lemma uint32
	x     []feats
	right int
}

const ng = 7

type Model struct {
	w feats
	g [ng]float32
}

func probs(w *feats, x []feats, against []float32) []float32 {
	s := make([]float32, len(x))
	top := float32(-math.MaxFloat32)
	for i, f := range x {
		var v float32
		for d := range nf {
			v += f[d] * w[d]
		}
		if i < len(against) {
			v -= against[i]
		}
		s[i] = v
		top = max(top, v)
	}
	var sum float32
	for i, v := range s {
		s[i] = exp(v - top)
		sum += s[i]
	}
	for i := range s {
		s[i] /= sum
	}
	return s
}

func trust(w *feats, x []feats, against []float32) (int, [ng]float32) {
	p := probs(w, x, against)
	i := 0
	for j := range p {
		if p[j] >= p[i] {
			i = j
		}
	}
	next := float32(1e-6)
	for j, v := range p {
		if j != i {
			next = max(next, v)
		}
	}
	return i, [ng]float32{1, min(ln(p[i]/next), 8), p[i], x[i][0], x[i][4] + x[i][5], x[i][6], ln(float32(len(p)))}
}

func (m *Model) best(x []feats, against []float32) (int, float32) {
	i, t := trust(&m.w, x, against)
	var s float32
	for d := range ng {
		s += t[d] * m.g[d]
	}
	return i, sigmoid(s)
}

func (m *Model) Choose(s *Space, bags []*SenseBag, c, article *Context, target uint32, modern bool) (int, float32, bool) {
	if len(bags) < 2 {
		if len(bags) == 0 {
			return 0, 0, false
		}
		return 0, float32(math.Inf(1)), true
	}
	of := func(c *Context) []feats {
		out := make([]feats, len(bags))
		for i, b := range bags {
			out[i] = features(s, c, b, target)
		}
		return out
	}
	x := of(c)
	against := make([]float32, len(bags))
	for i, b := range bags {
		if i > 0 {
			against[i] += rarer
		}
		if modern && b.marked {
			against[i] += marked
		}
	}
	i, p := m.best(x, against)
	j, q := m.best(x, nil)
	p = min(p, q)
	least := float32(sureOld)
	if modern {
		least = sure
	}
	if i != j || p < least {
		return 0, 0, false
	}
	if article != nil && probs(&m.w, of(article), nil)[i] < 1/float32(len(bags)) {
		return 0, 0, false
	}
	return i, p, true
}

func adam(w, g, m, v *[nf]float32, t int) {
	for d := range len(*w) {
		(*m)[d] = 0.9*(*m)[d] + 0.1*(*g)[d]
		(*v)[d] = 0.99*(*v)[d] + 0.01*(*g)[d]*(*g)[d]
		a := (*m)[d] / (1 - powi(0.9, t))
		b := (*v)[d] / (1 - powi(0.99, t))
		(*w)[d] += 0.05 * a / (float32(math.Sqrt(float64(b))) + 1e-8)
	}
}

func powi(x float32, n int) float32 {
	r := float32(1)
	for range n {
		r *= x
	}
	return r
}

func trainModel(ks []*known) Model {
	n := float32(len(ks))
	var w, m, v feats
	for t := 1; t <= 400; t++ {
		var g feats
		for _, k := range ks {
			for j, p := range probs(&w, k.x, nil) {
				e := -p
				if j == k.right {
					e = 1 - p
				}
				for d := range nf {
					g[d] += e * k.x[j][d] / n
				}
			}
		}
		for d := range nf {
			g[d] -= 1e-4 * w[d]
		}
		adam(&w, &g, &m, &v, t)
	}
	type sample struct {
		x [ng]float32
		y float32
	}
	ts := make([]sample, len(ks))
	for i, k := range ks {
		j, t := trust(&w, k.x, nil)
		ts[i].x = t
		if j == k.right {
			ts[i].y = 1
		}
	}
	var g, gm, gv [ng]float32
	for t := 1; t <= 600; t++ {
		var d [ng]float32
		for _, s := range ts {
			var z float32
			for i := range ng {
				z += s.x[i] * g[i]
			}
			e := s.y - sigmoid(z)
			for i := range ng {
				d[i] += e * s.x[i] / n
			}
		}
		adam(&g, &d, &gm, &gv, t)
	}
	return Model{w, g}
}

func knownExamples(ix *dict.Index, ss *senses.Senses, s *Space, l *Lemmas) []*known {
	done := map[string]bool{}
	var out []*known
	for id := range uint32(ix.Len()) {
		r, _ := ix.Rec(id)
		key := morph.Norm(r.Lemma)
		if done[key] {
			continue
		}
		done[key] = true
		if r.Source == morph.VKS || r.Source == morph.SMS {
			continue
		}
		defs := Definitions(ix, ss, r.Lemma)
		if len(defs) < 2 {
			continue
		}
		target := l.first[id]
		base := make([]SenseBag, len(defs))
		for i := range defs {
			base[i] = senseBag(s, l, target, &defs[i].Sense, len(defs[i].Sense.Examples)/2)
		}
		for i := range defs {
			for k, x := range defs[i].Sense.Examples {
				bags := slices.Clone(base)
				bags[i] = senseBag(s, l, target, &defs[i].Sense, k)
				c := NewContext(s, l, target, noBold.Replace(x.Text))
				fs := make([]feats, len(bags))
				for j := range bags {
					fs[j] = features(s, c, &bags[j], target)
				}
				out = append(out, &known{target, fs, i})
			}
		}
	}
	return out
}

func Learn(ix *dict.Index, ss *senses.Senses, s *Space, l *Lemmas) (Model, string) {
	const folds = 5
	ks := knownExamples(ix, ss, s, l)
	fold := func(k *known) uint32 { return (k.lemma * 2654435761 >> 16) % folds }
	type result struct {
		p     float32
		right bool
	}
	var got []result
	for f := range uint32(folds) {
		var train []*known
		for _, k := range ks {
			if fold(k) != f {
				train = append(train, k)
			}
		}
		m := trainModel(train)
		for _, k := range ks {
			if fold(k) == f {
				i, p := m.best(k.x, nil)
				got = append(got, result{p, i == k.right})
			}
		}
	}
	n := float32(len(got))
	var chance float32
	for _, k := range ks {
		chance += 1 / float32(len(k.x))
	}
	var b strings.Builder
	fmt.Fprintf(&b, "sense test on %v Wiktionary examples: guessing %.1f %%", n, 100*chance/n)
	for _, t := range [...]struct {
		name  string
		least float32
	}{{"best guess for all", 0}, {"sure", sure}, {"sure, old text", sureOld}} {
		var sel, right int
		for _, g := range got {
			if g.p >= t.least {
				sel++
				if g.right {
					right++
				}
			}
		}
		fmt.Fprintf(&b, "\n  %s: %.1f %% right, %.0f %% of examples", t.name, 100*float32(right)/float32(sel), 100*float32(sel)/n)
	}
	return trainModel(ks), b.String()
}
