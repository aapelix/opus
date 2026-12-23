//! Picks dated steps of a word's life: when it was first written, quotes
//! from each time, and the words made of it.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use engine::text::{norm, runes};

use crate::etym::{Article, Cognate, Derived, Origin, Span};
use crate::examples::Ex;
use crate::senses::{Wikt, first, key};

/// BOOKS has the number of each Gutenberg book and the year it was printed.
const BOOKS: &str = include_str!("../text/books.txt");
/// TIMES are the years when each time starts. A timeline has a quote from each.
const TIMES: [u32; 9] = [0, 1600, 1700, 1800, 1860, 1890, 1920, 1960, 2010];
/// NOW is the year of quotes from sites that are written all the time.
const NOW: u32 = u32::MAX;
/// AGRICOLA is when the first books in Finnish came out.
const AGRICOLA: u32 = 1543;
/// LEAST is how many steps are worth showing. Quotes alone must be more.
const LEAST: usize = 3;

pub enum What {
	/// Root is how old the word is, as Article.depth, or whence it was borrowed.
	Root(Result<usize, Cognate>),
	/// First is the first time in writing: who wrote it, and what the word
	/// means if there are others like it.
	First(Vec<Span>, String),
	Quote {
		text: String,
		source: String,
		url: String,
	},
	/// Made are words made of this one.
	Made(Vec<Made>),
}

pub struct Made {
	pub word: String,
	pub year: u32,
	about: bool,
}

pub struct Step {
	pub year: u32,
	pub when: String,
	pub what: What,
}

impl Step {
	/// new makes a step. about is set if only the decade is known.
	fn new(year: u32, about: bool, what: What) -> Step {
		let when = match year {
			0 => "alku".to_string(),
			NOW => "nyt".to_string(),
			_ if about => format!("{}-luku", year / 10 * 10),
			_ => year.to_string(),
		};
		Step { year, when, what }
	}

	fn made(words: Vec<Made>) -> Step {
		let (from, to) = (&words[0], &words[words.len() - 1]);
		let range = (from.year != to.year).then(|| format!("{}–{}", from.year, to.year));
		let mut step = Step::new(from.year, from.about, What::Made(words));
		step.when = range.unwrap_or(step.when);
		step
	}
}

