//! Exports what the workers read: the site's pages and files, and the
//! engine's data.

use std::collections::{BTreeMap, HashSet};
use std::fmt::Write;
use std::fs;
use std::hash::Hasher;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use engine::blob::BLOCK;
use engine::dict::{Index, KOTUS};
use engine::out::{esc, spaced, word};
use engine::text::norm;
use engine::{App, FILES, PAGED};
use flate2::{Compress, Compression, FlushCompress, Status};
use serde::Serialize;

use crate::etym::Etym;
use crate::examples::Examples;
use crate::files::{Dict, Digest, Res, digest, each, read};
use crate::page::Book;
use crate::rhymes::Rhymes;
use crate::stats::{Modern, Stats, lists, modern};
use crate::swedish::Swedish;
use crate::timeline::Books;
use crate::{browse, game, numbers, random, senses, words};

const HERE: &str = env!("CARGO_MANIFEST_DIR");
const PACKS: usize = 16_384;
const PER_SITEMAP: usize = 50_000;
/// PART is the most the engine loads of a file at once.
const PART: usize = 1 << 20;
/// HOST is where the site is, for what must have a whole address.
const HOST: &str = "https://s.aapelix.dev";
const HEADERS: &str = "/a/*
  Cache-Control: public, max-age=31536000, immutable
/logo.png
  Cache-Control: public, max-age=86400
";

/// BUNDLES are the styles and scripts, each joined from files in web/.
const BUNDLES: [(&str, &[&str]); 25] = [
	("site.css", &["site"]),
	("site.js", &["base", "toggle", "streak", "mine", "track"]),
	("home.js", &["toggle", "streak", "track"]),
	("account.css", &["account"]),
	("browse.css", &["browse"]),
	("funny.css", &["write", "funny"]),
	("funny.js", &["write", "funny"]),
	("manual.css", &["write", "manual"]),
	("manual.js", &["write", "manual"]),
	("translate.css", &["write", "translate"]),
	("translate.js", &["write", "ai", "translate"]),
	("spell.css", &["write", "manual", "spell"]),
	("spell.js", &["write", "spell"]),
	("speller.js", &["speller"]),
	("game.css", &["game"]),
	("game.js", &["game"]),
	("omat.css", &["omat"]),
	("omat.js", &["omat"]),
	("random.css", &["write", "words", "random"]),
	("random.js", &["random"]),
	("word.js", &["word", "link"]),
	("words.css", &["words"]),
	("words.js", &["words"]),
	("stats.css", &["write", "stats"]),
	("stats.js", &["write", "stats"]),
];

/// Out is a folder to write, and the digests of its files.
struct Out {
	dir: PathBuf,
	sums: Mutex<BTreeMap<String, String>>,
	size: Mutex<usize>,
}

impl Out {
	fn new(dir: PathBuf) -> Out {
		Out { dir, sums: Default::default(), size: Default::default() }
	}

	fn write(&self, name: &str, b: &[u8]) -> Res<()> {
		let path = self.dir.join(name);
		fs::create_dir_all(path.parent().unwrap())?;
		fs::write(path, b)?;
		self.sums.lock().unwrap().insert(name.to_string(), format!("{:016x}", digest(b)));
		*self.size.lock().unwrap() += b.len();
		Ok(())
	}

	/// manifest lists the files that a durable object keeps, and gives the
	/// digest of the list.
	fn manifest(&self, root: &str) -> Res<String> {
		let sums = self.sums.lock().unwrap().clone();
		let kept = |name: &str| !name.contains("sitemap") && !name.ends_with("robots.txt");
		let all: BTreeMap<_, _> = sums.iter().filter_map(|(k, v)| Some((k.strip_prefix(root).filter(|n| kept(n))?, v))).collect();
		let b = serde_json::to_vec(&all)?;
		self.write(&format!("{root}manifest"), &b)?;
		println!("{}: {} files, {} MB", self.dir.display(), sums.len() + 1, *self.size.lock().unwrap() >> 20);
		Ok(format!("{:016x}", digest(&b)))
	}
}

