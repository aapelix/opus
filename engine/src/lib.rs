//! The live engine of aaropus: it answers the queries that the site's pages,
//! which are made ahead, can't. cloudflare/engine/index.js runs it.

#[cfg(target_arch = "wasm32")]
mod alloc;
mod ask;
pub mod blob;
pub mod browse;
pub mod corpus;
pub mod data;
pub mod dict;
mod explain;
pub mod fst;
mod funny;
mod lines;
pub mod morph;
pub mod out;
pub mod pages;
pub mod random;
mod scene;
mod spell;
mod tell;
pub mod text;
mod thesaurus;
#[cfg(target_arch = "wasm32")]
mod wasm;
pub mod words;

use blob::{Blob, Got, Pager};
use data::Data;
use out::{field, json, list, num, raw};

/// App is the live engine.
pub struct App {
	version: String,
	ix: dict::Index,
	defs: words::Defs,
	words: words::Words,
	pages: pages::Pages,
	ex: corpus::Examples,
	browse: browse::Browse,
	lines: lines::Lines,
	random: random::Random,
	pub pager: &'static Pager,
}

/// The files that make an App. A .hot file is the start of a .bin file, whose
/// rest is read in blocks.
pub const FILES: [&str; 10] =
	["entries.bin", "postings.bin", "forms.fst", "lemmas.fst", "first.bin", "words.bin", "pages.bin", "examples.hot", "browse.hot", "random.bin"];
/// The files read in blocks, as in cloudflare/engine/wasm.js.
pub const PAGED: [&str; 2] = ["examples.bin", "browse.bin"];

impl App {
	/// new takes FILES and the sizes of PAGED.
	pub fn new(version: String, f: [&'static [u8]; 10], sizes: [usize; 2]) -> App {
		let pager: &'static Pager = Box::leak(Box::default());
		let ix = dict::Index::new(Data(f[0]), Data(f[1]), fst::Fst::new(f[2]), fst::Fst::new(f[3]));
		App {
			version,
			words: words::Words::new(Data(f[5]), ix.n),
			ix,
			defs: words::Defs(Data(f[4])),
			pages: pages::Pages::new(Data(f[6])),
			ex: corpus::Examples::new(Blob { hot: f[7], size: sizes[0], file: 0, pager }),
			browse: browse::Browse::new(Blob { hot: f[8], size: sizes[1], file: 1, pager }),
			lines: lines::Lines::new(),
			random: random::Random::new(Data(f[9])),
			pager,
		}
	}
}

/// Answer holds a status, headers in lines and a body.
pub struct Answer {
	pub status: usize,
	pub head: String,
	pub body: String,
}

const HTML: &str = "Content-Type: text/html; charset=utf-8\n";
const JSON: &str = "Content-Type: application/json\n";
const PLAIN: &str = "Content-Type: text/plain; charset=utf-8\n";
const PRIVATE: &str = "Cache-Control: no-store\n";
const EDGE: &str = "Cloudflare-CDN-Cache-Control: public, max-age=86400, stale-while-revalidate=604800\n";
const MINUTES: &str = "Cache-Control: public, max-age=300\n";
const HOUR: &str = "Cache-Control: public, max-age=3600\n";

const LONGEST_BODY: usize = 1 << 20;
const LONGEST_TEXT: usize = 10_000;

fn answer(status: usize, head: &[&str], body: String) -> Answer {
	Answer { status, head: ["X-Content-Type-Options: nosniff\n", &head.concat()].concat(), body }
}

impl App {
	/// answer takes a line with the method and address of a request, then its
	/// body.
	pub fn answer(&self, ask: &str) -> Got<Answer> {
		let (line, body) = ask.split_once('\n').unwrap_or((ask, ""));
		let (method, url) = line.split_once(' ').unwrap_or((line, ""));
		let (path, query) = url.split_once('?').unwrap_or((url, ""));
		if method == "POST" {
			return self.post(path, body);
		}
		let param = |name| ask::param(query, name);
		let page = |body| {
			let tag = ["ETag: W/\"", &self.version, "\"\n"].concat();
			answer(200, &[HTML, MINUTES, EDGE, &tag], body)
		};
		Ok(match path {
			"/s" => match self.search(&param("q")) {
				Ok(body) => page(body),
				Err(to) => {
					let body = ["<a href=\"", &to, "\">Found</a>.\n\n"].concat();
					answer(302, &[HTML, MINUTES, EDGE, "Location: ", &to, "\n"], body)
				}
			},
			"/esimerkit" => page(self.browse(&param("q"), &param("lahde"), &param("jarj"), &param("sivu"))?),
			"/api/sanoja" => {
				let words = self.random_words(&param("luokka"), !param("harvinaisia").is_empty(), param("n").parse().unwrap_or(5), seed(query));
				let mut s = String::new();
				list(&mut s, words, |s, d| {
					field(s, "{\"word\"", &d.word);
					let def = d.id.and_then(|_| self.defs.of(&self.ix, &d.word)).map_or("", |d| d.text);
					field(s, ",\"def\"", def);
					raw(s, &[",\"page\":", if d.id.is_some() { "true}" } else { "false}" }]);
				});
				answer(200, &[JSON, PRIVATE], s)
			}
			"/api/lause" => {
				let mut s = String::new();
				list(&mut s, self.random_sentence(&param("pituus"), seed(query)), |s, p| {
					field(s, "{\"text\"", &p.text);
					field(s, ",\"lemma\"", p.lemma);
					s.push('}');
				});
				answer(200, &[JSON, PRIVATE], s)
			}
			"/api/suggest" => answer(200, &[HTML, HOUR, EDGE], self.suggestions(&param("q"))),
			_ => match form(path) {
				Some((lemma, form)) => answer(200, &[HTML, HOUR, EDGE], self.searched(&lemma, &form)),
				None => self.missing(),
			},
		})
	}

