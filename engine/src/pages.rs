//! Writes the pages. What goes around them is in pages.bin.

use crate::App;
use crate::blob::Got;
use crate::browse::Sort;
use crate::data::Data;
use crate::dict::{Hit, Index, Part};
use crate::explain::Piece;
use crate::out::*;
use crate::text::{norm, short, take};
use crate::thesaurus::Suggestions;
use crate::words::{Defs, Saying};

const POS: [&str; 12] = [
	"substantiivi",
	"adjektiivi",
	"verbi",
	"adverbi",
	"interjektio",
	"pronomini",
	"numeraali",
	"konjunktio",
	"prepositio",
	"postpositio",
	"lyhenne",
	"kieltoverbi",
];

pub fn pos_names(pos: u16) -> String {
	let names: Vec<_> = POS.iter().enumerate().filter(|(i, _)| pos >> i & 1 == 1).map(|x| *x.1).collect();
	names.join(", ")
}

/// Pages are cut where the query and the content go; see sana/src/site.rs.
pub struct Pages {
	search: [&'static str; 4],
	empty: &'static str,
	found: [&'static str; 3],
	browse: [&'static str; 2],
	pub missing: &'static str,
}

impl Pages {
	pub fn new(d: Data) -> Pages {
		let mut r = d.read(0);
		let mut next = || r.str();
		Pages { search: [next(), next(), next(), next()], empty: next(), found: [next(), next(), next()], browse: [next(), next()], missing: next() }
	}
}

const PER_PAGE: usize = 50;

const SORTS: [(&str, &str, Sort); 6] = [
	("lahde", "lähteen mukaan", Sort::Source),
	("aakkoset", "aakkosjärjestys", Sort::Alphabet),
	("lyhyin", "lyhyin ensin", Sort::Shortest),
	("pisin", "pisin ensin", Sort::Longest),
	("uusin", "uusin ensin", Sort::Newest),
	("vanhin", "vanhin ensin", Sort::Oldest),
];

/// The tabs, each with the kinds of items it has.
const TABS: [(&str, &str, &[usize]); 8] = [
	("", "Kaikki", &[]),
	("sanonnat", "Sanonnat", &[0, 1]),
	("kirjat", "Kirjat", &[2]),
	("wikisanakirja", "Wikisanakirja", &[3]),
	("eduskunta", "Eduskunta", &[4]),
	("finlex", "Finlex", &[5]),
	("wikipedia", "Wikipedia", &[6]),
	("tatoeba", "Tatoeba", &[7]),
];

/// link writes a link to a word's page. end ends its start tag.
pub fn link(s: &mut String, lemma: &str, end: &str) {
	s.push_str("<a href=\"");
	word(s, lemma);
	tag(s, end, lemma, "</a>");
}

/// source writes a link to where an example is from.
pub fn source(s: &mut String, url: &str, name: &str, end: &str) {
	let scheme = url.split_once(':').map(|u| u.0).filter(|u| !u.contains('/'));
	let safe = scheme.is_none_or(|u| ["http", "https", "mailto", "tel", "ftp", "ftps"].iter().any(|x| u.eq_ignore_ascii_case(x)));
	tag(s, "<a href=\"", if safe { url } else { "about:invalid#TemplFailedSanitizationURL" }, end);
	tag(s, "", name, "</a>");
}

/// Asked is what the browse page shows, for the links to other views of it.
struct View<'a> {
	q: &'a str,
	sort: &'a str,
}

impl View<'_> {
	fn link(&self, s: &mut String, tab: &str, page: usize) {
		s.push_str("<a href=\"/esimerkit");
		let mut start = "?";
		let sort = if self.sort == SORTS[0].0 { "" } else { self.sort };
		for (name, value) in [("jarj=", sort), ("lahde=", tab), ("q=", self.q)] {
			if !value.is_empty() {
				raw(s, &[start, name]);
				query(s, value);
				start = "&amp;";
			}
		}
		if page > 1 {
			raw(s, &[start, "sivu="]);
			num(s, page);
		}
		s.push('"');
	}
}

impl App {
	/// search gives the page for a query, or where to go if it is a word.
	pub fn search(&self, q: &str) -> Result<String, String> {
		let ix = &self.ix;
		let q = q.trim();
		if let [h] = &ix.exact(q)[..] {
			let mut to = String::new();
			form_of(&mut to, h);
			return Err(to);
		}
		if q.is_empty() {
			return Ok(self.pages.empty.to_string());
		}
		let (hits, close) = ix.search(q);
		let parts = ix.parts_of_unknown(q);
		let p = &self.pages.search;
		let mut s = String::with_capacity(16 << 10);
		tag(&mut s, p[0], q, p[1]);
		esc(&mut s, q);
		raw(&mut s, &[p[2], "<section aria-labelledby=\"results-title\">"]);
		tag(&mut s, "<h1 id=\"results-title\">", q, "</h1>");
		if close && !hits.is_empty() {
			s.push_str("<p role=\"status\">Meinaakko tätä? </p>");
		} else if close && parts.is_empty() {
			s.push_str("<p role=\"status\">Ei tuloksia. Tarkista kirjoitusasu tai kokeile lyhyempää hakua.</p>");
		}
		compound(&mut s, ix, &self.defs, &parts);
		if !hits.is_empty() {
			s.push_str("<ul aria-label=\"Hakutulokset\" class=\"hits\">");
			for h in &hits {
				s.push_str("<li><a href=\"");
				form_of(&mut s, h);
				tag(&mut s, "\"><b>", h.lemma, "</b> ");
				if h.form != h.lemma {
					tag(&mut s, "<span class=\"chip\">muoto ", &h.form, "</span> ");
				}
				let pos = ix.rec(h.id).map_or(String::new(), |r| pos_names(r.pos));
				if !pos.is_empty() {
					tag(&mut s, "<span class=\"chip\">", &pos, "</span>");
				}
				s.push_str("</a> ");
				if let Some(d) = self.defs.of(ix, h.lemma).filter(|d| !d.text.is_empty()) {
					tag(&mut s, "<p>", &short(d.text, 140), "</p>");
				}
				s.push_str("</li>");
			}
			s.push_str("</ul>");
		} else if !close && parts.is_empty() {
			s.push_str("<p>Ei löytyny mitään.</p>");
		}
		raw(&mut s, &["</section>", p[3]]);
		Ok(s)
	}