/// Asset is a file served under its hash, so that browsers keep it for good.
struct Asset {
	name: String,
	path: String,
	body: Vec<u8>,
}

fn asset(name: String, body: Vec<u8>) -> Asset {
	let mut crc = flate2::Crc::new();
	crc.update(&body);
	Asset { path: format!("/a/{:08x}/{name}", crc.sum()), name, body }
}

fn assets() -> Res<Vec<Asset>> {
	let web = Path::new(HERE).join("web");
	let mut out = Vec::new();
	for dir in ["img", "font"] {
		for f in fs::read_dir(web.join(dir))? {
			let f = f?;
			out.push(asset(f.file_name().into_string().unwrap(), fs::read(f.path())?));
		}
	}
	let font = out.iter().find(|a| a.name.ends_with(".woff2")).map(|a| (a.name.clone(), a.path.clone())).unwrap();
	for (name, parts) in BUNDLES {
		let kind = name.rsplit('.').next().unwrap();
		let mut body = String::new();
		for part in parts {
			body += &fs::read_to_string(web.join(kind).join(format!("{part}.{kind}")))?;
		}
		out.push(asset(name.to_string(), body.replace(&font.0, &font.1).into_bytes()));
	}
	Ok(out)
}

/// Meta is what a page says of itself.
#[derive(Clone, Default)]
struct Meta {
	title: String,
	description: String,
	path: String,
	/// asks is the query of its address, which the canonical one is without.
	asks: String,
	css: String,
	js: String,
	noindex: bool,
	home: bool,
	query: String,
	focus: bool,
}

/// Pages writes whole pages from the templates in pages/.
struct Pages {
	assets: Vec<Asset>,
	base: String,
	bar: String,
	foot: String,
}

/// template reads a template, whose lines are joined without what indents them.
fn template(name: &str) -> Res<String> {
	Ok(joined(&fs::read_to_string(Path::new(HERE).join("pages").join(format!("{name}.html")))?))
}

fn joined(s: &str) -> String {
	s.lines().map(str::trim).collect()
}

fn fill(s: &str, slots: &[(&str, &str)]) -> String {
	let mut out = String::with_capacity(s.len() + 4096);
	let mut rest = s;
	while let Some(at) = rest.find('{') {
		let slot = slots.iter().find(|x| rest[at + 1..].strip_prefix(x.0).is_some_and(|r| r.starts_with('}')));
		out += &rest[..at];
		let end = match slot {
			Some((name, value)) => {
				out += value;
				at + name.len() + 2
			}
			None => {
				out.push('{');
				at + 1
			}
		};
		rest = &rest[end..];
	}
	out + rest
}

fn escaped(s: &str) -> String {
	let mut out = String::new();
	esc(&mut out, s);
	out
}

impl Pages {
	fn new() -> Res<Pages> {
		let mut p = Pages { assets: assets()?, base: template("base")?, bar: template("bar")?, foot: template("foot")? };
		let theme = fs::read_to_string(Path::new(HERE).join("web/js/theme.js"))?;
		p.base = fill(&p.base, &[("theme", &theme)]);
		(p.base, p.bar) = (p.linked(&p.base), p.linked(&p.bar));
		Ok(p)
	}

	/// linked puts in the addresses of the files that a template names.
	fn linked(&self, s: &str) -> String {
		fill(s, &self.assets.iter().map(|a| (&*a.name, &*a.path)).collect::<Vec<_>>())
	}

	fn path(&self, name: &str) -> &str {
		&self.assets.iter().find(|a| a.name == name).unwrap().path
	}

	/// preview is what other sites and apps show of a link to a page.
	fn preview(&self, m: &Meta, description: &str) -> String {
		let title = escaped(m.title.strip_suffix(" – aaropus").unwrap_or(&m.title));
		let (url, image) = ([HOST, &m.path, &m.asks].concat(), [HOST, self.path("preview.png")].concat());
		let all = [
			("site_name", "aaropus"),
			("type", "website"),
			("locale", "fi_FI"),
			("title", &title),
			("description", description),
			("url", &url),
			("image", &image),
		];
		let tags: String = all.iter().map(|(k, v)| format!("<meta property=\"og:{k}\" content=\"{v}\">")).collect();
		tags + "<meta name=\"twitter:card\" content=\"summary\">"
	}

