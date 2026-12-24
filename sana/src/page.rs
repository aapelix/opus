//! Writes the page of a word.

use std::collections::HashSet;

use engine::data::Data;
use engine::dict::{Index, KOTUS, Rec, WIKT};
use engine::morph::Spec;
use engine::out::*;
use engine::pages::{compound, link, pos_names, source};
use engine::text::short;
use engine::words::Defs;

use crate::etym::{Article, Cognate, Etym, Origin, Span};
use crate::examples::{Ex, Examples};
use crate::rhymes::{Group, Rhymes};
use crate::senses::{Idiom, Sense, Senses, Wikt, key};
use crate::swedish::{self, Swedish};
use crate::syllables;
use crate::tables::{Panel, Table, panels};
use crate::timeline::{Books, Step, What, steps};

pub const STAR: &str = r#"<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.2 6-5.5-3-5.5 3 1.2-6-4.5-4.2 6.1-.8z"></path></svg>"#;
const LABELS: [&str; 7] = ["vanhentunut", "vanhahtava", "murteellinen", "arkinen", "slangia", "harvinainen", "runollinen"];
const LAYERS: [&str; 6] = ["itämerensuomi", "saame", "mordva, mari", "permiläiset", "ugrilaiset", "samojedi"];
const DEPTHS: [&str; 6] = [
	"Itämerensuomalainen sana",
	"Suomalais-saamelainen sana",
	"Suomalais-volgalainen sana",
	"Suomalais-permiläinen sana",
	"Suomalais-ugrilainen sana",
	"Uralilainen sana, suomen vanhimpia",
];
/// CODE is how much of the key of a meaning its links have.
const CODE: usize = 4;
const CC_BY: &str = r#", Kotimaisten kielten keskus, <a href="https://creativecommons.org/licenses/by/4.0/deed.fi">CC BY 4.0</a>"#;

/// Book is all that the pages are made of.
pub struct Book {
	pub senses: Senses,
	pub ex: Examples,
	pub rhymes: Rhymes,
	pub etym: Etym,
	pub swedish: Swedish,
	pub books: Books,
	pub defs: Data,
}

/// Page is what differs from word to word, as HTML.
#[derive(Default)]
pub struct Page {
	pub description: String,
	pub word: String,
	pub path: String,
	pub main: String,
}

fn chip(s: &mut String, text: &str) {
	tag(s, "<span class=\"chip\">", text, "</span> ");
}

fn types(specs: &[Spec]) -> String {
	let grade = |s: &Spec| if s.av == 0 { String::new() } else { format!("*{}", s.av as char) };
	let types: Vec<_> = specs.iter().filter(|s| s.tn != 0).map(|s| format!("{}{}", s.tn, grade(s))).collect();
	types.join(", ")
}

/// more puts what does not fit in the first n items behind a button.
fn more<T>(s: &mut String, items: &[T], n: usize, label: &str, end: &str, f: impl Fn(&mut String, &T)) {
	if items.len() > n {
		raw(s, &["<details><summary>", label, " <span>"]);
		num(s, items.len() - n);
		raw(s, &["</span></summary>", end]);
		items[n..].iter().for_each(|x| f(s, x));
		s.push_str("</details>");
	}
}

fn quote(s: &mut String, text: &str, from: &str) {
	s.push_str("<blockquote><p>");
	bold(s, text);
	s.push_str("</p>");
	if !from.is_empty() {
		tag(s, "<cite>", from, "</cite>");
	}
	s.push_str("</blockquote>");
}

fn example(s: &mut String, x: &Ex) {
	s.push_str("<blockquote><p>");
	bold(s, &x.text);
	s.push_str("</p><cite>");
	if x.url.is_empty() {
		esc(s, &x.source)
	} else {
		source(s, &x.url, &x.source, "\">")
	}
	s.push(' ');
	if !x.original.is_empty() {
		tag(s, "<span>Alkuperäinen: ", &x.original, "</span>");
	}
	s.push_str("</cite></blockquote>");
}