pub struct Books(HashMap<&'static str, u32>);

impl Books {
	pub fn new() -> Books {
		Books(BOOKS.lines().map(|l| l.split_once(' ').unwrap()).map(|(id, y)| (id, y.parse().unwrap())).collect())
	}

	/// year tells when an example was written, if it is known.
	fn year(&self, x: &Ex) -> Option<u32> {
		let after = |s: &str| x.source.split_once(s).and_then(|(_, r)| r.get(..4)?.parse().ok());
		if x.source.starts_with("Wikipedia") || x.source.starts_with("Tatoeba") {
			return Some(NOW);
		}
		let act = || x.source.starts_with("Finlex").then(|| x.source.rsplit('/').next()?.parse().ok()).flatten();
		let talk = || x.source.strip_prefix("Eduskunnan täysistunto ")?.split(' ').next()?.rsplit('.').next()?.parse().ok();
		let book = || self.0.get(x.url.strip_prefix("https://www.gutenberg.org/ebooks/")?).copied();
		after("Raamattu ").or_else(|| after(" (")).or_else(talk).or_else(act).or_else(book)
	}
}

fn text(v: &[Span]) -> String {
	v.iter().map(|s| &*s.t).collect()
}

/// number finds a year in a text.
fn number(s: &str) -> Option<u32> {
	s.split(|c: char| !c.is_ascii_digit()).filter(|n| n.len() == 4).filter_map(|n| n.parse().ok()).find(|y| (1400..2030).contains(y))
}

/// dated gives the year of a first mention, and if it is only about right.
fn dated(first: &[Span], since: &str) -> Option<(u32, bool)> {
	let s = text(first);
	if let Some(y) = number(&s) {
		return Some((y, false));
	}
	if s.contains("Agricola") {
		return Some((AGRICOLA, true));
	}
	number(since.get(..4)?).map(|y| (y, true))
}

/// marked bolds the word in an original that is bold in the modern text.
fn marked(x: &Ex) -> String {
	let old: Vec<_> = x.original.split(' ').collect();
	let at = x.text.split(' ').position(|w| w.contains("**"));
	match at.filter(|_| old.len() == x.text.split(' ').count()) {
		Some(at) => old.iter().enumerate().map(|(i, w)| if i == at { bold(w) } else { w.to_string() }).collect::<Vec<_>>().join(" "),
		None if x.original.is_empty() => x.text.to_string(),
		None => x.original.to_string(),
	}
}

/// bold marks a word, but not the punctuation around it.
fn bold(w: &str) -> String {
	let word = w.trim_matches(|c: char| !c.is_alphanumeric());
	if word.is_empty() { w.to_string() } else { w.replacen(word, &format!("**{word}**"), 1) }
}

/// sound writes a word so that old and new spellings of it are alike.
fn sound(w: &str) -> String {
	let mut s = w.to_lowercase();
	for (from, to) in [("x", "ks"), ("tz", "ts"), ("z", "ts"), ("ch", "k"), ("dh", "t"), ("gh", "k"), ("w", "v"), ("c", "k"), ("q", "k")] {
		s = s.replace(from, to);
	}
	let same = |c| match c {
		'b' => 'p',
		'd' => 't',
		'g' => 'k',
		'j' | 'y' => 'i',
		'ä' => 'a',
		'ö' => 'o',
		c => c,
	};
	let mut out: Vec<char> = s.chars().filter(|c| c.is_alphabetic()).map(same).collect();
	out.dedup();
	out.into_iter().collect()
}

/// found bolds the word of an old text that sounds the most like lemma.
fn found(text: &str, lemma: &str) -> String {
	let lemma = sound(lemma);
	let alike = |w: &str| sound(w).chars().zip(lemma.chars()).take_while(|(a, b)| a == b).count();
	let words: Vec<_> = text.split(' ').collect();
	let best = (0..words.len()).max_by_key(|&i| (alike(words[i]), Reverse(i)));
	match best.filter(|&i| alike(words[i]) >= 3.min(runes(&lemma))) {
		Some(at) => words.iter().enumerate().map(|(i, w)| if i == at { bold(w) } else { w.to_string() }).collect::<Vec<_>>().join(" "),
		None => text.to_string(),
	}
}

/// old gives the quotes that the dictionary of old Finnish has of a word.
fn old(ws: &[&Wikt], lemma: &str) -> Vec<Step> {
	let quotes = ws.iter().filter(|w| w.source.as_deref() == Some("vks")).flat_map(|w| &w.senses).flat_map(|s| &s.examples);
	let step = |x: &crate::senses::Example| {
		let (book, half) = x.source.rsplit_once(" (")?;
		let year = number(book);
		let what = What::Quote { text: found(&x.text, lemma), source: book.to_string(), url: String::new() };
		Some(Step::new(year.or_else(|| number(half))?, year.is_none(), what))
	};
	quotes.filter_map(step).collect()
}

/// firsts are the first mentions of a word, and the words made of it.
fn firsts(origins: &[Origin], lemma: &str) -> (Vec<Step>, Vec<Made>) {
	let (mut out, mut made) = (Vec::new(), Vec::new());
	let (key, many) = (norm(lemma), origins.len() > 1);
	for o in origins {
		let a: &Article = &o.article;
		let first = if o.via.is_empty() {
			let word = |d: &Derived| dated(&d.first, &d.since).map(|(year, about)| Made { word: d.word.clone(), year, about });
			made.extend(a.derived.iter().filter(|d| norm(&d.word) != key).filter_map(word));
			Some((&a.first, &a.since))
		} else {
			a.derived.iter().find(|d| norm(&d.word) == key).map(|d| (&d.first, &d.since))
		};
		let Some((first, (year, about))) = first.and_then(|(first, since)| Some((first, dated(first, since)?))) else { continue };
		out.push(Step::new(year, about, What::First(first.clone(), if many { o.gloss.clone() } else { String::new() })));
	}
	made.sort_by(|a, b| (a.year, &a.word).cmp(&(b.year, &b.word)));
	made.dedup_by(|a, b| a.word == b.word);
	(out, made)
}

fn root(a: &Article) -> Option<Result<usize, Cognate>> {
	let depth = usize::try_from(a.depth).ok().map(Ok);
	let from = |c: &Cognate| Cognate { lang: c.lang.trim_start_matches("nyky").into(), ..c.clone() };
	depth.or_else(|| a.chain.last().map(from).map(Err))
}

/// others are the definitions of a word in other classes than its first one:
/// "aika" is a noun, but in "aika hyvin" it is not.
fn others(ws: &[&Wikt]) -> HashSet<String> {
	let main = ws.iter().find(|w| first(std::slice::from_ref(w)).is_some()).map(|w| &w.pos);
	ws.iter().filter(|w| Some(&w.pos) != main).flat_map(|w| &w.senses).map(|s| key(&s.text)).collect()
}

/// cut is true if the word is only the start of another, as in "tammi- ja helmikuu".
fn cut(x: &Ex) -> bool {
	["**-", "**–", "**—"].iter().any(|end| x.text.contains(end))
}

fn time(year: u32) -> usize {
	TIMES.iter().rposition(|&t| year >= t).unwrap()
}

/// steps are the timeline of a word, or nothing if little is known of it.
pub fn steps(books: &Books, lemma: &str, origins: &[Origin], ws: &[&Wikt], all: &[Ex]) -> Vec<Step> {
	// What old books have in place of an abbreviation is some name.
	if lemma.chars().all(char::is_uppercase) {
		return Vec::new();
	}
	let (mut out, made) = firsts(origins, lemma);
	let start = out.iter().map(|s| s.year).min().unwrap_or(0);
	let quote = |x: &Ex| {
		let what = What::Quote { text: marked(x), source: x.source.to_string(), url: x.url.to_string() };
		Some((x.sense.is_empty(), Step::new(books.year(x)?, false, what)))
	};
	let others = others(ws);
	let mut quotes: Vec<_> = old(ws, lemma)
		.into_iter()
		.map(|s| (false, s))
		.chain(all.iter().filter(|x| !others.contains(&*x.sense) && !cut(x)).filter_map(quote))
		.collect();
	// A quote older than the first mention has some other word.
	quotes.retain(|(_, s)| s.year >= start);
	let length = |s: &Step| match &s.what {
		What::Quote { text, .. } => runes(text).abs_diff(80),
		_ => 0,
	};
	quotes.sort_by_key(|(unsure, s)| (time(s.year), *unsure, length(s)));
	let mut seen = HashSet::new();
	out.extend(quotes.into_iter().map(|q| q.1).filter(|s| seen.insert(time(s.year))));
	out.extend(origins.iter().find(|o| o.via.is_empty()).and_then(|o| root(&o.article)).map(|r| Step::new(0, false, What::Root(r))));
	let known = !made.is_empty() || out.iter().any(|s| matches!(s.what, What::First(..)));
	if out.len() + made.len().min(1) + usize::from(known) <= LEAST {
		return Vec::new();
	}
	out.sort_by_key(|s| s.year);
	let mut all: Vec<Step> = Vec::new();
	let mut made = made.into_iter().peekable();
	for step in out.into_iter().map(Some).chain([None]) {
		let end = step.as_ref().map_or(NOW, |s| s.year);
		let mut group = Vec::new();
		while let Some(x) = made.next_if(|x| x.year < end) {
			group.push(x);
		}
		if !group.is_empty() {
			all.push(Step::made(group));
		}
		all.extend(step);
	}
	all
}

#[cfg(test)]
mod tests {
	use super::*;

	fn ex(text: &str, source: &str, url: &str) -> Ex {
		let own = |s: &str| s.to_string().into();
		Ex { lemma: own("kala"), text: own(text), original: own(""), source: own(source), url: own(url), sense: own("") }
	}

	#[test]
	fn years_of_quotes() {
		let books = Books(HashMap::from([("7", 1921)]));
		let year = |source, url| books.year(&ex("", source, url));
		assert_eq!(year("Raamattu 1776: Jobin kirja 1:1", ""), Some(1776));
		assert_eq!(year("Aleksis Kivi: Seitsemän veljestä (1870), Eero", "https://www.gutenberg.org/ebooks/11940"), Some(1870));
		assert_eq!(year("Eduskunnan täysistunto 19.12.2016 (PTK 137/2016 vp)", ""), Some(2016));
		assert_eq!(year("Finlex, säädös 625/2012", ""), Some(2012));
		assert_eq!(year("Juhani Aho: Lastuja", "https://www.gutenberg.org/ebooks/7"), Some(1921));
		assert_eq!(year("Juhani Aho: Lastuja", "https://www.gutenberg.org/ebooks/8"), None);
		assert_eq!(year("Wikipedia: Titanic (1997)", ""), Some(NOW));
	}

	#[test]
	fn old_spellings() {
		assert_eq!(found("Ioca warahin, se caicki ylesnouse", "varhain"), "Ioca **warahin**, se caicki ylesnouse");
		assert_eq!(found("Ota liwerstikkua ja juuria", "kenkä"), "Ota liwerstikkua ja juuria");
		let x = Ex { original: "Walistus on sielun silmä.".into(), ..ex("**Valistus** on sielun silmä.", "", "") };
		assert_eq!(marked(&x), "**Walistus** on sielun silmä.");
	}

	#[test]
	fn steps_of_a_word() {
		let books = Books(HashMap::new());
		let all = [ex("a **kala**", "Raamattu 1776: x", ""), ex("b **kala**", "Elias Lönnrot: y (1842)", ""), ex("c **kala**", "Tatoeba: z", "")];
		assert!(steps(&books, "kala", &[], &[], &all).is_empty());
		let span = |t: &str| vec![Span { t: t.into(), ..Span::default() }];
		let made = Derived { word: "kalastaa".into(), first: span("1800"), ..Derived::default() };
		let article = Article { head: "kala".into(), depth: -1, first: span("Florinus 1702"), derived: vec![made], ..Article::default() };
		let origin = Origin { via: String::new(), gloss: String::new(), article };
		let when: Vec<_> = steps(&books, "kala", &[origin], &[], &all).into_iter().map(|s| s.when).collect();
		assert_eq!(when, ["1702", "1776", "1800", "1842", "nyt"]);
	}

	#[test]
	fn quotes_of_the_word_itself() {
		let block = |pos: &str, text: &str| {
			let sense = crate::senses::Sense { kind: "def".into(), text: text.into(), ..Default::default() };
			Wikt { pos: pos.into(), senses: vec![sense], ..Wikt::default() }
		};
		let (noun, adverb) = (block("subst", "hetki"), block("adv", "melko"));
		let others = others(&[&noun, &adverb]);
		assert!(others.contains(&key("melko")) && !others.contains(&key("hetki")) && !others.contains(""));
		assert!(cut(&ex("joulu-, **tammi**- ja helmikuussa", "", "")));
		assert!(!cut(&ex("iso-**tammi** – ja muut", "", "")));
	}
}