	fn whole(&self, m: &Meta, main: &str) -> String {
		let mut links = String::new();
		if m.noindex {
			links += "<meta name=\"robots\" content=\"noindex\">";
		}
		let description = escaped(if m.description.is_empty() { "aaropus - suomen kielen sanakirja" } else { &m.description });
		if !m.path.is_empty() {
			links += &format!("<link rel=\"canonical\" href=\"{HOST}{}\">", m.path);
			if !m.noindex {
				links += &self.preview(m, &description);
			}
		}
		let style = |name: &String| format!("<link rel=\"stylesheet\" href=\"{}\">", self.path(name));
		let script = |name: &String| format!("<script type=\"module\" src=\"{}\" data-cfasync=\"false\"></script>", self.path(name));
		let styles: String = Some(&m.css).filter(|s| !s.is_empty()).map(style).into_iter().collect();
		let common = if m.home { "home.js" } else { "site.js" }.to_string();
		let scripts: String = [&common, &m.js].into_iter().filter(|s| !s.is_empty()).map(script).collect();
		let root = m.path.get(1..).map_or("", |p| p.split('/').next().unwrap());
		let (mut bar, mut foot) = (String::new(), String::new());
		if !m.home {
			bar = fill(&self.bar, &[("query", &escaped(&m.query)), ("focus", if m.focus { " autofocus" } else { "" })]);
			let now = |link| if link == root { "page" } else { "false" };
			foot = fill(&self.foot, &["omat", "tili", "tietoa"].map(|link| (link, now(link))));
		}
		let slots = [
			("description", &*description),
			("title", &escaped(&m.title)),
			("links", &links),
			("styles", &styles),
			("scripts", &scripts),
			("bar", &bar),
			("class", if m.home { "home" } else { "page" }),
			("main", main),
			("foot", &foot),
		];
		fill(&self.base, &slots)
	}

	/// read gives a page of pages/: first lines on it, then its content.
	fn read(&self, name: &str) -> Res<(Meta, String)> {
		let s = fs::read_to_string(Path::new(HERE).join("pages").join(format!("{name}.html")))?;
		let (head, body) = s.split_once("\n\n").ok_or("a page without a head")?;
		let mut m = Meta { home: name == "etusivu", ..Meta::default() };
		for line in head.lines() {
			let (key, value) = line.split_once(": ").ok_or_else(|| format!("{name}: {line}"))?;
			let value = value.to_string();
			match key {
				"title" => m.title = value,
				"description" => m.description = value,
				"path" => m.path = value,
				"css" => m.css = value,
				"js" => m.js = value,
				"robots" => m.noindex = true,
				_ => return Err(format!("{name}: {line}").into()),
			}
		}
		Ok((m, self.linked(&joined(body))))
	}

	fn page(&self, name: &str, slots: &[(&str, &str)]) -> Res<String> {
		let (m, body) = self.read(name)?;
		Ok(self.whole(&m, &fill(&body, slots)))
	}

	/// engine lays out pages.bin, for engine::pages to read.
	fn engine(&self) -> Res<Vec<u8>> {
		let gap = "\0".to_string();
		let search = Meta { title: "Haku – aaropus".into(), noindex: true, focus: true, ..Meta::default() };
		let found = Meta { title: gap.clone() + " – aaropus", query: gap.clone(), focus: false, ..search.clone() };
		let browse =
			Meta { title: "Esimerkit ja sanonnat – aaropus".into(), path: "/esimerkit".into(), css: "browse.css".into(), ..Meta::default() };
		let asked = Meta { title: gap.clone() + " – esimerkit – aaropus", noindex: true, ..browse.clone() };
		let empty = "<section aria-labelledby=\"results-title\"><h1 id=\"results-title\">Haku</h1><p>Haes ny jotai ees.</p></section>";
		let mut w = crate::files::Writer::default();
		for (m, main) in [(&found, &*gap), (&search, empty), (&asked, &gap), (&browse, &gap)] {
			self.whole(m, main).split('\0').for_each(|part| w.str(part));
		}
		w.str(&self.page("puuttuu", &[])?);
		Ok(w.0)
	}
}