fn examples(s: &mut String, items: &[&Ex]) {
	const FIRST: usize = 3;
	items.iter().take(FIRST).for_each(|x| example(s, x));
	more(s, items, FIRST, "Lisää esimerkkejä", " ", |s, x| example(s, x));
}

fn table(s: &mut String, t: &Table, caption: bool) {
	if caption && !t.title.is_empty() {
		raw(s, &["<h4>", t.title, "</h4>"]);
	}
	raw(s, &["<div class=\"infl\" role=\"region\" aria-label=\"", if t.title.is_empty() { "Taivutusmuodot" } else { t.title }, "\"><table>"]);
	if t.cols != [""] {
		s.push_str("<thead><tr><th scope=\"col\"><span class=\"sr-only\">Muoto</span></th>");
		t.cols.iter().for_each(|c| raw(s, &["<th scope=\"col\">", c, "</th>"]));
		s.push_str("</tr></thead> ");
	}
	s.push_str("<tbody>");
	for (label, cells) in &t.rows {
		raw(s, &["<tr><th scope=\"row\">", label, "</th>"]);
		cells.iter().for_each(|c| tag(s, "<td>", c, "</td>"));
		s.push_str("</tr>");
	}
	s.push_str("</tbody></table></div>");
}

fn tabs(s: &mut String, entry: usize, panels: &[Panel]) {
	let id = |s: &mut String, start: &str, i: usize| {
		s.push_str(start);
		num(s, entry);
		s.push('-');
		num(s, i);
	};
	s.push_str("<div class=\"tabs\">");
	if panels.len() > 1 {
		s.push_str("<div role=\"tablist\" aria-label=\"Taivutusmuodot\" class=\"pills\">");
		for (i, p) in panels.iter().enumerate() {
			id(s, "<button id=\"tab-", i);
			s.push_str(if i == 0 {
				"\" type=\"button\" role=\"tab\" aria-selected=\"true"
			} else {
				"\" type=\"button\" role=\"tab\" aria-selected=\"false"
			});
			id(s, "\" aria-controls=\"panel-", i);
			raw(s, &[if i == 0 { "\" tabindex=\"0\">" } else { "\" tabindex=\"-1\">" }, p.label, "</button>"]);
		}
		s.push_str("</div>");
	}
	for (i, p) in panels.iter().enumerate() {
		id(s, "<div id=\"panel-", i);
		raw(s, &["\" role=\"tabpanel\" aria-label=\"", p.label, if i == 0 { "\">" } else { "\" hidden>" }]);
		if panels.len() > 1 {
			raw(s, &["<h4 class=\"sr-only\">", p.label, "</h4>"]);
		}
		p.tables.iter().for_each(|t| table(s, t, p.tables.len() > 1));
		s.push_str("</div>");
	}
	s.push_str("</div>");
}

fn idiom(s: &mut String, i: &Idiom) {
	tag(s, "<li><p class=\"phrase\">", &i.phrase, "</p>");
	if !i.gloss.is_empty() {
		tag(s, "<p class=\"gloss\">", &i.gloss, "</p>");
	} else if !i.en.is_empty() {
		tag(s, "<p class=\"gloss\">englanniksi: <span lang=\"en\">", &i.en, "</span></p>");
	}
	i.examples.iter().for_each(|x| quote(s, &x.text, x.source.as_deref().unwrap_or("")));
	s.push_str("</li>");
}

/// sense writes a definition with its examples, whose keys it adds to shown.
fn sense(s: &mut String, x: &Sense, all: &[Ex], shown: &mut HashSet<String>) {
	if x.kind == "deriv" {
		tag(s, "<li><p>", x.tpl.as_deref().unwrap_or(""), ": ");
		link(s, x.base.as_deref().unwrap_or(""), "\">");
		s.push_str("</p></li>");
	}
	if x.kind != "def" {
		return;
	}
	let key = key(&x.text);
	s.push_str(if x.sub { "<li data-sub" } else { "<li" });
	let code = &key[..CODE];
	if !x.text.is_empty() && !shown.iter().any(|k| k.starts_with(code)) {
		raw(s, &[" id=\"m-", code, "\""]);
	}
	s.push_str("><p>");
	x.register.iter().for_each(|r| chip(s, r));
	if x.figurative {
		s.push_str("<span class=\"chip\">kuvaannollinen ");
		if let Some(n) = &x.note {
			tag(s, ": ", n, "");
		}
		s.push_str("</span> ");
	}
	x.scope.iter().chain(&x.domain).for_each(|r| chip(s, r));
	tag(s, "<span itemprop=\"description\">", &x.text, "</span></p>");
	x.examples.iter().for_each(|x| quote(s, &x.text, &x.source));
	examples(s, &all.iter().filter(|x| x.sense == key).collect::<Vec<_>>());
	shown.insert(key);
	s.push_str("</li>");
}

