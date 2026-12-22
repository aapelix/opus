//! The remarks that the funny texts are made with, and the topics of words.

use crate::dict::Map;
use crate::morph::F;

/// Traits is a set of what is true of a sentence, each a bit.
pub type Traits = u128;

const NAMED: [&str; 12] = ["kysymys", "huuto", "käsky", "mennyt", "nyt", "toteamus", "minä", "lyhyt", "pitkä", "rento", "juhlava", "törkeä"];

pub const QUESTION: Traits = 1;
pub const SHOUT: Traits = 1 << 1;
pub const COMMAND: Traits = 1 << 2;
pub const PAST: Traits = 1 << 3;
pub const NOW: Traits = 1 << 4;
pub const STATEMENT: Traits = 1 << 5;
pub const SELF: Traits = 1 << 6;
pub const SHORT: Traits = 1 << 7;
pub const LONG: Traits = 1 << 8;
pub const RELAXED: Traits = 1 << 9;
pub const FORMAL: Traits = 1 << 10;
pub const RUDE: Traits = 1 << 11;

pub enum Hole {
	Ways(Vec<&'static str>),
	Range(usize, usize),
	/// Noun is filled with a thing of a topic, any thing if it has none.
	Noun {
		topic: Option<u8>,
		form: F,
		big: bool,
	},
	Deed {
		form: Option<F>,
		big: bool,
	},
}

pub struct Line {
	pub text: &'static str,
	/// tags are the traits it needs, or must not have if false, in order.
	pub tags: Vec<(u8, bool)>,
	/// parts are the text around the holes.
	pub parts: Vec<&'static str>,
	pub holes: Vec<Hole>,
}

/// Topics are those of a word, and which of them hold things.
#[derive(Default)]
pub struct Topics {
	pub all: Vec<u8>,
	pub things: Vec<u8>,
}

pub struct Lines {
	sections: Vec<(&'static str, Vec<Line>)>,
	pub topics: Map<&'static str, Topics>,
	/// known are the traits that are topics.
	pub known: Traits,
	pub death: u8,
	pub name: u8,
	pub person: u8,
	pub family: u8,
}

fn sections(s: &'static str, mut each: impl FnMut(&'static str, &[&'static str], &'static str)) {
	let mut head = Vec::new();
	for l in s.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
		match l.strip_prefix('[') {
			Some(h) => head = h.trim_end_matches(']').split_whitespace().collect(),
			None => each(head[0], &head[1..], l),
		}
	}
}

fn intern(names: &mut Vec<&'static str>, s: &'static str) -> u8 {
	let i = names.iter().position(|n| *n == s).unwrap_or_else(|| {
		names.push(s);
		names.len() - 1
	});
	assert!(i < Traits::BITS as usize);
	i as u8
}

fn hole(names: &[&'static str], s: &'static str) -> Hole {
	if s.contains('|') {
		return Hole::Ways(s.split('|').collect());
	}
	if let Some((a, b)) = s.split_once('-')
		&& let (Ok(a), Ok(b)) = (a.parse(), b.parse())
	{
		return Hole::Range(a, b);
	}
	let (name, form) = s.split_once(':').unwrap_or((s, "nom"));
	let big = crate::text::starts_upper(name);
	let low = crate::text::lower_first(name);
	if low == "teko" {
		return Hole::Deed { form: F::named(form), big };
	}
	let form = F::named(form).or(F::named(&[form, ".sg"].concat())).unwrap();
	let topic = (low != "asia").then(|| names.iter().position(|n| *n == low).unwrap() as u8);
	Hole::Noun { topic, form, big }
}

impl Lines {
	pub fn new() -> Lines {
		let mut names = NAMED.to_vec();
		let mut topics: Map<&'static str, Topics> = Map::default();
		let mut known = 0;
		sections(include_str!("../text/topics.txt"), |name, tags, text| {
			let t = intern(&mut names, name);
			known |= 1 << t;
			for w in text.split_whitespace() {
				let of = topics.entry(w).or_default();
				if tags.contains(&"asia") && !of.things.contains(&t) {
					of.things.push(t);
				}
				if !of.all.contains(&t) {
					of.all.push(t);
				}
			}
		});
		let mut out: Vec<(&'static str, Vec<Line>)> = Vec::new();
		sections(include_str!("../text/lines.txt"), |name, tags, text| {
			let mut line = Line { text, tags: Vec::with_capacity(tags.len()), parts: Vec::new(), holes: Vec::new() };
			for t in tags {
				let no = t.strip_prefix('!');
				line.tags.push((intern(&mut names, no.unwrap_or(t)), no.is_none()));
			}
			let mut rest = text;
			while let Some((before, (h, after))) = rest.split_once('{').and_then(|(b, r)| Some((b, r.split_once('}')?))) {
				line.parts.push(before);
				line.holes.push(hole(&names, h));
				rest = after;
			}
			line.parts.push(rest);
			match out.iter_mut().find(|s| s.0 == name) {
				Some(s) => s.1.push(line),
				None => out.push((name, vec![line])),
			}
		});
		let [death, name, person, family] = ["kuolema", "nimi", "ihminen", "perhe"].map(|s| intern(&mut names, s));
		Lines { sections: out, topics, known, death, name, person, family }
	}

	pub fn section(&self, name: &str) -> &[Line] {
		self.sections.iter().find(|s| s.0 == name).map_or(&[], |s| &s.1)
	}

	pub fn of(&self, w: &str) -> &[u8] {
		self.topics.get(w).map_or(&[], |t| &t.all)
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn lines_are_sound() {
		const RUDE: [&str; 10] = ["perse", "persi", "pask", "pieru", "piere", "helvet", "perkel", "saatan", "jumalaut", "munassa"];
		let mut topics = Vec::new();
		sections(include_str!("../text/topics.txt"), |name, _, _| topics.push(name));
		let mut seen = Vec::new();
		sections(include_str!("../text/lines.txt"), |name, tags, text| {
			assert!(["loppu", "johdanto", "ennen", "jälkeen", "paluu", "pila", "toisto"].contains(&name), "{name}");
			assert!(!seen.contains(&(name, text)), "repeats {text}");
			seen.push((name, text));
			for t in tags.iter().map(|t| t.trim_start_matches('!')) {
				assert!(NAMED.contains(&t) || topics.contains(&t), "unknown tag {t}");
			}
			let rude = RUDE.iter().any(|r| text.to_lowercase().contains(r));
			assert!(!rude || tags.contains(&"törkeä"), "rude without the tag: {text}");
		});
	}
}