/// Shell is a page cut where its slots go. slots names them: for an account
/// page n note, e email, u used, d until, and for the page of a word
/// t title, d description, w word, p path, q query, m main.
#[derive(Serialize)]
struct Shell {
	parts: Vec<String>,
	slots: String,
}

impl Shell {
	/// new cuts a page at each gap, which has the name of its slot after it.
	fn new(page: &str) -> Shell {
		let mut parts = page.split('\0');
		let mut out = Shell { parts: vec![parts.next().unwrap().to_string()], slots: String::new() };
		for part in parts {
			out.slots += &part[..1];
			out.parts.push(part[1..].to_string());
		}
		out
	}
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Account {
	sign_in: Shell,
	code: Shell,
	own_free: Shell,
	own_plus: Shell,
}

impl Account {
	fn new(p: &Pages) -> Res<Account> {
		let shell = |name, plan: &str| -> Res<Shell> {
			let slots = [("plan", plan), ("note", "\0n"), ("email", "\0e"), ("used", "\0u"), ("until", "\0d")];
			Ok(Shell::new(&p.page(name, &slots)?.replace("{until}", "\0d")))
		};
		Ok(Account {
			sign_in: shell("kirjaudu", "")?,
			code: shell("koodi", "")?,
			own_free: shell("tili", &template("free")?)?,
			own_plus: shell("tili", &template("plus")?)?,
		})
	}
}

/// Gzip makes many small files with one compressor.
struct Gzip(Compress);

impl Gzip {
	fn new() -> Gzip {
		Gzip(Compress::new_gzip(Compression::best(), 15))
	}