fn wikt(s: &mut String, x: &Wikt, all: &[Ex], shown: &mut HashSet<String>) {
	const FIRST: usize = 8;
	s.push_str("<ol>");
	x.senses.iter().for_each(|x| sense(s, x, all, shown));
	s.push_str("</ol>");
	if !x.idioms.is_empty() {
		s.push_str("<h3>Sanontoja</h3><ul class=\"idioms\">");
		x.idioms.iter().take(FIRST).for_each(|i| idiom(s, i));
		s.push_str("</ul>");
		if x.idioms.len() > FIRST {
			more(s, &x.idioms, FIRST, "Lisää sanontoja", "<ul class=\"idioms\">", idiom);
			s.truncate(s.len() - "</details>".len());
			s.push_str("</ul></details> ");
		}
	}
	if !x.quotes.is_empty() {
		s.push_str("<h3>Lainauksia</h3>");
		x.quotes.iter().for_each(|q| quote(s, &q.text, q.source.as_deref().unwrap_or("")));
	}
	if !x.related.is_empty() {
		s.push_str("<h3>Samaan aihepiiriin</h3><dl class=\"words\">");
		for (kind, words) in &x.related {
			tag(s, "<div><dt>", kind, "</dt><dd>");
			words.iter().for_each(|w| link_to(s, w));
			s.push_str("</dd></div>");
		}
		s.push_str("</dl>");
	}
	s.push_str("<p class=\"source\">Lähde: <a href=\"");
	let old = match x.source.as_deref() {
		Some("sms") => Some("https://kaino.kotus.fi/sms/\">Suomen murteiden sanakirja</a>: "),
		Some("vks") => Some("https://kaino.kotus.fi/vks/\">Vanhan kirjasuomen sanakirja</a>: "),
		_ => None,
	};
	if let Some(book) = old {
		tag(s, book, &x.word, CC_BY);
		s.push_str(" (lyhennetty)</p>");
		return;
	}
	s.push_str("https://fi.wiktionary.org/wiki/");
	path(s, &x.word);
	tag(s, "\">Wikisanakirja: ", &x.word, "</a> (<a href=\"https://fi.wiktionary.org/w/index.php?title=");
	path(s, &x.word);
	s.push_str("&amp;action=history\">tekijät</a>), <a href=\"https://creativecommons.org/licenses/by-sa/4.0/deed.fi\">CC BY-SA 4.0</a></p>");
}

fn link_to(s: &mut String, word: &str) {
	link(s, word, "\">");
	s.push(' ');
}

fn spans(s: &mut String, v: &[Span]) {
	for x in v {
		match &*x.k {
			"lang" => {
				tag(s, "<span class=\"lang\" title=\"", &x.title, "\">");
				tag(s, "", &x.t, "</span>");
			}
			"word" => tag(s, "<i>", &x.t, "</i>"),
			"sv" => tag(s, "<b lang=\"sv\">", &x.t, "</b>"),
			_ if !x.title.is_empty() => {
				tag(s, "<abbr title=\"", &x.title, "\">");
				tag(s, "", &x.t, "</abbr>");
			}
			"gloss" => tag(s, "’", &x.t, "’"),
			_ => esc(s, &x.t),
		}
	}
}

