package page

import (
	"strconv"
	"strings"

	"sana/internal/app"
	"sana/internal/browse"
	"sana/internal/morph"
)

const perPage = 50

type sortName struct {
	by   browse.Sort
	name string
}

var sorts = []sortName{
	{browse.BySource, "lahde"},
	{browse.ByAlphabet, "aakkoset"},
	{browse.ByShortest, "lyhyin"},
	{browse.ByLongest, "pisin"},
	{browse.ByNewest, "uusin"},
	{browse.ByOldest, "vanhin"},
}

type category struct {
	name, label string
	kinds       []browse.Kind
}

var categories = []category{
	{"sanonnat", "Sanonnat", []browse.Kind{browse.Idiom, browse.Proverb}},
	{"kirjat", "Kirjat", []browse.Kind{browse.Book}},
	{"wikisanakirja", "Wikisanakirja", []browse.Kind{browse.Wiktionary}},
	{"eduskunta", "Eduskunta", []browse.Kind{browse.Parliament}},
	{"finlex", "Finlex", []browse.Kind{browse.Law}},
	{"wikipedia", "Wikipedia", []browse.Kind{browse.Wikipedia}},
}

type Item struct {
	Kind     string `json:"kind"`
	Text     string `json:"text"`
	Gloss    string `json:"gloss"`
	En       string `json:"en"`
	Source   string `json:"source"`
	URL      string `json:"url,omitempty"`
	Original string `json:"original,omitempty"`
	Lemma    string `json:"lemma"`
}

type Tab struct {
	Kind  string `json:"kind"`
	Label string `json:"label"`
	Count int    `json:"count"`
}

type BrowsePage struct {
	Query string `json:"query"`
	Kind  string `json:"kind"`
	Sort  string `json:"sort"`
	Tabs  []Tab  `json:"tabs"`
	Items []Item `json:"items"`
	Total int    `json:"total"`
	Page  int    `json:"page"`
	Pages int    `json:"pages"`
}

func item(f browse.Found) Item {
	return Item{f.Kind.String(), f.Text, f.Gloss, f.En, f.Source, f.URL, f.Original, f.Lemma}
}

func Browse(a *app.App, q, lahde, jarj, sivu string) BrowsePage {
	query := morph.TakeRunes(strings.TrimSpace(q), 200)
	if lahde == "sananlasku" || lahde == "sananlaskut" {
		lahde = "sanonnat"
	}
	var cat *category
	for i := range categories {
		if categories[i].name == lahde {
			cat = &categories[i]
		}
	}
	s := sorts[0]
	for _, x := range sorts {
		if x.name == jarj {
			s = x
		}
	}
	page := 1
	if n, err := strconv.ParseUint(strings.TrimPrefix(sivu, "+"), 10, 64); err == nil {
		page = int(min(max(n, 1), 1_000_000))
	}
	var kinds []browse.Kind
	out := BrowsePage{Query: query, Sort: s.name, Page: page}
	if cat != nil {
		kinds, out.Kind = cat.kinds, cat.name
	}
	f := a.Browse.Page(a.Index, query, kinds, s.by, (page-1)*perPage, perPage)
	all := 0
	for _, c := range f.Counts {
		all += c
	}
	out.Tabs = append(out.Tabs, Tab{"", "Kaikki", all})
	for _, c := range categories {
		n := 0
		for _, k := range c.kinds {
			n += f.Counts[k]
		}
		out.Tabs = append(out.Tabs, Tab{c.name, c.label, n})
	}
	out.Items = make([]Item, len(f.Items))
	for i, x := range f.Items {
		out.Items[i] = item(x)
	}
	out.Total = f.Total
	out.Pages = max((f.Total+perPage-1)/perPage, 1)
	return out
}