	fn add(&mut self, b: &[u8], out: &mut Vec<u8>) {
		self.0.reset();
		out.reserve(b.len() + 64);
		while self.0.compress_vec(&b[self.0.total_in() as usize..], out, FlushCompress::Finish).unwrap() != Status::StreamEnd {
			out.reserve(b.len());
		}
	}
}

fn shard(key: &str) -> usize {
	key.bytes().fold(0x811c_9dc5, |h: u32, b| (h ^ b as u32).wrapping_mul(0x0100_0193)) as usize % PACKS
}

/// packs writes what differs in the page of each word, in packs of words whose
/// keys have the same shard.
fn packs(site: &Out, dict: Dict, book: &Book) -> Res<usize> {
	let ix = dict.index();
	let mut seen = HashSet::new();
	let mut shards = vec![Vec::new(); PACKS];
	for lemma in (0..ix.n as u32).filter_map(|id| ix.rec(id)).map(|r| r.lemma) {
		let key = norm(lemma);
		if seen.insert(key.clone()) {
			shards[shard(&key)].push((key, lemma));
		}
	}
	let pack = |(ix, gzip): &mut (Index, Gzip), i: usize| -> Res<()> {
		let mut index = BTreeMap::new();
		let mut body = Vec::new();
		for (key, lemma) in &shards[i] {
			let Some(p) = book.page(ix, lemma) else { continue };
			let at = body.len();
			gzip.add([&*p.description, &p.word, &p.path, &p.main].join("\0").as_bytes(), &mut body);
			index.insert(key, [at, body.len() - at]);
		}
		let mut out = serde_json::to_vec(&index)?;
		out.push(b'\n');
		out.extend(body);
		site.write(&format!("_/w/{i}"), &out)
	};
	let state = || (dict.index(), Gzip::new());
	each(PACKS, state, pack).into_iter().collect::<Res<Vec<_>>>()?;
	Ok(seen.len())
}

fn sitemaps(site: &Out, ix: &Index, senses: &senses::Senses) -> Res<()> {
	const XML: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>";
	const SCHEMA: &str = "xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\"";
	site.write("_/page/robots.txt", format!("User-agent: *\nDisallow: /api/\nDisallow: /s?\nSitemap: {HOST}/sitemap.xml\n").as_bytes())?;
	let mut all = format!("{XML}<sitemapindex {SCHEMA}>");
	for n in 0..ix.n.div_ceil(PER_SITEMAP) {
		write!(all, "<sitemap><loc>{HOST}/sitemap/{n}.xml</loc></sitemap>")?;
		let mut s = format!("{XML}<urlset {SCHEMA}>");
		let mut last = "";
		for (id, ws) in senses.iter().enumerate().skip(n * PER_SITEMAP).take(PER_SITEMAP) {
			let r = ix.rec(id as u32).unwrap();
			if r.lemma != last && (r.source == KOTUS || !ws.is_empty()) {
				last = r.lemma;
				s += "<url><loc>";
				s += HOST;
				word(&mut s, last);
				s += "</loc></url>";
			}
		}
		site.write(&format!("_/page/sitemap-{n}.xml"), (s + "</urlset>").as_bytes())?;
	}
	site.write("_/page/sitemap.xml", (all + "</sitemapindex>").as_bytes())
}

/// word_page has the words of each first letter in a file of its own.
fn word_page(site: &Out, pages: &Pages, modern: &[Modern]) -> Res<String> {
	let (mut files, mut letters, mut count) = (Vec::new(), String::new(), String::new());
	for (c, list) in lists(modern) {
		let name = c.to_string().replace('å', "aa").replace('ä', "ae").replace('ö', "oe");
		let f = asset(format!("sanat-{name}.txt"), list.into_bytes());
		site.write(&f.path[1..], &f.body)?;
		files.push([c.to_string(), f.path]);
		write!(letters, "<button type=\"button\" data-q=\"kuvio={c}\">{c}</button>")?;
	}
	spaced(&mut count, modern.len());
	pages.page("sanat", &[("files", &escaped(&serde_json::to_string(&files)?)), ("count", &count), ("letters", &letters)])
}

/// Data is what the engine's worker knows of its files.
#[derive(Serialize)]
struct Data<'a> {
	files: String,
	hot: [&'static str; FILES.len()],
	part: usize,
	sizes: BTreeMap<&'a str, usize>,
	version: &'a str,
}

#[derive(Serialize)]
struct Site<'a> {
	account: Account,
	/// days is how many games there are before they start over.
	days: usize,
	files: String,
	missing: String,
	packs: usize,
	version: &'a str,
	word: Shell,
}

/// engine writes the engine's files: those kept in memory in parts, and the
/// rest in blocks.
fn engine(out: &Out, hot: &[&'static [u8]; FILES.len()], paged: &[&'static [u8]; 2]) -> Res<()> {
	let named = FILES.iter().zip(hot).map(|(name, b)| (format!("hot/{name}"), *b, PART));
	for (name, b, size) in named.chain(PAGED.iter().zip(paged).map(|(name, b)| (name.to_string(), *b, BLOCK))) {
		for (i, part) in b.chunks(size).enumerate() {
			out.write(&format!("{name}/{i}"), part)?;
		}
	}
	Ok(())
}