fn cognate(s: &mut String, c: &Cognate) {
	tag(s, "<span class=\"cog\"><span class=\"lang\" title=\"", &c.full, "\">");
	tag(s, "", &c.lang, if c.doubt { "?</span> " } else { "</span> " });
	for (i, w) in c.words.iter().enumerate() {
		tag(s, if i > 0 { ", <i>" } else { "<i>" }, &w.w, "</i>");
		if !w.g.is_empty() {
			tag(s, " <span class=\"g\">’", &w.g, "’</span>");
		}
	}
	s.push_str("</span>");
}

fn cognates(s: &mut String, v: &[Cognate]) {
	let first = if v.len() > 8 { 6 } else { v.len() };
	s.push_str("<span class=\"row\">");
	v[..first].iter().for_each(|c| cognate(s, c));
	s.push_str("</span> ");
	if v.len() > first {
		more(s, v, first, "Lisää", " <span class=\"row\">", cognate);
		s.truncate(s.len() - "</details>".len());
		s.push_str("</span></details>");
	}
}

fn fact(s: &mut String, name: &str, f: impl FnOnce(&mut String)) {
	raw(s, &["<div><dt>", name, "</dt><dd>"]);
	f(s);
	s.push_str("</dd></div>");
}

fn headword(s: &mut String, o: &Origin, many: bool) {
	if o.via.is_empty() {
		esc(s, &o.article.head);
	} else {
		s.push_str("<span class=\"via\">sanasta</span> ");
		link(s, &o.via, "\">");
	}
	if o.article.hom > 0 && many {
		s.push_str("<sup>");
		num(s, o.article.hom);
		s.push_str("</sup>");
	}
}

fn chain(s: &mut String, a: &Article) {
	s.push_str("<div><dt>Lähtökohta</dt><dd class=\"row chain\">");
	for c in &a.chain {
		cognate(s, c);
		s.push_str("<span class=\"arrow\" aria-label=\"josta\">→</span> ");
	}
	tag(s, "<span class=\"cog\"><span class=\"lang\">suomi</span> <i>", &a.head, "</i></span></dd></div>");
}

fn derived(s: &mut String, a: &Article, lemma: &str) {
	s.push_str("<div><dt>Johdokset</dt><dd class=\"row\">");
	for d in &a.derived {
		s.push_str("<span class=\"cog\">");
		if d.word == lemma {
			tag(s, "<b>", &d.word, "</b> ")
		} else {
			link_to(s, &d.word)
		}
		if !d.first.is_empty() {
			s.push_str("<span class=\"g\">");
			spans(s, &d.first);
			s.push_str("</span> ");
		} else if !d.since.is_empty() {
			tag(s, "<span class=\"g\">", &d.since, "</span> ");
		}
		if !d.note.is_empty() {
			s.push_str("<span class=\"g\">");
			spans(s, &d.note);
			s.push_str("</span>");
		}
		s.push_str("</span>");
	}
	s.push_str("</dd></div>");
}

