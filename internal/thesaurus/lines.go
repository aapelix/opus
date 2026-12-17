package thesaurus

import (
	"cmp"
	"hash/fnv"
	"slices"
	"strconv"
	"strings"

	"sana/internal/morph"
)

type pick struct {
	line  line
	spec  int
	topic string
}

func lineID(s string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(s))
	return h.Sum32()
}

func (r *teller) random(n int) int {
	r.seed += 0x9e3779b97f4a7c15
	z := r.seed
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return int((z ^ (z >> 31)) % uint64(max(n, 1)))
}

func holes(s string) []string {
	var out []string
	for {
		_, rest, ok := strings.Cut(s, "{")
		if !ok {
			return out
		}
		hole, after, ok := strings.Cut(rest, "}")
		if !ok {
			return out
		}
		out = append(out, hole)
		s = after
	}
}

func (r *teller) slot(hole string, s *scene) (string, int, bool) {
	if strings.Contains(hole, "|") {
		ways := strings.Split(hole, "|")
		return ways[r.random(len(ways))], 0, true
	}
	if a, b, ok := strings.Cut(hole, "-"); ok {
		from, err1 := strconv.Atoi(a)
		to, err2 := strconv.Atoi(b)
		if err1 == nil && err2 == nil {
			return strconv.Itoa(from + r.random(to-from+1)), 0, true
		}
	}
	name, tag, _ := strings.Cut(hole, ":")
	low := morph.LowerFirst(name)
	big := func(w string) string {
		if low != name {
			return morph.UpperFirst(w)
		}
		return w
	}
	if tag == "" {
		tag = "nom"
	}
	if low == "teko" {
		if len(s.deeds) == 0 {
			return "", 0, false
		}
		w := r.forms(s.deeds[0])[tag]
		return big(w), 2, w != ""
	}
	if !strings.HasSuffix(tag, ".pl") {
		tag += ".sg"
	}
	for _, x := range s.things {
		if low != "asia" && !slices.Contains(x.topics, low) {
			continue
		}
		if w := x.forms[tag]; w != "" {
			if low == "asia" {
				return big(w), 2, true
			}
			return big(w), 3, true
		}
	}
	return "", 0, false
}

func (r *teller) fill(text string, s *scene) string {
	for _, h := range holes(text) {
		w, _, _ := r.slot(h, s)
		text = strings.Replace(text, "{"+h+"}", w, 1)
	}
	return text
}

func aboutPeople(l line) bool {
	return slices.Contains(l.tags, "ihminen") || slices.Contains(l.tags, "perhe") || slices.ContainsFunc(holes(l.text), func(h string) bool {
		name, _, _ := strings.Cut(morph.LowerFirst(h), ":")
		return name == "ihminen"
	})
}

func (r *teller) suits(l line, s *scene) (pick, bool) {
	p := pick{line: l}
	if s.text != "" && s.traits["kuolema"] && !slices.Contains(l.tags, "kuolema") && aboutPeople(l) {
		return p, false
	}
	asks := false
	for _, t := range l.tags {
		if no, ok := strings.CutPrefix(t, "!"); ok {
			if s.traits[no] {
				return p, false
			}
			continue
		}
		if !s.traits[t] {
			return p, false
		}
		asks = asks || t == "kysymys" || t == "käsky"
		if knownTopics[t] {
			p.spec += 3
			p.topic = t
		} else {
			p.spec++
		}
	}
	if s.text != "" && !asks && (s.traits["kysymys"] || s.traits["käsky"]) && len(l.tags) == 0 && len(holes(l.text)) == 0 {
		return p, false
	}
	if strings.HasSuffix(l.text, " mutta") && strings.Contains(s.text, " mutta ") {
		return p, false
	}
	for _, h := range holes(l.text) {
		_, spec, ok := r.slot(h, s)
		if !ok {
			return p, false
		}
		p.spec += spec
		if name, _, _ := strings.Cut(morph.LowerFirst(h), ":"); knownTopics[name] {
			p.topic = name
		}
	}
	return p, true
}

func (r *teller) picks(section string, s *scene) []pick {
	var fresh, old []pick
	for _, l := range remarks[section] {
		if r.used[l.text] {
			continue
		}
		if p, ok := r.suits(l, s); ok {
			if r.seen[lineID(l.text)] > 0 {
				old = append(old, p)
			} else {
				fresh = append(fresh, p)
			}
		}
	}
	if len(fresh) > 0 || section == "paluu" || section == "ennen" || section == "pila" {
		return fresh
	}
	slices.SortStableFunc(old, func(a, b pick) int {
		return cmp.Compare(r.seen[lineID(b.line.text)], r.seen[lineID(a.line.text)])
	})
	return old[:(len(old)+1)/2]
}

func (r *teller) weight(p pick) int {
	if r.calm {
		return 2 + p.spec
	}
	return (1 + p.spec) * (1 + p.spec) * 12 / (1 + 2*r.topicUse[p.topic])
}

func (r *teller) draw(ps []pick, n int) []pick {
	ps = slices.Clone(ps)
	var out []pick
	for len(out) < n && len(ps) > 0 {
		total := 0
		for _, p := range ps {
			total += r.weight(p)
		}
		i := 0
		for left := r.random(total); left >= r.weight(ps[i]); i++ {
			left -= r.weight(ps[i])
		}
		out = append(out, ps[i])
		ps = slices.Delete(ps, i, i+1)
	}
	return out
}

func (r *teller) use(text, topic string) {
	r.used[text] = true
	r.told = append(r.told, lineID(text))
	if topic != "" {
		r.topicUse[topic]++
	}
}

func (r *teller) added(section string, s *scene) (Piece, bool) {
	r.calm = section == "loppu" || section == "johdanto"
	defer func() { r.calm = false }()
	ps := r.draw(r.picks(section, s), 4)
	if len(ps) == 0 {
		return Piece{}, false
	}
	p := Piece{}
	for _, x := range ps {
		p.Options = append(p.Options, r.fill(x.line.text, s))
	}
	r.use(ps[0].line.text, ps[0].topic)
	return p, true
}
