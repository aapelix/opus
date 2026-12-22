//! The example sentences, from examples.jsonl to examples.bin.

use std::borrow::Cow;

use engine::text::norm;
use serde::Deserialize;

use crate::files::{Res, Writer, cores, each, lines};

type Str = Cow<'static, str>;

#[derive(Deserialize)]
pub struct Row<'a> {
	#[serde(borrow)]
	pub lemma: Cow<'a, str>,
	#[serde(borrow)]
	pub text: Cow<'a, str>,
	#[serde(borrow, default)]
	pub original: Cow<'a, str>,
	#[serde(borrow)]
	pub source: Cow<'a, str>,
	#[serde(borrow, default)]
	pub url: Cow<'a, str>,
	#[serde(borrow, default)]
	pub sense: Cow<'a, str>,
}

pub type Ex = Row<'static>;

struct Group {
	key: Str,
	lemma: Str,
	from: usize,
	to: usize,
}

/// Examples are in the order of their lemmas.
#[derive(Default)]
pub struct Examples {
	groups: Vec<Group>,
	pub all: Vec<Ex>,
}

pub fn from_old_books(source: &str) -> bool {
	source.starts_with("Elias Lönnrot") || source.starts_with("Raamattu 1776")
}

impl Examples {
	pub fn read(b: &'static [u8]) -> Res<Examples> {
		let mut parts: Vec<&'static [u8]> = Vec::new();
		let mut rest = b;
		while !rest.is_empty() {
			let some = rest.len().min(b.len() / (8 * cores()) + 1);
			let end = rest[some..].iter().position(|&c| c == b'\n').map_or(rest.len(), |i| some + i + 1);
			let (part, more) = rest.split_at(end);
			parts.push(part);
			rest = more;
		}
		let read = |_: &mut (), i: usize| lines(parts[i]).map(serde_json::from_slice::<Ex>).collect::<Result<Vec<_>, _>>();
		let mut all = Vec::new();
		for part in each(parts.len(), || (), read) {
			all.extend(part?.into_iter().map(|x| (key(&x.lemma), x)));
		}
		all.sort_by(|a, b| a.0.cmp(&b.0));
		let mut out = Examples::default();
		for (key, x) in all {
			let n = out.all.len();
			match out.groups.last_mut() {
				Some(g) if g.key == key => g.to += 1,
				_ => out.groups.push(Group { key, lemma: x.lemma.clone(), from: n, to: n + 1 }),
			}
			out.all.push(x);
		}
		Ok(out)
	}

	pub fn of(&self, lemma: &str) -> &[Ex] {
		let k = norm(lemma);
		match self.groups.binary_search_by(|g| (*g.key).cmp(&k)) {
			Ok(i) => &self.all[self.groups[i].from..self.groups[i].to],
			Err(_) => &[],
		}
	}

	/// write lays out examples.bin and tells how much of its start is hot.
	pub fn write(&self) -> (Vec<u8>, usize) {
		let (n, all) = (self.groups.len(), self.all.len());
		let mut w = Writer::default();
		let head = w.reserve(4);
		let (first, keys) = (w.reserve(n + 1), w.reserve(n));
		for (i, g) in self.groups.iter().enumerate() {
			w.put(first + 4 * i, g.from);
			w.mark(keys + 4 * i);
			w.str(&g.key);
		}
		w.put(first + 4 * n, all);
		let hot = w.at();
		let lemmas = w.reserve(n);
		for (i, v) in [n, all, hot, lemmas].into_iter().enumerate() {
			w.put(head + 4 * i, v);
		}
		let places = w.reserve(all + 1);
		for (i, g) in self.groups.iter().enumerate() {
			w.mark(lemmas + 4 * i);
			w.str(&g.lemma);
		}
		for (i, x) in self.all.iter().enumerate() {
			w.mark(places + 4 * i);
			[&x.text, &x.original, &x.source, &x.url, &x.sense].iter().for_each(|s| w.str(s));
		}
		w.mark(places + 4 * all);
		(w.0, hot)
	}
}

fn key(lemma: &Str) -> Str {
	match lemma {
		Cow::Borrowed(s) => norm(s),
		Cow::Owned(s) => norm(s).into_owned().into(),
	}
}