fn origin(s: &mut String, o: &Origin, many: bool, lemma: &str) {
	let a = &o.article;
	s.push_str("<div class=\"origin\">");
	if many || !o.via.is_empty() {
		s.push_str("<h3>");
		headword(s, o, many);
		if o.via.is_empty() && !o.gloss.is_empty() {
			tag(s, "<small>", &o.gloss, "</small>");
		}
		s.push_str("</h3>");
	}
	let slang = a.book == "SSES";
	if !a.kind.is_empty() || slang {
		s.push_str("<p>");
		if !a.kind.is_empty() {
			tag(s, "<span class=\"chip\">", &a.kind, if a.doubt { "?</span> " } else { "</span> " });
		}
		s.push_str(if slang { "<span class=\"chip\">slangi</span></p>" } else { "</p>" });
	}
	s.push_str("<dl>");
	if let Ok(depth) = usize::try_from(a.depth) {
		fact(s, "Sukukielissä", |s| {
			s.push_str("<span class=\"layers\" aria-hidden=\"true\">");
			for (i, l) in LAYERS.iter().enumerate() {
				raw(s, &[if i <= depth { "<span class=\"on\">" } else { "<span class=\"\">" }, l, "</span>"]);
			}
			raw(s, &["</span> <span class=\"caption\">", DEPTHS[depth], if a.doubt { ", epävarma</span>" } else { "</span>" }]);
		});
	}
	if !a.chain.is_empty() {
		chain(s, a);
	}
	if !a.first.is_empty() {
		fact(s, "Varhaisin tieto", |s| spans(s, &a.first));
	} else if !a.since.is_empty() {
		fact(s, "Käytössä", |s| esc(s, &a.since));
	}
	if !a.spread.is_empty() {
		fact(s, "Murteissa", |s| spans(s, &a.spread));
	}
	if !a.derived.is_empty() {
		derived(s, a, lemma);
	}
	for (name, v) in [("Lähisukukielet", &a.near), ("Kaukaisemmat sukukielet", &a.far)] {
		if !v.is_empty() {
			fact(s, name, |s| cognates(s, v));
		}
	}
	s.push_str("</dl>");
	for p in &a.story {
		s.push_str("<p class=\"story\">");
		spans(s, p);
		s.push_str("</p>");
	}
	for n in &a.notes {
		tag(s, "<p class=\"story\"><span class=\"chip\">uudempi tieto", if n.source.is_empty() { "" } else { ", " }, "");
		tag(s, "", &n.source, "</span>  ");
		spans(s, &n.text);
		s.push_str("</p>");
	}
	s.push_str("<p class=\"source\">Lähde: ");
	source(s, &a.url, &["Suomen etymologinen sanakirja: ", &a.head].concat(), "\">");
	if !a.credit.is_empty() {
		tag(s, " (", &a.credit, ")");
	}
	raw(s, &[CC_BY, " (muotoiltu)</p></div>"]);
}

fn pair(s: &mut String, x: &swedish::Pair) {
	s.push_str("<li><p class=\"phrase\">");
	spans(s, &x.fi);
	s.push_str("</p><p>");
	spans(s, &x.sv);
	s.push_str("</p></li>");
}

fn swedish(s: &mut String, a: &swedish::Article) {
	const FIRST: usize = 3;
	s.push_str("<div class=\"origin swedish\">");
	if !a.senses.is_empty() {
		s.push_str("<ol>");
	}
	for x in &a.senses {
		s.push_str("<li>");
		if !x.text.is_empty() {
			s.push_str("<p>");
			spans(s, &x.text);
			s.push_str("</p>");
		}
		if !x.examples.is_empty() {
			s.push_str("<ul class=\"idioms\">");
			x.examples.iter().take(FIRST).for_each(|x| pair(s, x));
			s.push_str("</ul>");
		}
		if x.examples.len() > FIRST {
			more(s, &x.examples, FIRST, "Lisää esimerkkejä", "<ul class=\"idioms\">", pair);
			s.truncate(s.len() - "</details>".len());
			s.push_str("</ul></details>");
		}
		s.push_str("</li>");
	}
	if !a.senses.is_empty() {
		s.push_str("</ol>");
	}
	if !a.see.is_empty() {
		s.push_str(if a.senses.is_empty() { "<p>Katso " } else { "<p>Katso myös " });
		a.see.iter().for_each(|w| link_to(s, w));
		s.push_str("</p>");
	}
	s.push_str("<p class=\"source\">Lähde: ");
	let url = ["https://kaino.kotus.fi/suomi-ruotsi/?p=article&suru_id=", &a.id].concat();
	source(s, &url, &["Suomi–ruotsi-suursanakirja: ", &a.words.join(", ")].concat(), "\">");
	raw(s, &[CC_BY, " (muotoiltu)</p></div>"]);
}

