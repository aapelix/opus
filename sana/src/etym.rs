//! The etymologies, from the etymological dictionaries of Kotus: etym.bin.

use std::collections::BTreeMap;
use std::path::Path;

use engine::data::{Data, Reader};
use engine::text::norm;
use serde::{Deserialize, Serialize};

use crate::files::{Res, Writer, lines, read, write};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Span {
	pub k: String,
	pub t: String,
	#[serde(skip_serializing_if = "String::is_empty")]
	pub title: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Word {
	pub w: String,
	pub g: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Cognate {
	pub lang: String,
	pub full: String,
	pub words: Vec<Word>,
	pub doubt: bool,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Derived {
	pub word: String,
	pub first: Vec<Span>,
	pub note: Vec<Span>,
	#[serde(skip_serializing_if = "String::is_empty")]
	pub since: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Note {
	pub text: Vec<Span>,
	pub source: String,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Article {
	pub book: String,
	pub head: String,
	pub hom: usize,
	pub url: String,
	pub kind: String,
	pub doubt: bool,
	/// depth is the widest circle of related languages with the word, or -1.
	pub depth: i32,
	pub chain: Vec<Cognate>,
	pub story: Vec<Vec<Span>>,
	pub first: Vec<Span>,
	pub since: String,
	pub spread: Vec<Span>,
	pub derived: Vec<Derived>,
	pub near: Vec<Cognate>,
	pub far: Vec<Cognate>,
	pub notes: Vec<Note>,
	#[serde(skip_serializing_if = "String::is_empty")]
	pub credit: String,
}

/// Origin is an article on a word, or on the word via.
pub struct Origin {
	pub via: String,
	pub gloss: String,
	pub article: Article,
}

#[derive(Clone, Copy)]
pub struct Etym(Data);

impl Etym {
	pub fn open(dir: &Path) -> Res<Etym> {
		Ok(Etym(Data(read(dir.join("etym.bin"))?)))
	}

	fn key(&self, i: usize) -> Reader<'static> {
		self.0.read(self.0.u32(8 + 4 * i))
	}

	pub fn of(&self, lemma: &str) -> Vec<Origin> {
		let (key, n) = (norm(lemma), self.0.u32(0));
		let (mut lo, mut hi) = (0, n);
		while lo < hi {
			let mid = (lo + hi) / 2;
			if self.key(mid).str() < &*key { lo = mid + 1 } else { hi = mid }
		}
		let mut r = self.key(lo.min(n - 1));
		if r.str() != key {
			return Vec::new();
		}
		let count = r.num();
		let origin = |_| {
			let (at, gloss) = (8 + 4 * (n + r.num()), r.str().to_string());
			let article: Article = serde_json::from_slice(&self.0.0[self.0.u32(at)..self.0.u32(at + 4)]).unwrap();
			let via = if norm(&article.head) == key { String::new() } else { article.head.clone() };
			Origin { via, gloss, article }
		};
		(0..count).map(origin).collect()
	}
}

#[derive(Deserialize)]
struct Line {
	#[serde(flatten)]
	article: Article,
	#[serde(default)]
	words: Vec<Key>,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Key {
	word: String,
	gloss: String,
}

pub fn build(src: &Path, dir: &Path) -> Res<()> {
	let mut articles = Vec::new();
	let mut keys: BTreeMap<String, Vec<(usize, usize, String)>> = BTreeMap::new();
	for line in lines(read(src)?) {
		let l: Line = serde_json::from_slice(line)?;
		let (i, head) = (articles.len(), norm(&l.article.head));
		let rank = ["SSA", "SSES", "KS"].iter().position(|b| *b == l.article.book).unwrap_or(0);
		for w in l.words {
			let key = norm(&w.word);
			let rank = rank + if key == head { 0 } else { 10 };
			let same = keys.entry(key.into_owned()).or_default();
			if !same.iter().any(|x| x.1 == i) {
				same.push((rank, i, w.gloss));
			}
		}
		articles.push(serde_json::to_vec(&l.article)?);
	}
	let mut w = Writer::default();
	w.u32(keys.len());
	w.u32(articles.len());
	let (places, bodies) = (w.reserve(keys.len()), w.reserve(articles.len() + 1));
	for (i, (key, same)) in keys.iter_mut().enumerate() {
		same.sort_by_key(|x| x.0);
		w.mark(places + 4 * i);
		w.str(key);
		w.num(same.len());
		for (_, at, gloss) in same {
			w.num(*at);
			w.str(gloss);
		}
	}
	for (i, a) in articles.iter().enumerate() {
		w.mark(bodies + 4 * i);
		w.0.extend(a);
	}
	w.mark(bodies + 4 * articles.len());
	write(dir.join("etym.bin"), &w.0)?;
	println!("{} articles, {} words", articles.len(), keys.len());
	Ok(())
}
