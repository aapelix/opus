package thesaurus

import (
	"slices"
	"strings"
	"testing"
)

func TestLinesAreSound(t *testing.T) {
	tags := append([]string{"kysymys", "huuto", "käsky", "mennyt", "nyt", "toteamus", "minä", "lyhyt", "pitkä"}, styles...)
	nouns := map[string]bool{"asia": true, "teko": true}
	for _, of := range kinds {
		for _, k := range of {
			nouns[k] = true
		}
	}
	for section, lines := range remarks {
		if !slices.Contains([]string{"loppu", "johdanto", "ennen", "jälkeen", "paluu", "pila", "toisto"}, section) {
			t.Errorf("unknown section %q", section)
		}
		seen := map[string]bool{}
		for _, l := range lines {
			if seen[l.text] {
				t.Errorf("repeats %q", l.text)
			}
			seen[l.text] = true
			for _, tag := range l.tags {
				if tag = strings.TrimPrefix(tag, "!"); !knownTopics[tag] && !slices.Contains(tags, tag) {
					t.Errorf("unknown tag %q", tag)
				}
			}
			for _, h := range holes(l.text) {
				name, _, _ := strings.Cut(strings.ToLower(h), ":")
				if !strings.Contains(h, "|") && !strings.Contains(h, "-") && !nouns[name] {
					t.Errorf("unknown slot {%s} in %q", h, l.text)
				}
			}
			if rude.MatchString(l.text) && !slices.Contains(l.tags, "törkeä") {
				t.Errorf("rude without the tag: %q", l.text)
			}
		}
	}
}