fn step(s: &mut String, x: &Step) {
	tag(s, "<li><p class=\"when\">", &x.when, "</p><div>");
	match &x.what {
		What::Root(Ok(depth)) => raw(s, &["<p>", DEPTHS[*depth], "</p>"]),
		What::Root(Err(from)) => {
			s.push_str("<p>Lainattu: ");
			cognate(s, from);
			s.push_str("</p>");
		}
		What::First(by, gloss) => {
			s.push_str("<p>Varhaisin tieto");
			if !gloss.is_empty() {
				tag(s, " <span class=\"g\">’", gloss, "’</span>");
			}
			let year = x.year.to_string();
			let by: Vec<_> = by
				.iter()
				.map(|b| Span { t: b.t.replace(&year, "").trim_matches([' ', '.']).into(), ..b.clone() })
				.filter(|b| !b.t.is_empty())
				.collect();
			if !by.is_empty() {
				s.push_str(": ");
				spans(s, &by);
			}
			s.push_str("</p>");
		}
		What::Quote { text, source: from, url } => {
			s.push_str("<p>");
			bold(s, text);
			s.push_str("</p><cite>");
			if url.is_empty() {
				esc(s, from)
			} else {
				source(s, url, from, "\">")
			}
			s.push_str("</cite>");
		}
		What::Made(words) => {
			s.push_str("<p class=\"row\">");
			for x in words {
				s.push_str("<span>");
				link(s, &x.word, "\">");
				if words.len() > 1 {
					s.push_str(" <span class=\"g\">");
					num(s, x.year as usize);
					s.push_str("</span>");
				}
				s.push_str("</span> ");
			}
			s.push_str(if words.len() > 1 { "</p><cite>Siitä syntyneitä sanoja</cite>" } else { "</p><cite>Siitä syntynyt sana</cite>" });
		}
	}
	s.push_str("</div></li>");
}

fn timeline(s: &mut String, steps: &[Step]) {
	if !steps.is_empty() {
		s.push_str("<section id=\"aikajana\"><h2>Aikajana</h2><ol class=\"timeline\">");
		steps.iter().for_each(|x| step(s, x));
		s.push_str("</ol></section>");
	}
}

fn rhymes(s: &mut String, groups: &[Group]) {
	const FIRST: usize = 24;
	if groups.is_empty() {
		return;
	}
	s.push_str("<section id=\"riimit\"><h2>Riimit</h2><dl class=\"words\">");
	for g in groups {
		s.push_str("<div><dt>");
		num(s, g.syllables);
		s.push_str(if g.syllables == 1 { " tavu</dt><dd>" } else { " tavua</dt><dd>" });
		g.words.iter().take(FIRST).for_each(|w| link_to(s, w));
		more(s, &g.words, FIRST, "Lisää riimejä", "", |s, w| link_to(s, w));
		s.push_str("</dd></div>");
	}
	s.push_str("</dl></section>");
}

/// found_in tells which dictionary a word is from, unless the word list.
fn found_in(r: &Rec) -> Option<(&'static str, &'static str)> {
	match r.source {
		KOTUS => None,
		WIKT => Some(("https://en.wiktionary.org", "englanninkielisestä Wikisanakirjasta")),
		2 => Some(("https://kaino.kotus.fi/vks/", "Vanhan kirjasuomen sanakirjasta")),
		_ => Some(("https://kaino.kotus.fi/sms/", "Suomen murteiden sanakirjasta")),
	}
}

fn heading(s: &mut String, r: &Rec) {
	let pos = pos_names(r.pos);
	raw(s, &["<section><h2>", if pos.is_empty() { "sana" } else { &pos }, " "]);
	let types = types(&r.specs);
	if !types.is_empty() {
		raw(s, &["<small>taivutus ", &types, "</small>"]);
	}
	s.push_str("</h2>");
	let from = found_in(r);
	if r.labels != 0 || from.is_some() {
		s.push_str("<p>");
		LABELS.iter().enumerate().filter(|(i, _)| r.labels >> i & 1 == 1).for_each(|x| chip(s, x.1));
		if let Some((url, name)) = from {
			raw(s, &["<span class=\"chip\">hakusana <a href=\"", url, "\">", name, "</a></span>"]);
		}
		s.push_str("</p>");
	}
}