	pub fn suggestions(&self, q: &str) -> String {
		let mut s = String::new();
		let words = self.words.suggest(&self.ix, q).into_iter().filter_map(|id| self.ix.rec(id));
		for (i, r) in words.enumerate() {
			s.push_str("<a id=\"suggest-");
			num(&mut s, i);
			s.push_str("\" role=\"option\" aria-selected=\"false\" tabindex=\"-1\" href=\"");
			word(&mut s, r.lemma);
			tag(&mut s, "\"><b>", r.lemma, "</b> ");
			if let Some(d) = self.defs.of(&self.ix, r.lemma).filter(|d| !d.text.is_empty()) {
				tag(&mut s, "<span>", &short(d.text, 64), "</span>");
			}
			s.push_str("</a>");
		}
		s
	}

	/// searched explains the form that a word was searched with.
	pub fn searched(&self, lemma: &str, form: &str) -> String {
		let mut s = String::new();
		let ways = if norm(form) == norm(lemma) { Vec::new() } else { self.ix.explain(lemma, form) };
		if ways.is_empty() {
			return s;
		}
		tag(&mut s, "<section><h2>", form, "</h2>");
		for mut pieces in ways {
			if let [one] = &mut pieces[..] {
				one.text = form.to_string();
			} else {
				sum(&mut s, pieces.iter().map(|p| &*p.text));
			}
			s.push_str("<dl class=\"parts\">");
			meanings(&mut s, &pieces);
			s.push_str("</dl>");
		}
		s.push_str("</section>");
		s
	}

