package web

import (
	"context"
	"embed"
	"fmt"
	"hash/crc32"
	"html"
	"io"
	"io/fs"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/a-h/templ"

	"sana/internal/etym"
	"sana/internal/page"
)

//go:embed static
var staticFS embed.FS

//go:embed assets
var assetFS embed.FS

var indent = regexp.MustCompile(`(?m)^\s+`)

func source(name string) string {
	b, err := assetFS.ReadFile("assets/" + name)
	if err != nil {
		panic(err)
	}
	return indent.ReplaceAllString(string(b), "")
}

func hash(b []byte) string { return fmt.Sprintf("%08x", crc32.ChecksumIEEE(b)) }

var assets = func() map[string]string {
	out := map[string]string{}
	files, _ := fs.ReadDir(staticFS, "static")
	for _, f := range files {
		b, _ := staticFS.ReadFile("static/" + f.Name())
		out[f.Name()] = "/a/" + hash(b) + "/" + f.Name()
	}
	return out
}()

func asset(name string) string { return assets[name] }

var (
	siteCSS      = strings.ReplaceAll(source("site.css"), "KatagamiSans.woff2", asset("KatagamiSans.woff2"))
	browseCSS    = source("browse.css")
	funnyCSS     = source("write.css") + source("funny.css")
	manualCSS    = source("write.css") + source("manual.css")
	themeJS      = source("theme.js")
	baseJS       = source("base.js") + source("mine.js")
	funnyJS      = source("write.js") + source("funny.js")
	manualJS     = source("write.js") + source("manual.js")
	translateCSS = source("write.css") + source("translate.css")
	translateJS  = source("write.js") + source("translate.js")
	accountCSS   = source("account.css")
	readerCSS    = source("write.css") + source("read.css")
	readerJS     = source("write.js") + source("read.js")
	omatCSS      = source("omat.css")
	omatJS       = source("omat.js")
	wordsCSS     = source("words.css")
	wordsJS      = source("words.js")
	statsCSS     = source("write.css") + source("stats.css")
	statsJS      = source("write.js") + source("stats.js")
)

const (
	emailMax    = 254
	codeMinutes = 15
	plusTimes   = 2
	plusMonth   = "2 €"
	plusYear    = "20 €"
	sessionDays = 60  // IDLE in cloudflare/site/account.js
	historyMost = 200 // MOST in cloudflare/site/plans.js and internal/web/assets/mine.js
)

// Who runs the site, for the privacy policy and the terms.
const (
	owner        = "Aaro Larjo"
	contact      = "hello@aapelix.dev"
	legalUpdated = "21.12.2026"
)

var mailto = templ.SafeURL("mailto:" + contact)

const translateMax = 3000

var translateTargets = [][2]string{{"fi", "Suomeksi"}, {"en", "Englanniksi"}, {"sv", "Ruotsiksi"}}

const speculation = `<script type="speculationrules">{"prerender":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/tyhmennys*"}},{"not":{"selector_matches":"[target=_blank]"}}]},"eagerness":"moderate"}]}</script>`

func style(s string) templ.Component { return templ.Raw("<style>" + s + "</style>") }
func script(s string) templ.Component {
	return templ.Raw(`<script data-cfasync="false">` + s + "</script>")
}
func module(s string) templ.Component {
	return templ.Raw(`<script type="module" data-cfasync="false">` + s + "</script>")
}

const cc = templ.SafeURL("https://creativecommons.org/licenses/by/4.0/deed.fi")

var (
	layers    = []string{"itämerensuomi", "saame", "mordva, mari", "permiläiset", "ugrilaiset", "samojedi"}
	depthName = []string{
		"Itämerensuomalainen sana",
		"Suomalais-saamelainen sana",
		"Suomalais-volgalainen sana",
		"Suomalais-permiläinen sana",
		"Suomalais-ugrilainen sana",
		"Uralilainen sana, suomen vanhimpia",
	}
	sorts = [][2]string{
		{"lahde", "lähteen mukaan"},
		{"aakkoset", "aakkosjärjestys"},
		{"lyhyin", "lyhyin ensin"},
		{"pisin", "pisin ensin"},
		{"uusin", "uusin ensin"},
		{"vanhin", "vanhin ensin"},
	}
)

func wordPath(s string) string       { return "/w/" + page.PathEscape(s) }
func wordURL(s string) templ.SafeURL { return templ.SafeURL(wordPath(s)) }
func itoa(n int) string              { return strconv.Itoa(n) }
func yes(b bool) string              { return strconv.FormatBool(b) }
func join(s []string) string         { return strings.Join(s, ", ") }