	fn missing(&self) -> Answer {
		answer(404, &[HTML, "Cache-Control: public, max-age=60\n"], self.pages.missing.to_string())
	}

	fn post(&self, path: &str, body: &str) -> Got<Answer> {
		let fields: &[&str] = match path {
			"/api/marks" | "/api/spell" => &["text"],
			"/api/funny" => &["text", "seed", "seen", "amount", "tone", "rude"],
			"/api/alternatives" => &["sentence", "word"],
			_ => return Ok(self.missing()),
		};
		let (q, ok) = ask::asked(body, fields);
		if body.len() > LONGEST_BODY || [&q.text, &q.sentence, &q.word].iter().any(|t| text::runes(t) > LONGEST_TEXT) {
			return Ok(answer(413, &[PLAIN, PRIVATE], "too large\n".into()));
		}
		if !ok {
			return Ok(answer(400, &[PLAIN, PRIVATE], "bad request\n".into()));
		}
		let mut s = String::new();
		match path {
			"/api/marks" => list(&mut s, self.marks(&q.text), |s, m| {
				span(s, m.start, m.end);
				for (name, yes) in [(",\"synonyms\":", m.synonyms), (",\"idioms\":", m.sayings)] {
					raw(s, &[name, if yes { "true" } else { "false" }]);
				}
				s.push('}');
			}),
			"/api/spell" => list(&mut s, spell::check(self, &q.text), |s, i| {
				span(s, i.start, i.end);
				field(s, ",\"kind\"", i.kind);
				s.push_str(",\"fixes\":");
				list(s, &i.fixes, |s, f| json(s, f));
				s.push('}');
			}),
			"/api/funny" => {
				let (pieces, told) = tell::tell(self, &q);
				s.push_str("{\"pieces\":");
				list(&mut s, &pieces, |s, p| {
					field(s, "{\"text\"", &p.text);
					s.push_str(",\"options\":");
					list(s, &p.options, |s, o| json(s, o));
					s.push_str(",\"at\":");
					num(s, p.at);
					s.push('}');
				});
				s.push_str(",\"told\":");
				list(&mut s, told, |s, n| num(s, n as usize));
				s.push('}');
			}
			_ => return Ok(answer(200, &[HTML, PRIVATE], pages::alternatives(&q.word, &self.suggest(&q.sentence, &q.word)?))),
		}
		Ok(answer(200, &[JSON, PRIVATE], s))
	}
}

/// seed reads the number that decides what is drawn.
fn seed(query: &str) -> u64 {
	ask::param(query, "siemen").parse().unwrap_or(0)
}

/// span starts an object with where something is in a text.
fn span(s: &mut String, start: usize, end: usize) {
	s.push_str("{\"start\":");
	num(s, start);
	s.push_str(",\"end\":");
	num(s, end);
}

/// form reads the lemma and form from an address like /api/form/kissa/kissan.
fn form(path: &str) -> Option<(String, String)> {
	let (lemma, form) = path.strip_prefix("/api/form/")?.split_once('/')?;
	if lemma.is_empty() || form.is_empty() || form.contains('/') {
		return None;
	}
	Some((ask::decode(lemma, false)?, ask::decode(form, false)?))
}