	pub fn browse(&self, q: &str, tab: &str, sort: &str, page: &str) -> Got<String> {
		let q = take(q.trim(), 200);
		let tab = if ["sananlasku", "sananlaskut"].contains(&tab) { "sanonnat" } else { tab };
		let tab = TABS.iter().find(|t| t.0 == tab).unwrap_or(&TABS[0]);
		let sort = SORTS.iter().find(|s| s.0 == sort).unwrap_or(&SORTS[0]);
		let page = page.parse::<u64>().map_or(1, |n| n.clamp(1, 1_000_000)) as usize;
		let f = self.browse.page(&self.ix, &self.ex, q, tab.2, sort.2, (page - 1) * PER_PAGE, PER_PAGE)?;
		let pages = f.total.div_ceil(PER_PAGE).max(1);
		let view = View { q, sort: sort.0 };

		let mut s = String::with_capacity(48 << 10);
		let end = if q.is_empty() {
			s.push_str(self.pages.browse[0]);
			self.pages.browse[1]
		} else {
			tag(&mut s, self.pages.found[0], q, self.pages.found[1]);
			self.pages.found[2]
		};
		s.push_str("<section><h1>Esimerkit ja sanonnat</h1><form action=\"/esimerkit\" method=\"get\" role=\"search\" class=\"filter\"><label for=\"browse-q\" class=\"sr-only\">Hae esimerkeistä</label> ");
		tag(
			&mut s,
			"<input id=\"browse-q\" type=\"search\" name=\"q\" value=\"",
			q,
			"\" placeholder=\"Hae esimerkeistä\" autocomplete=\"off\" enterkeyhint=\"search\"> ",
		);
		if !tab.0.is_empty() {
			raw(&mut s, &["<input type=\"hidden\" name=\"lahde\" value=\"", tab.0, "\"> "]);
		}
		s.push_str("<label for=\"browse-sort\" class=\"sr-only\">Järjestys</label> <select id=\"browse-sort\" name=\"jarj\" data-submit>");
		for x in &SORTS {
			raw(&mut s, &["<option value=\"", x.0, if x.0 == sort.0 { "\" selected>" } else { "\">" }, x.1, "</option>"]);
		}
		s.push_str("</select> <button type=\"submit\">Hae</button></form><p class=\"hint\">Sana löytyy kaikissa taivutusmuodoissaan. Tarkka haku <code>\"pitkin matkaa\"</code>, sanan alku <code>kala*</code></p><nav aria-label=\"Lähde\" class=\"pills\">");
		for t in &TABS {
			view.link(&mut s, t.0, 1);
			raw(&mut s, &[" aria-current=\"", if t.0 == tab.0 { "page" } else { "false" }, "\">", t.1, " <span class=\"count\">"]);
			let n = if t.2.is_empty() { f.counts.iter().sum() } else { t.2.iter().map(|&k| f.counts[k]).sum() };
			spaced(&mut s, n);
			s.push_str("</span></a>");
		}
		s.push_str("</nav>");
		if f.items.is_empty() {
			s.push_str("<p>Ei löytyny mitään.</p>");
		} else {
			s.push_str("<p role=\"status\" class=\"hint\">");
			spaced(&mut s, f.total);
			s.push_str(" tulosta, sivu ");
			spaced(&mut s, page);
			s.push('/');
			spaced(&mut s, pages);
			s.push_str("</p><ul class=\"finds\">");
			for x in &f.items {
				s.push_str("<li><p class=\"text\">");
				bold(&mut s, &x.text);
				s.push_str("</p>");
				if !x.gloss.is_empty() {
					tag(&mut s, "<p class=\"gloss\">", &x.gloss, "</p>");
				} else if !x.en.is_empty() {
					tag(&mut s, "<p class=\"gloss\">englanniksi: <span lang=\"en\">", &x.en, "</span></p>");
				}
				s.push_str("<p class=\"by\">");
				link(&mut s, &x.lemma, "\">");
				s.push(' ');
				if x.url.is_empty() {
					tag(&mut s, "<span>", if x.source.is_empty() { "Wikisanakirja" } else { &x.source }, "</span> ");
				} else {
					source(&mut s, &x.url, &x.source, "\">");
					s.push(' ');
				}
				if !x.original.is_empty() {
					tag(&mut s, "<span>Alkuperäinen: <i>", &x.original, "</i></span>");
				}
				s.push_str("</p></li>");
			}
			s.push_str("</ul>");
		}
		if pages > 1 {
			s.push_str("<nav aria-label=\"Sivut\" class=\"pager\"><div>");
			if page > 1 {
				view.link(&mut s, tab.0, pages.min(page - 1));
				s.push_str(" rel=\"prev\">← Edellinen</a>");
			}
			s.push_str("</div><span>");
			spaced(&mut s, page);
			s.push_str(" / ");
			spaced(&mut s, pages);
			s.push_str("</span><div>");
			if page < pages {
				view.link(&mut s, tab.0, page + 1);
				s.push_str(" rel=\"next\">Seuraava →</a>");
			}
			s.push_str("</div></nav>");
		}
		raw(&mut s, &["</section>", end]);
		Ok(s)
	}
}

/// form_of writes the address of a word's page that explains the form found.
fn form_of(s: &mut String, h: &Hit) {
	word(s, h.lemma);
	if h.form != h.lemma {
		s.push_str("?muoto=");
		path(s, &h.form);
	}
}

fn sum<'a>(s: &mut String, parts: impl Iterator<Item = &'a str>) {
	s.push_str("<p class=\"sum\">");
	for (i, p) in parts.enumerate() {
		tag(s, if i > 0 { "<span> + </span>" } else { "" }, p, "");
	}
	s.push_str("</p>");
}