func or(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func when(b bool, s string) string {
	if b {
		return s
	}
	return ""
}

func mark(b bool) string  { return when(b, "?") }
func doubt(b bool) string { return when(b, ", epävarma") }

func credit(s string) string { return when(s != "", " ("+s+")") }
func newer(s string) string  { return "uudempi tieto" + when(s != "", ", "+s) }

func current(b bool) string {
	if b {
		return "page"
	}
	return "false"
}

func tab(b bool) string {
	if b {
		return "0"
	}
	return "-1"
}

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

func under(path, root string) bool { return path == root || strings.HasPrefix(path, root+"/") }

func head[T any](s []T, n int) []T { return s[:min(len(s), n)] }

func cut(n int) int {
	if n > 8 {
		return 6
	}
	return n
}

func number(n int) string {
	s := itoa(n)
	for i := len(s) - 3; i > 0; i -= 3 {
		s = s[:i] + " " + s[i:]
	}
	return s
}

func browseURL(r page.BrowsePage, kind string, n int) templ.SafeURL {
	q := url.Values{}
	if r.Query != "" {
		q.Set("q", r.Query)
	}
	if kind != "" {
		q.Set("lahde", kind)
	}
	if r.Sort != "lahde" {
		q.Set("jarj", r.Sort)
	}
	if n > 1 {
		q.Set("sivu", itoa(n))
	}
	if len(q) == 0 {
		return "/esimerkit"
	}
	return templ.SafeURL("/esimerkit?" + q.Encode())
}

func browseTitle(r page.BrowsePage) string {
	if r.Query != "" {
		return r.Query + " – esimerkit"
	}
	return "Esimerkit ja sanonnat"
}

func describe(w page.WordPage) string {
	for _, e := range w.Entries {
		for _, x := range e.Wikt {
			for _, s := range x.Senses {
				if s.Kind == "def" && s.Text != "" {
					return w.Lemma + ": " + page.Short(s.Text, 140)
				}
			}
		}
	}
	return w.Lemma + ": merkitys, taivutus, esimerkit ja riimit"
}

func text(f func(b *strings.Builder)) templ.Component {
	return templ.ComponentFunc(func(_ context.Context, w io.Writer) error {
		var b strings.Builder
		f(&b)
		_, err := io.WriteString(w, b.String())
		return err
	})
}

func tag(b *strings.Builder, open, s, end string) {
	b.WriteString(open)
	b.WriteString(html.EscapeString(s))
	b.WriteString(end)
}

func hl(s string) templ.Component {
	return text(func(b *strings.Builder) {
		for i, p := range strings.Split(s, "**") {
			if i%2 == 1 {
				tag(b, "<b>", p, "</b>")
			} else {
				tag(b, "", p, "")
			}
		}
	})
}

func spans(sp []etym.Span) templ.Component {
	return text(func(b *strings.Builder) {
		for _, s := range sp {
			title := ` title="` + html.EscapeString(s.Title) + `">`
			switch {
			case s.K == "lang":
				tag(b, `<span class="lang"`+title, s.T, "</span>")
			case s.K == "word":
				tag(b, "<i>", s.T, "</i>")
			case s.Title != "":
				tag(b, "<abbr"+title, s.T, "</abbr>")
			case s.K == "gloss":
				tag(b, "’", s.T, "’")
			default:
				tag(b, "", s.T, "")
			}
		}
	})
}

func cog(c etym.Cognate) templ.Component {
	return text(func(b *strings.Builder) {
		tag(b, `<span class="cog"><span class="lang" title="`, c.Full, `">`)
		tag(b, "", c.Lang+mark(c.Doubt), "</span> ")
		for i, w := range c.Words {
			tag(b, when(i > 0, ", ")+"<i>", w.W, "</i>")
			if w.G != "" {
				tag(b, ` <span class="g">’`, w.G, "’</span>")
			}
		}
		b.WriteString("</span>")
	})
}

func sum(parts []page.PartView) templ.Component {
	return text(func(b *strings.Builder) {
		for i, p := range parts {
			tag(b, when(i > 0, "<span> + </span>"), p.Surface, "")
		}
	})
}

func links(words []string) templ.Component {
	return text(func(b *strings.Builder) {
		for _, w := range words {
			tag(b, `<a href="`+wordPath(w)+`">`, w, "</a> ")
		}
	})
}

func headword(a etym.Article, o etym.Origin, many bool) templ.Component {
	return text(func(b *strings.Builder) {
		if o.Via != "" {
			tag(b, `<span class="via">sanasta</span> <a href="`+wordPath(o.Via)+`">`, o.Via, "</a>")
		} else {
			tag(b, "", a.Head, "")
		}
		if a.Hom > 0 && many {
			tag(b, "<sup>", itoa(a.Hom), "</sup>")
		}
	})
}
