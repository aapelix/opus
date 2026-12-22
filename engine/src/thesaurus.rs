use std::borrow::Cow;
use std::rc::Rc;

use crate::App;
use crate::blob::{Got, every};
use crate::corpus::Ex;
use crate::dict::{Analysis, Map};
use crate::morph::*;
use crate::text::{match_case, norm, sort, tokens, unique, utf16, words};
use crate::words::Saying;

const MOST_SYNONYMS: usize = 12;
const MOST_SAYINGS: usize = 5;
const MOST_EXAMPLES: usize = 3;

#[derive(PartialEq)]
pub struct Synonym {
	pub lemma: &'static str,
	pub forms: Vec<String>,
	pub register: Vec<&'static str>,
}

#[derive(PartialEq)]
pub struct Reading {
	pub lemma: &'static str,
	pub def: &'static str,
	pub synonyms: Vec<Synonym>,
}

pub struct Mark {
	pub start: usize,
	pub end: usize,
	pub synonyms: bool,
	pub sayings: bool,
}

pub struct Suggestions {
	pub readings: Vec<Reading>,
	pub meant: Vec<Saying>,
	pub sayings: Vec<Saying>,
	pub examples: Vec<Ex>,
}

impl App {
	/// is_empty_word is true of words that say little on their own.
	pub fn is_empty_word(&self, id: u32) -> bool {
		self.ix.rec(id).is_none_or(|r| r.has(PRON | CONJ | NEG | PREP | POSTP) || ["olla", "jokin", "joku"].contains(&r.lemma))
	}

