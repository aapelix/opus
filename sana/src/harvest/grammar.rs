//! Learns where in a sentence each class of word stands, to tell apart words
//! that are written the same.

use std::collections::HashMap;
use std::rc::Rc;

use engine::dict::{Index, Map};
use engine::morph::*;
use engine::text::{norm, sort};

pub const NOUN: u8 = 1;
pub const ADJECTIVE: u8 = 2;
pub const ACTION: u8 = 4;
pub const NUMBER: u8 = 8;
pub const PARTICLE: u8 = 16;

/// LEAD is how much better the best class must be than the next.
const LEAD: f32 = 3.0;
/// SEEN is how often a form must have been read to be judged.
const SEEN: u32 = 150;

pub fn classes(pos: u16) -> u8 {
	[(SUBST | ABBR, NOUN), (ADJ, ADJECTIVE), (VERB | NEG, ACTION), (NUM, NUMBER), (ADV | INTERJ | PRON | CONJ | PREP | POSTP, PARTICLE)]
		.iter()
		.filter(|x| pos & x.0 != 0)
		.fold(0, |c, x| c | x.1)
}

type Shape = u32;
const START: Shape = 0;
const END: Shape = 1;
const COMMA: Shape = 2;
const UNKNOWN: Shape = 3;
const NAME: Shape = 4;
const DIGITS: Shape = 5;
const FIRST: Shape = 10;

struct Reading {
	id: u32,
	class: u8,
	form: Shape,
}

struct Word {
	shape: Shape,
	readings: Vec<Reading>,
}

pub struct Entry {
	pub id: u32,
	pub classes: u8,
}

pub struct Grammar<'a> {
	ix: &'a Index,
	names: HashMap<String, Shape>,
	words: HashMap<String, Rc<Word>>,
	/// seen counts the shapes at each of the four places around a form.
	seen: Map<(u8, Shape, u8, Shape), u32>,
	total: Map<(u8, Shape), u32>,
}

fn alnum(c: char) -> bool {
	c.is_alphanumeric()
}

/// pieces gives the words and the marks between them.
fn pieces(text: &str) -> Vec<&str> {
	let mut out = Vec::new();
	let mut start = None;
	for (i, c) in text.char_indices().chain([(text.len(), ' ')]) {
		match start {
			None if alnum(c) || c == '-' => start = Some(i),
			Some(from) if !alnum(c) && c != '-' => {
				out.extend(Some(text[from..i].trim_matches('-')).filter(|s| !s.is_empty()));
				start = None;
			}
			_ => {}
		}
		if ",;:()–—.!?\"”".contains(c) {
			out.push(&text[i..i + c.len_utf8()]);
		}
	}
	out
}

fn first(s: &str) -> char {
	s.chars().next().unwrap()
}

pub fn ln(x: f32) -> f32 {
	(x as f64).ln() as f32
}

