//! The live engine of aaropus: it answers the queries that the site's pages,
//! which are made ahead, can't. cloudflare/engine/index.js runs it.

mod alloc;
mod ask;
mod blob;
mod browse;
mod corpus;
mod data;
mod dict;
mod fst;
mod funny;
mod lines;
mod morph;
mod out;
mod pages;
mod read;
mod scene;
mod spell;
mod tell;
mod text;
mod thesaurus;
mod words;

use std::cell::{OnceCell, RefCell};

use blob::{Blob, Got, Pager};
use data::Data;
use out::{field, json, list, num, raw};

#[global_allocator]
static HEAP: alloc::Alloc = alloc::Alloc::new();

pub struct App {
	version: String,
	ix: dict::Index,
	defs: words::Defs,
	words: words::Words,
	pages: pages::Pages,
	ex: corpus::Examples,
	browse: browse::Browse,
	lines: lines::Lines,
	pager: &'static Pager,
}

/// The files of the engine, as engineFiles in internal/web/engine.go.
const FILES: usize = 9;
/// The files read in blocks, as in index.js.
const PAGED: [&str; 2] = ["examples.bin", "browse.bin"];

#[derive(Default)]
struct State {
	app: OnceCell<App>,
	/// io holds what the host wrote, and then the answer.
	io: RefCell<Vec<u8>>,
	files: RefCell<[&'static [u8]; FILES]>,
}

thread_local! {
	static STATE: State = State::default();
}

/// input makes room for n bytes from the host.
#[unsafe(no_mangle)]
extern "C" fn input(n: usize) -> *mut u8 {
	STATE.with(|s| {
		let mut io = s.io.borrow_mut();
		*io = vec![0; n];
		io.as_mut_ptr()
	})
}

/// file makes room for file i.
#[unsafe(no_mangle)]
extern "C" fn file(i: usize, size: usize) -> *const u8 {
	let b = HEAP.keep(size);
	let at = b.as_mut_ptr();
	STATE.with(|s| s.files.borrow_mut()[i] = b);
	at
}

/// start reads the files. The input is the version, and the sizes are those of
/// the paged files.
#[unsafe(no_mangle)]
extern "C" fn start(examples: usize, browse: usize) {
	STATE.with(|s| {
		let f = *s.files.borrow();
		let pager: &'static Pager = Box::leak(Box::default());
		let ix = dict::Index::new(Data(f[0]), Data(f[1]), fst::Fst::new(f[2]), fst::Fst::new(f[3]));
		let app = App {
			version: String::from_utf8_lossy(&s.io.take()).into_owned(),
			words: words::Words::new(Data(f[5]), ix.n),
			ix,
			defs: words::Defs(Data(f[4])),
			pages: pages::Pages::new(Data(f[6])),
			ex: corpus::Examples::new(Blob { hot: f[7], size: examples, file: 0, pager }),
			browse: browse::Browse::new(Blob { hot: f[8], size: browse, file: 1, pager }),
			lines: lines::Lines::new(),
			pager,
		};
		_ = s.app.set(app);
	});
}

/// handle answers the request in the input: a line with the method and the
/// address, then the body. The answer is a status, the lengths of what
/// follows, the headers and the body. When blocks are missing the status is 0
/// and the headers are the names of the blocks.
#[unsafe(no_mangle)]
extern "C" fn handle() -> *const u8 {
	STATE.with(|s| {
		let ask = String::from_utf8_lossy(&s.io.take()).into_owned();
		let app = s.app.get().unwrap();
		let a = app.answer(&ask).unwrap_or_else(|_| {
			let mut head = String::new();
			for b in app.pager.missing() {
				raw(&mut head, &[PAGED[b.file as usize], "/"]);
				num(&mut head, b.n as usize);
				head.push('\n');
			}
			Answer { status: 0, head, body: String::new() }
		});
		let mut io = Vec::with_capacity(12 + a.head.len() + a.body.len());
		for n in [a.status, a.head.len(), a.body.len()] {
			io.extend((n as u32).to_le_bytes());
		}
		io.extend(a.head.as_bytes());
		io.extend(a.body.as_bytes());
		s.io.replace(io);
		s.io.borrow().as_ptr()
	})
}

struct Answer {
	status: usize,
	head: String,
	body: String,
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
	fn answer(&self, ask: &str) -> Got<Answer> {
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
			"/api/marks" | "/api/read" | "/api/spell" => &["text"],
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
			"/api/read" => s = self.read(&q.text),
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