	fn lemmas(&self, word: &str) -> Vec<Cow<'static, str>> {
		let found = self.ix.analyse(word);
		if found.iter().any(|a| self.is_empty_word(a.id)) {
			return Vec::new();
		}
		let mut out: Vec<_> = found.iter().filter_map(|a| self.ix.rec(a.id)).map(|r| norm(r.lemma)).collect();
		sort(&mut out, |a, b| a.cmp(b));
		out.dedup();
		out
	}

	/// meanings gives the lemmas of a word that the meanings of sayings have.
	fn meanings(&self, lemmas: &[Cow<str>]) -> Vec<usize> {
		lemmas.iter().filter_map(|l| self.words.meaning(l)).collect()
	}

	/// inflect puts another word in the form that a is in, in up to three ways.
	pub fn inflect(&self, other: &str, pos: u16, a: &Analysis) -> Vec<String> {
		let mut pre = "";
		let mut ids = self.ix.by_lemma(other);
		if ids.is_empty() {
			let parts = self.ix.parts_of_unknown(other);
			let Some((last, p)) = parts.last().and_then(|l| Some((l.lemma, other.strip_suffix(l.lemma)?))) else { return Vec::new() };
			(pre, ids) = (p, self.ix.by_lemma(last));
		}
		let mut out = Vec::new();
		for id in ids {
			let Some(r) = self.ix.rec(id) else { continue };
			if r.pos != 0 && pos != 0 && !r.has(pos) {
				continue;
			}
			let all = self.ix.all_forms(id);
			for &t in &a.tags {
				let Some(s) = all.first(t).and_then(|f| spell(&all, t, f, a.endings)) else { continue };
				let s = if pre.is_empty() { s } else { [pre, &s].concat() };
				if out.len() < 3 && !out.contains(&s) {
					out.push(s);
				}
			}
		}
		out
	}

	/// swaps_of gives the forms of a synonym that could stand for word.
	fn swaps_of(&self, synonym: &str, pos: u16, a: &Analysis, key: &str) -> impl Iterator<Item = String> {
		self.inflect(synonym, pos, a).into_iter().filter(move |f| norm(f) != key)
	}

	fn has_synonyms(&self, word: &str) -> bool {
		let key = norm(word);
		self.ix.analyse(word).iter().filter(|a| !self.is_empty_word(a.id)).any(|a| {
			let Some(r) = self.ix.rec(a.id) else { return false };
			let own = norm(r.lemma);
			self.words.synonyms(a.id).iter().any(|s| norm(s) != own && self.swaps_of(s, r.pos, a, &key).next().is_some())
		})
	}

	fn readings(&self, word: &str) -> Vec<Reading> {
		let key = norm(word);
		let mut out: Vec<Reading> = Vec::new();
		for a in self.ix.analyse(word).iter().filter(|a| !self.is_empty_word(a.id)) {
			let Some(r) = self.ix.rec(a.id) else { continue };
			let mut synonyms: Vec<Synonym> = Vec::new();
			for lemma in self.words.synonyms(a.id) {
				if norm(lemma) == norm(r.lemma) || synonyms.iter().any(|x| x.lemma == lemma) {
					continue;
				}
				let forms: Vec<_> = self.swaps_of(lemma, r.pos, a, &key).map(|f| match_case(word, &f)).collect();
				if !forms.is_empty() {
					let register = self.defs.of(&self.ix, lemma).map_or(Vec::new(), |d| d.register);
					synonyms.push(Synonym { lemma, forms, register });
				}
			}
			sort(&mut synonyms, |a, b| b.register.is_empty().cmp(&a.register.is_empty()));
			synonyms.truncate(MOST_SYNONYMS);
			let reading = Reading { lemma: r.lemma, def: self.defs.get(a.id).map_or("", |d| d.text), synonyms };
			if !out.contains(&reading) {
				out.push(reading);
			}
		}
		sort(&mut out, |a, b| a.synonyms.is_empty().cmp(&b.synonyms.is_empty()));
		out
	}

	/// meaning_of finds sayings that mean what word does in a sentence. Both
	/// are given as meanings.
	fn meaning_of(&self, word: &[usize], sentence: &[usize]) -> Vec<usize> {
		let mut found = Vec::new();
		for &l in word {
			for (i, k) in self.words.meant_by(l) {
				let c = self.words.saying(i).clause(k);
				let missing = c.words.iter().filter(|w| !w.iter().any(|l| sentence.contains(l))).count();
				let close = missing == 1 && c.words.len() == 2 && c.headed && c.words[0].iter().any(|l| word.contains(l));
				if missing == 0 || close {
					found.push((missing, usize::MAX - c.words.len(), i));
				}
			}
		}
		sort(&mut found, |a, b| a.cmp(b));
		let mut out = unique(found.into_iter().map(|f| f.2).collect());
		out.truncate(MOST_SAYINGS);
		out
	}

	/// marks finds the words of a text that something could stand for. Places
	/// are counted as JavaScript does.
	pub fn marks(&self, text: &str) -> Vec<Mark> {
		type Known = (bool, Rc<[usize]>);
		let mut known: Map<&str, Known> = Map::default();
		let mut out = Vec::new();
		let mut at = 0;
		for sentence in text.split_inclusive(['.', '!', '?', '\n']) {
			let spans = words(sentence);
			let found: Vec<Known> = spans
				.iter()
				.map(|&(a, b)| {
					let w = &sentence[a..b];
					known.entry(w).or_insert_with(|| (self.has_synonyms(w), self.meanings(&self.lemmas(w)).into())).clone()
				})
				.collect();
			let all: Vec<usize> = found.iter().flat_map(|f| f.1.iter().copied()).collect();
			let mut done = 0;
			for (&(a, b), (synonyms, own)) in spans.iter().zip(&found) {
				let start = at + utf16(&sentence[done..a]);
				at = start + utf16(&sentence[a..b]);
				done = b;
				let sayings = !self.meaning_of(own, &all).is_empty();
				if *synonyms || sayings {
					out.push(Mark { start, end: at, synonyms: *synonyms, sayings });
				}
			}
			at += utf16(&sentence[done..]);
		}
		out
	}

	/// suggest gives what could stand for a word of a sentence.
	pub fn suggest(&self, sentence: &str, word: &str) -> Got<Suggestions> {
		let bags: Vec<_> = words(sentence).into_iter().map(|(a, b)| self.lemmas(&sentence[a..b])).collect();
		let own = self.lemmas(word);
		let readings = self.readings(word);
		let near: Vec<_> = bags.iter().flat_map(|b| self.meanings(b)).collect();
		let meant = self.meaning_of(&self.meanings(&own), &near);
		let names = unique(readings.iter().map(|r| norm(r.lemma)).collect());
		let mut sayings = unique(names.iter().flat_map(|n| self.words.sayings_of(n)).collect());
		sayings.retain(|i| !meant.contains(i));
		sayings.truncate(MOST_SAYINGS);

		let around: Vec<_> = bags.into_iter().flatten().filter(|l| !own.contains(l)).collect();
		let mut known: Map<String, bool> = Map::default();
		let mut found = Vec::new();
		for x in every(&names, |n| self.ex.of(n))?.into_iter().flatten() {
			let common = tokens(&x.text)
				.filter(|w| {
					if let Some(&near) = known.get(&**w) {
						return near;
					}
					let near = self.lemmas(w).iter().any(|l| around.contains(l));
					known.insert(w.to_string(), near);
					near
				})
				.count();
			found.push((common, x));
		}
		sort(&mut found, |a, b| b.0.cmp(&a.0));
		let of = |is: Vec<usize>| is.into_iter().map(|i| self.words.saying(i)).collect();
		let examples = found.into_iter().take(MOST_EXAMPLES).map(|x| x.1).collect();
		Ok(Suggestions { readings, meant: of(meant), sayings: of(sayings), examples })
	}

	/// pos_of gives all that a lemma can be.
	pub fn pos_of(&self, lemma: &str) -> u16 {
		self.ix.by_lemma(lemma).into_iter().filter_map(|id| self.ix.rec(id)).fold(0, |p, r| p | r.pos)
	}
}