pub fn export(data: &Path, dist: &Path) -> Res<()> {
	let dict = Dict::open(data)?;
	let ix = dict.index();
	let (senses, etym) = (senses::open(data)?, Etym::open(data)?);
	let ex = Examples::read(read(data.join("examples.jsonl"))?)?;
	let mut pages = Pages::new()?;
	let defs = senses::firsts(&senses).leak();
	let [e, p, f, l] = dict.0;
	let (examples, examples_hot) = ex.write();
	let (browse, browse_hot) = browse::build(&ix, &senses, &ex);
	let paged = [&*examples.leak(), browse.leak()];
	let counts = game::pools::counts(dict, &ex);
	let (words, texts, random) = (words::build(&ix, &senses, &ex).leak(), pages.engine()?.leak(), random::build(dict, &ex, &counts).leak());
	let hot = [e, p, f, l, defs, words, texts, &paged[0][..examples_hot], &paged[1][..browse_hot], random];

	let mut spell = Vec::new();
	Gzip::new().add(&engine::spell::pack(e, p, f, words), &mut spell);
	let (size, mb) = (spell.len().to_string(), spell.len().div_ceil(1_000_000).to_string());
	pages.assets.push(asset("spell.bin".into(), spell));
	pages.assets.push(asset("engine.wasm".into(), fs::read(dist.join("engine.wasm"))?));

	for old in ["engine", "site/_"] {
		_ = fs::remove_dir_all(dist.join(old));
	}
	let engine_out = Out::new(dist.join("engine"));
	engine(&engine_out, &hot, &paged)?;

	let site = Out::new(dist.join("site"));
	let modern = modern(&ix);
	let stats = numbers::slots(&Stats::build(&modern, &ex));
	let stats: Vec<_> = stats.iter().map(|(k, v)| (*k, &**v)).collect();
	let page = |name: &str, s: String| site.write(&format!("_/page/{name}"), s.as_bytes());
	let plain = [
		"etusivu",
		"tietoa",
		"tietosuoja",
		"ehdot",
		"tyhmennys",
		"tyhmennys-kasin",
		"arpoja",
		"arpoja-lause",
		"kaannos",
		"oikoluku",
		"omat",
		"pahkina",
	];
	for name in plain {
		page(name, pages.page(name, &[("host", HOST), ("size", &size), ("mb", &mb)])?)?;
	}
	page("tilastot", pages.page("tilastot", &stats)?)?;
	page("sanat", word_page(&site, &pages, &modern)?)?;
	let app = App::new(String::new(), [e, p, f, l, defs, words, texts, paged[0], paged[1], random], paged.map(<[u8]>::len));
	page("esimerkit", app.answer("GET /esimerkit").map_err(|_| "a block is missing")?.body)?;
	sitemaps(&site, &ix, &senses)?;
	for a in &pages.assets {
		site.write(&a.path[1..], &a.body)?;
		if a.name == "logo.png" {
			site.write("logo.png", &a.body)?;
		}
	}
	site.write("_headers", HEADERS.as_bytes())?;

	let days = game::days(dict, &senses, &ex, &modern, &counts);
	for (i, day) in days.iter().enumerate() {
		site.write(&format!("_/game/{i}"), &serde_json::to_vec(day)?)?;
	}

	let rhymes = Rhymes::build(dict, &ex);
	let swedish = Swedish::open(data)?;
	let book = Book { senses, ex, rhymes, etym, swedish, books: Books::new(), defs: engine::data::Data(defs) };
	println!("{} words", packs(&site, dict, &book)?);

	let slots = [("main", "\0m"), ("word", "\0w"), ("url", &*[HOST, "\0p"].concat()), ("host", HOST)];
	let main = fill(&template("termi")?, &slots) + &template("virhe")?;
	let of_word = Meta {
		title: "\0t – aaropus".into(),
		description: "\0d".into(),
		path: "\0p".into(),
		asks: "\0q".into(),
		js: "word.js".into(),
		..Meta::default()
	};
	let word = Shell::new(&pages.whole(&of_word, &main));
	let mut all = Digest::default();
	all.write(&fs::read(std::env::current_exe()?)?);
	let (data_files, files) = (engine_out.manifest("")?, site.manifest("_/")?);
	all.write((data_files.clone() + &files).as_bytes());
	let version = &format!("{:016x}", all.finish());
	let sizes = FILES.iter().zip(hot.map(<[u8]>::len)).chain(PAGED.iter().zip(paged.map(<[u8]>::len))).map(|(k, n)| (*k, n)).collect();
	let write = |name: &str, b: Vec<u8>| fs::write(dist.join(name), b);
	write("data.json", serde_json::to_vec(&Data { files: data_files, hot: FILES, part: PART, sizes, version })?)?;
	let missing = pages.page("puuttuu", &[])?;
	write(
		"shell.json",
		serde_json::to_vec(&Site { account: Account::new(&pages)?, days: days.len(), files, missing, packs: PACKS, version, word })?,
	)?;
	Ok(())
}
