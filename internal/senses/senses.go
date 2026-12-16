package senses

import (
	"encoding/binary"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"path/filepath"

	"sana/internal/corpus"
	"sana/internal/dict"
)

func Key(text string) string {
	h := uint32(0x811c9dc5)
	for i := range len(text) {
		h = (h ^ uint32(text[i])) * 0x01000193
	}
	return fmt.Sprintf("%08x", h)
}

type Example struct {
	Text   string `json:"text"`
	Source string `json:"source"`
	Quote  bool   `json:"quote"`
}

type Sense struct {
	Kind       string      `json:"kind"`
	Text       string      `json:"text"`
	Sub        bool        `json:"sub"`
	Figurative bool        `json:"figurative"`
	Register   []string    `json:"register"`
	Scope      *string     `json:"scope"`
	Domain     []string    `json:"domain"`
	Note       *string     `json:"note"`
	Tpl        *string     `json:"tpl"`
	Base       *string     `json:"base"`
	Examples   []Example   `json:"examples"`
	Corpus     []corpus.Ex `json:"corpus,omitzero"`
}

type Related struct {
	Kind  string
	Words []string
}

func (r Related) MarshalJSON() ([]byte, error) {
	return json.Marshal([2]any{r.Kind, r.Words})
}

func (r *Related) UnmarshalJSON(b []byte) error {
	var v []jsontext.Value
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	if len(v) > 0 {
		if err := json.Unmarshal(v[0], &r.Kind); err != nil {
			return err
		}
	}
	if len(v) > 1 {
		return json.Unmarshal(v[1], &r.Words)
	}
	return nil
}

type Wikt struct {
	Word    string    `json:"word"`
	Pos     string    `json:"pos"`
	Type    *uint32   `json:"type"`
	Senses  []Sense   `json:"senses"`
	Related []Related `json:"related"`
	Idioms  []Idiom   `json:"idioms"`
	Quotes  []IdiomEx `json:"quotes,omitempty"`
	Source  *string   `json:"source,omitzero"`
}

type Idiom struct {
	Phrase   string    `json:"phrase"`
	Gloss    string    `json:"gloss"`
	En       string    `json:"en,omitempty"`
	Proverb  bool      `json:"proverb,omitzero"`
	Source   *string   `json:"source,omitzero"`
	Examples []IdiomEx `json:"examples"`
}

type IdiomEx struct {
	Text   string  `json:"text"`
	Source *string `json:"source"`
}

type Senses struct {
	m []byte
	n int
}

func Open(dir string) (*Senses, error) {
	m, err := dict.Map(filepath.Join(dir, "senses.bin"))
	if err != nil {
		return nil, err
	}
	return &Senses{m, int(binary.LittleEndian.Uint32(m))}, nil
}

func (s *Senses) off(i int) int { return int(binary.LittleEndian.Uint32(s.m[4+4*i:])) }

func (s *Senses) Raw(id int) []byte {
	if id < 0 || id >= s.n {
		return nil
	}
	a, b := s.off(id), len(s.m)
	if id+1 < s.n {
		b = s.off(id + 1)
	}
	return s.m[a:b]
}

func (s *Senses) Get(id int) []Wikt {
	raw := s.Raw(id)
	if len(raw) == 0 {
		return nil
	}
	var w []Wikt
	if json.Unmarshal(raw, &w) != nil {
		return nil
	}
	return w
}

func (s *Senses) Len() int { return s.n }
