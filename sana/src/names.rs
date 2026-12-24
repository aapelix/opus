//! Finds the words that are written with a capital, for the proofreader.

use std::collections::{BTreeSet, HashMap, HashSet};

use engine::dict::{Index, Rec, WIKT};
use engine::morph::*;
use engine::text::{norm, runes, starts_upper, words};

use crate::examples::Examples;
use crate::files::{chunks, digest, each};

const NAMES: &str = include_str!("../text/names.txt");
const PLACES: &str = include_str!("../text/places.txt");

/// sections gives the lists of names.
pub fn sections() -> impl Iterator<Item = (&'static str, Vec<&'static str>)> {
	NAMES.split("\n[").skip(1).filter_map(|s| s.split_once(']')).map(|(name, s)| (name, s.split_whitespace().collect()))
}

/// Written tells how the examples write a word, but not at the start of a
/// sentence: how many times small, and in which sources with a capital.
#[derive(Default)]
struct Written {
	small: usize,
	big: HashSet<u64>,
}

impl Written {
	/// is_name is true if at least so many sources write the word with a
	/// capital, each for so many times that it is small.
	fn is_name(&self, least: usize, times: usize) -> bool {
		self.big.len() >= least && self.small * times <= self.big.len()
	}
}

fn written(ex: &Examples) -> HashMap<String, Written> {
	let some = chunks(&ex.all);
	let count = |_: &mut (), i: usize| {
		let mut out: HashMap<String, Written> = HashMap::new();
		for x in some[i] {
			for pair in words(&x.text).windows(2) {
				// A sentence may start after anything but a space, and ** is around a word.
				if x.text[pair[0].1..pair[1].0].chars().all(|c| c == ' ' || c == '*') {
					let w = &x.text[pair[1].0..pair[1].1];
					let of = out.entry(norm(w).into_owned()).or_default();
					if starts_upper(w) {
						of.big.insert(digest(x.source.as_bytes()));
					} else {
						of.small += 1;
					}
				}
			}
		}
		out
	};
	let mut all: HashMap<String, Written> = HashMap::new();
	for (w, n) in each(some.len(), || (), count).into_iter().flatten() {
		let sum = all.entry(w).or_default();
		sum.small += n.small;
		sum.big.extend(n.big);
	}
	all
}

/// forms_of inflects a name in lower case: as the entry it has, as the word it
/// ends in, like "rovaniemi", or as its last letters tell.
fn forms_of(ix: &Index, name: &str) -> Vec<String> {
	let typed = |w: &str| ix.by_lemma(w).into_iter().filter_map(|id| ix.rec(id)).find(|r| (1..50).contains(&r.specs[0].tn));
	let ends = name.char_indices().map(|(i, _)| i).take_while(|&i| i == 0 || runes(&name[i..]) > 3);
	let (cut, spec) = ends.filter_map(|i| Some((i, typed(&name[i..])?.specs[0]))).next().unwrap_or((0, guess(name)));
	let (front, head) = name.split_at(cut);
	let all = ix.tables.plain(head, spec);
	all.iter().filter(|x| x.0.form != STEM && x.0.case != STEM).map(|x| [front, x.1].concat()).collect()
}

/// guess tells how a name inflects by its end.
fn guess(name: &str) -> Spec {
	let mut end = name.chars().rev();
	let (z, y, x) = (end.next(), end.next(), end.next());
	let double = y == x && z.is_some_and(vowel);
	let av = match y {
		Some('k') if double => b'A',
		Some('p') if double => b'B',
		Some('t') if double => b'C',
		_ => 0,
	};
	let tn = match z.unwrap_or_default() {
		_ if name.ends_with("nen") => 38,
		's' => 39,
		z if !vowel(z) => 5,
		_ if z == y => 17,
		'a' | 'ä' => 10,
		'i' => 5,
		'e' => 8,
		'o' if y.is_some_and(vowel) => 3,
		_ => 1,
	};
	Spec { tn, av, flags: 0 }
}

/// all gives the forms of names in lower case. One that is also a word of today
/// is there only if the examples hardly ever write it small.
pub fn all(ix: &Index, ex: &Examples) -> BTreeSet<String> {
	let written = written(ex);
	let today = |w: &str| -> Vec<Rec> {
		let all = ix.analyse(w);
		all.iter().filter_map(|a| ix.rec(a.id)).filter(|r| r.source <= WIKT && !starts_upper(r.lemma)).collect()
	};
	let mut out = BTreeSet::new();
	let places = PLACES.lines().filter(|l| !l.starts_with('#')).flat_map(str::split_whitespace).collect();
	for (class, names) in sections().chain([("paikka", places)]) {
		// "Kalliomäki" is a surname and a hill.
		let place = class == "kunta" || class == "paikka";
		let fits = |w: &String| today(w).is_empty() && written.get(w).is_none_or(|n| n.is_name(0, 1)) && (place || !ix.compound(w));
		out.extend(names.iter().flat_map(|n| forms_of(ix, &norm(n))).filter(fits));
	}
	let seen = written.iter().filter(|(w, n)| {
		n.is_name(2, 5) && !w.contains('-') && {
			let all = today(w);
			all.is_empty() || n.is_name(8, 50) && !all.iter().any(Rec::is_verb)
		}
	});
	out.extend(seen.map(|x| x.0.clone()));
	out.retain(|w| runes(w) > 2);
	out
}
