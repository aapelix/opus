package web

import (
	"bufio"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"sana/internal/morph"
)

const perSitemap = 50_000

func siteURL(r *http.Request) string {
	if r.TLS == nil && r.Header.Get("X-Forwarded-Proto") == "http" || strings.HasPrefix(r.Host, "localhost") {
		return "http://" + r.Host
	}
	return "https://" + r.Host
}

func robots(w http.ResponseWriter, r *http.Request) {
	cache(w.Header(), time.Hour, day)
	fmt.Fprintf(w, "User-agent: *\nDisallow: /api/\nDisallow: /s?\nSitemap: %s/sitemap.xml\n", siteURL(r))
}

func (s *server) sitemaps(w http.ResponseWriter, r *http.Request) {
	cache(w.Header(), time.Hour, day)
	w.Header().Set("Content-Type", "application/xml")
	fmt.Fprint(w, `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	for n := 0; n*perSitemap < s.a.Index.Len(); n++ {
		fmt.Fprintf(w, "<sitemap><loc>%s/sitemap/%d.xml</loc></sitemap>", siteURL(r), n)
	}
	fmt.Fprint(w, "</sitemapindex>")
}

func (s *server) sitemap(w http.ResponseWriter, r *http.Request) {
	n, err := strconv.Atoi(strings.TrimSuffix(r.PathValue("part"), ".xml"))
	if err != nil || n < 0 || n > s.a.Index.Len()/perSitemap {
		missing(w, r)
		return
	}
	cache(w.Header(), time.Hour, day)
	w.Header().Set("Content-Type", "application/xml")
	b := bufio.NewWriter(w)
	defer b.Flush()
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`)
	host, last := siteURL(r), ""
	for id := n * perSitemap; id < min((n+1)*perSitemap, s.a.Index.Len()); id++ {
		rec, ok := s.a.Index.Rec(uint32(id))
		if !ok || rec.Lemma == last || rec.Source != morph.Kotus && len(s.a.Senses.Raw(id)) == 0 {
			continue
		}
		last = rec.Lemma
		b.WriteString("<url><loc>" + host + wordPath(last) + "</loc></url>")
	}
	b.WriteString("</urlset>")
}