impl Book {
	/// page is none for a prefix, which can't be looked up.
	pub fn page(&self, ix: &Index, lemma: &str) -> Option<Page> {
		let ids = ix.by_lemma(lemma);
		let lemma = ix.rec(*ids.first()?)?.lemma;
		let entries: Vec<_> = ids.iter().map(|&id| (ix.rec(id).unwrap(), &self.senses[id as usize])).collect();
		let mut p = Page::default();
		esc(&mut p.word, lemma);
		word(&mut p.path, lemma);
		let def = entries.iter().find_map(|e| crate::senses::first(e.1));
		tag(&mut p.description, "", lemma, ": ");
		esc(&mut p.description, &def.map_or("merkitys, taivutus, esimerkit ja riimit".into(), |d| short(&d.text, 140)));

		let all = self.ex.of(lemma);
		let parts: Vec<_> = ids.iter().map(|&id| ix.parts_of_entry(id)).collect();
		let origins = self.origins(lemma, parts.iter().find(|p| p.len() > 1).map(|p| p[p.len() - 1].lemma));
		let ws: Vec<_> = entries.iter().flat_map(|e| e.1).collect();
		let steps = steps(&self.books, lemma, &origins, &ws, all);

		let s = &mut p.main;
		tag(
			s,
			"<article class=\"word\"><header class=\"top\"><div class=\"title\"><h1>",
			lemma,
			"</h1><button type=\"button\" class=\"star\" data-save=\"",
		);
		tag(s, "", lemma, "\" aria-pressed=\"false\" aria-label=\"Tallenna ");
		tag(s, "", lemma, "\" title=\"Tallenna\" hidden>");
		raw(s, &[STAR, "</button></div><p class=\"meta\">"]);
		let syllables = syllables::of(ix, ids[0]);
		if let Some((v, _)) = syllables.as_ref().filter(|x| x.0.len() > 1) {
			let text = v.join("·").replace("-·", "-").replace(" ·", " ");
			tag(s, "<span><span class=\"sr-only\">Tavutus: </span>", &text, "</span>");
		}
		s.push_str("<a href=\"/esimerkit?q=");
		path(s, lemma);
		s.push_str("\">Kaikki esimerkit</a>");
		if !steps.is_empty() {
			s.push_str("<a href=\"#aikajana\">Aikajana</a>");
		}
		s.push_str("</p></header>");

		let shown_parts = parts.iter().find(|p| !p.is_empty()).filter(|_| entries.iter().all(|e| e.1.is_empty()));
		if let Some(parts) = shown_parts {
			compound(s, ix, &Defs(self.defs), parts);
		}
		let mut shown = HashSet::new();
		for (i, (r, ws)) in entries.iter().enumerate() {
			heading(s, r);
			if ws.is_empty() && shown_parts.is_none() {
				s.push_str("<p>Ei vielä määritelmää.</p>");
			}
			ws.iter().for_each(|w| wikt(s, w, all, &mut shown));
			if i == entries.len() - 1 {
				let rest: Vec<_> = all.iter().filter(|x| !shown.contains(&*x.sense)).collect();
				if !rest.is_empty() {
					s.push_str("<h3>Muita esimerkkejä</h3>");
					examples(s, &rest);
				}
			}
			s.push_str("<h3>Taivutus</h3>");
			let panels = panels(&ix.tables, r);
			if panels.is_empty() {
				s.push_str("<p>Taivutustaulukkoa ei ole vielä.</p>")
			} else {
				tabs(s, i, &panels)
			}
			s.push_str("</section>");
		}
		let articles = self.swedish.of(lemma);
		if !articles.is_empty() {
			s.push_str("<section id=\"ruotsi\"><h2>Ruotsiksi</h2>");
			articles.iter().for_each(|a| swedish(s, a));
			s.push_str("</section>");
		}
		timeline(s, &steps);
		if !origins.is_empty() {
			s.push_str("<section id=\"alkupera\"><h2>Alkuperä</h2>");
			origins.iter().for_each(|o| origin(s, o, origins.len() > 1, lemma));
			s.push_str("</section>");
		}
		if let Some(x) = &syllables {
			rhymes(s, &self.rhymes.of(x));
		}
		s.push_str("</article>");
		Some(p)
	}

	/// origins are those of the word, or else of the last part of a compound.
	fn origins(&self, lemma: &str, last: Option<&str>) -> Vec<Origin> {
		let mut out = self.etym.of(lemma);
		if let (true, Some(last)) = (out.is_empty(), last) {
			out = self.etym.of(last);
			out.iter_mut().filter(|o| o.via.is_empty()).for_each(|o| o.via = last.to_string());
		}
		out
	}
}