fn meanings(s: &mut String, pieces: &[Piece]) {
	for p in pieces.iter().filter(|p| !p.means.is_empty()) {
		tag(s, "<div><dt>", &p.text, "</dt>");
		tag(s, "<dd>", &p.means, "</dd></div>");
	}
}

/// compound shows the parts of a compound, the endings of the last one and
/// what they mean.
pub fn compound(s: &mut String, ix: &Index, defs: &Defs, parts: &[Part]) {
	let Some((head, front)) = parts.split_last() else { return };
	let ways = if head.surface == norm(head.lemma) { Vec::new() } else { ix.explain(head.lemma, &head.surface) };
	let pieces = ways.first().map_or(&[][..], |w| w);
	s.push_str("<section><h2>Yhdyssana</h2>");
	let front = front.iter().map(|p| &*p.surface);
	if pieces.is_empty() {
		sum(s, front.chain([&*head.surface]));
	} else {
		sum(s, front.chain(pieces.iter().map(|p| &*p.text)));
	}
	s.push_str("<dl class=\"parts\">");
	for p in parts {
		s.push_str("<div><dt>");
		link(s, p.lemma, "\">");
		let def = defs.of(ix, p.lemma).map_or("ei vielä määritelmää", |d| d.text);
		tag(s, "</dt><dd>", def, "</dd></div>");
	}
	meanings(s, pieces);
	s.push_str("</dl></section>");
}

fn sayings(s: &mut String, title: &str, items: &[Saying]) {
	if items.is_empty() {
		return;
	}
	raw(s, &["<h3>", title, "</h3><ul>"]);
	for i in items {
		tag(s, "<li><b>", i.phrase, "</b> ");
		tag(s, "<small>", i.gloss, "</small></li>");
	}
	s.push_str("</ul>");
}

pub fn alternatives(word: &str, x: &Suggestions) -> String {
	let mut s = String::new();
	tag(&mut s, "<h2>", word, "</h2>");
	for r in &x.readings {
		s.push_str("<p>");
		link(&mut s, r.lemma, "\" target=\"_blank\">");
		s.push(' ');
		if !r.def.is_empty() {
			tag(&mut s, "– ", r.def, "");
		}
		s.push_str("</p>");
		if r.synonyms.is_empty() {
			continue;
		}
		s.push_str("<ul class=\"swaps\">");
		for y in &r.synonyms {
			for form in &y.forms {
				tag(&mut s, "<li><button type=\"button\" title=\"", y.lemma, "\" data-form=\"");
				esc(&mut s, form);
				tag(&mut s, "\">", form, " ");
				if !y.register.is_empty() {
					tag(&mut s, "<small>", &y.register.join(", "), "</small>");
				}
				s.push_str("</button></li>");
			}
		}
		s.push_str("</ul>");
	}
	sayings(&mut s, "Sama sanontana", &x.meant);
	sayings(&mut s, "Sanontoja tästä sanasta", &x.sayings);
	if !x.examples.is_empty() {
		s.push_str("<h3>Esimerkkejä</h3><ul>");
		for e in &x.examples {
			s.push_str("<li>");
			bold(&mut s, &e.text);
			s.push_str("<small>");
			if e.url.is_empty() {
				esc(&mut s, &e.source)
			} else {
				source(&mut s, &e.url, &e.source, "\" target=\"_blank\">")
			}
			s.push_str("</small></li>");
		}
		s.push_str("</ul>");
	}
	if x.readings.is_empty() && x.meant.is_empty() && x.sayings.is_empty() && x.examples.is_empty() {
		s.push_str("<p>Ei löytyny mitään.</p>");
	}
	s
}