impl<'a> Grammar<'a> {
	pub fn new(ix: &'a Index) -> Grammar<'a> {
		Grammar { ix, names: HashMap::new(), words: HashMap::new(), seen: Map::default(), total: Map::default() }
	}

	fn name(&mut self, s: String) -> Shape {
		let n = self.names.len() as Shape + FIRST;
		*self.names.entry(s).or_insert(n)
	}

	fn word(&mut self, w: &str) -> Rc<Word> {
		let key = norm(w);
		if let Some(x) = self.words.get(&*key) {
			return x.clone();
		}
		let (mut readings, mut parts, mut empty) = (Vec::new(), Vec::new(), false);
		for a in self.ix.analyse(&key).iter() {
			let r = self.ix.rec(a.id).unwrap();
			let mut tags: Vec<_> = a.tags.iter().map(|t| [t.form.name(), t.case.name()].concat()).collect();
			tags.sort_unstable();
			tags.dedup();
			let form = tags.join("/") + if a.endings.possessive.is_empty() { "" } else { "+own" };
			let class = classes(r.pos);
			empty |= self.ix.is_empty_word(a.id);
			parts.push(format!("{class} {form}"));
			let l = r.lemma;
			let ordinal = l.ends_with('s') && !l.ends_with("yks") && l != "kaks" || l.ends_with("nen") || l.ends_with("ka");
			readings.push(Reading { id: a.id, class: if class == NUMBER && ordinal { 0 } else { class }, form: self.name(form) });
		}
		parts.sort_unstable();
		parts.dedup();
		let shape = match parts.len() {
			_ if empty => self.name(key.to_string()),
			1..=3 => self.name(parts.join("|")),
			_ => UNKNOWN,
		};
		let x = Rc::new(Word { shape, readings });
		self.words.insert(key.into_owned(), x.clone());
		x
	}

	fn shape(&mut self, p: &[&str], at: Option<usize>) -> Shape {
		let Some(at) = at else { return START };
		let Some(w) = p.get(at) else { return END };
		match first(w) {
			'.' | '!' | '?' => END,
			c if !alnum(c) => COMMA,
			c if c.is_numeric() => DIGITS,
			c if c.is_uppercase() && at > 0 => NAME,
			_ => self.word(w).shape,
		}
	}

	fn around(&mut self, p: &[&str], at: usize) -> [Shape; 4] {
		[at.checked_sub(2), at.checked_sub(1), Some(at + 1), Some(at + 2)].map(|i| self.shape(p, i))
	}

	/// read learns from the words that can only be read in one way.
	pub fn read(&mut self, text: &str) {
		let p = pieces(text);
		for (at, w) in p.iter().enumerate() {
			let c = first(w);
			if !c.is_alphabetic() || at > 0 && c.is_uppercase() {
				continue;
			}
			let word = self.word(w);
			let Some(&Reading { class, form, .. }) = word.readings.first() else { continue };
			if class.count_ones() != 1 || word.readings.iter().any(|x| x.class != class || x.form != form) {
				continue;
			}
			for (place, s) in self.around(&p, at).into_iter().enumerate() {
				*self.seen.entry((class, form, place as u8, s)).or_default() += 1;
			}
			*self.total.entry((class, form)).or_default() += 1;
		}
	}

	/// class tells what surface is in the text, if it is clear.
	pub fn class(&mut self, text: &str, surface: &str, entries: &[Entry]) -> Option<u8> {
		let p = pieces(text);
		let at = p.iter().position(|w| norm(w) == surface)?;
		let around = self.around(&p, at);
		let word = self.word(surface);
		let mut scores: Vec<(f32, u8)> = Vec::new();
		for class in [NOUN, ADJECTIVE, ACTION, NUMBER, PARTICLE] {
			let mut best: Option<f32> = None;
			for e in entries.iter().filter(|e| e.classes & class != 0) {
				let Some(r) = word.readings.iter().find(|r| r.id == e.id) else { continue };
				let total = *self.total.get(&(class, r.form)).filter(|&&n| n >= SEEN)?;
				let mut s = 0.0;
				for (place, (shape, weight)) in around.iter().zip([0.5, 1.0, 1.0, 0.5]).enumerate() {
					let n = self.seen.get(&(class, r.form, place as u8, *shape)).copied().unwrap_or(0) as f32;
					s += weight * ln((n + 0.3) / (total as f32 + 300.0));
				}
				best = Some(best.map_or(s, |b| b.max(s)));
			}
			scores.extend(best.map(|s| (s, class)));
		}
		sort(&mut scores, |a, b| b.0.total_cmp(&a.0));
		let class = match scores[..] {
			[x] => return Some(x.1),
			[a, b, ..] if a.0 - b.0 >= LEAD => a.1,
			_ => return None,
		};
		let clear = !scores.iter().any(|s| s.1 == NUMBER) || (class == NUMBER) == self.counted(&p, at);
		clear.then_some(class)
	}

	/// counted reports whether a number stands here: next to another, or
	/// before what it counts.
	fn counted(&self, p: &[&str], at: usize) -> bool {
		let number = |w: &&str| first(w).is_numeric() || self.ix.lookup(w).into_iter().any(|id| self.ix.rec(id).is_some_and(|r| r.has(NUM)));
		let partitive = |w: &str| self.ix.analyse(w).iter().flat_map(|a| &a.tags).any(|t| t.form == PAR_SG || t.case == PAR_SG);
		p.get(at + 1).is_some_and(|w| partitive(w) || number(w)) || at > 0 && number(&p[at - 1])
	}
}
