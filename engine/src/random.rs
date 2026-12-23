//! Draws words, names and sentences at random from random.bin, which
//! sana/src/random writes.

use crate::App;
use crate::data::{Data, Reader};
use crate::morph::*;
use crate::text::upper_first;

/// The kinds of parts a sentence has.
pub const TEXT: usize = 0;
pub const NOUN: usize = 1;
pub const ADJECTIVE: usize = 2;
pub const ACT: usize = 3;
pub const MANNER: usize = 4;
pub const NAME: usize = 5;
pub const GROUP: usize = 6;

/// TAKES is how many things a verb can have or be, each told by a bit.
pub const TAKES: usize = 19;
/// COMPLEMENTS are the bits of what some verbs always have. Those that a verb
/// must have are told again, moved by MUST.
pub const COMPLEMENTS: usize = 0xfff << 3;
pub const MUST: usize = 16;

/// suits is true if a verb that takes something can be where it has needs.
pub fn suits(takes: usize, needs: usize) -> bool {
	needs & !takes == 0 && (takes >> MUST) & COMPLEMENTS & !needs == 0
}

/// SUFFIXES and CLITICS are named in the parts by their places here.
pub const SUFFIXES: [&str; 6] = ["", "ni", "si", "nsa", "mme", "nne"];
pub const CLITICS: [&str; 6] = ["", "kin", "kaan", "ko", "han", "pa"];

/// CLASSES are the classes to draw words from, first those of entries.
pub const CLASSES: [&str; 11] =
	["substantiivi", "adjektiivi", "verbi", "adverbi", "pronomini", "numeraali", "interjektio", "mies", "nainen", "sukunimi", "kunta"];
pub const OF_ENTRIES: usize = 7;
/// LENGTHS are those of a sentence, by its words.
pub const LENGTHS: [&str; 3] = ["lyhyt", "keski", "pitkä"];

const MOST: usize = 50;
const TRIES: usize = 400;

/// Rng is splitmix64.
pub struct Rng(pub u64);

impl Rng {
	pub fn below(&mut self, n: usize) -> usize {
		self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
		let z = self.0;
		let z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
		let z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
		((z ^ (z >> 31)) % n.max(1) as u64) as usize
	}
}

/// List is a list of numbers of the same size, to draw from.
#[derive(Clone, Copy)]
struct List {
	d: Data,
	at: usize,
}

impl List {
	fn len(self) -> usize {
		self.d.u32(self.at)
	}
	fn get(self, i: usize) -> usize {
		self.d.u32(self.at + 4 + 4 * i)
	}
	fn draw(self, r: &mut Rng) -> usize {
		self.get(r.below(self.len()))
	}
	/// read opens what the list has the place of.
	fn read(self, i: usize) -> Reader<'static> {
		self.d.read(self.get(i))
	}
}

/// Random is laid out as lists: the places of the others, in the order of
/// Pool, and their contents.
pub struct Random {
	d: Data,
}

/// Pool names a list.
#[derive(Clone, Copy)]
pub enum Pool {
	/// Known and Rare have the entries or names of a class.
	Known(usize),
	Rare(usize),
	Nouns,
	Adjectives,
	/// Verbs are followed by Takes: what each verb can have with it.
	Verbs,
	Takes,
	Manners,
	/// Names hold their forms from NOM_SG to ABE_SG.
	Names,
	Groups,
	Sentences(usize),
}

impl Pool {
	pub const COUNT: usize = 2 * CLASSES.len() + 7 + LENGTHS.len();

	pub fn place(self) -> usize {
		let after = 2 * CLASSES.len();
		match self {
			Pool::Known(i) => 2 * i,
			Pool::Rare(i) => 2 * i + 1,
			Pool::Nouns => after,
			Pool::Adjectives => after + 1,
			Pool::Verbs => after + 2,
			Pool::Takes => after + 3,
			Pool::Manners => after + 4,
			Pool::Names => after + 5,
			Pool::Groups => after + 6,
			Pool::Sentences(i) => after + 7 + i,
		}
	}
}

/// Drawn is a word that was drawn, and its entry if it has one.
pub struct Drawn {
	pub word: String,
	pub id: Option<u32>,
}

/// Part is a part of a sentence. A word has the base form to look it up by,
/// unless it is a name.
pub struct Part {
	pub text: String,
	pub lemma: &'static str,
}

/// Slot is where a word goes, in one form that has all the tags.
struct Slot {
	kind: usize,
	group: usize,
	needs: usize,
	tags: Vec<Tag>,
	endings: Endings,
}

impl Random {
	pub fn new(d: Data) -> Random {
		Random { d }
	}

	fn list(&self, p: Pool) -> List {
		List { d: self.d, at: self.d.u32(4 * p.place()) }
	}
}

fn slot(kind: usize, r: &mut Reader) -> Slot {
	let group = if kind == GROUP { r.num() } else { 0 };
	let needs = if kind == ACT { r.num() } else { 0 };
	let tags = r.nums().chunks(2).map(|t| Tag { form: F::numbered(t[0]), case: F::numbered(t[1]) }).collect();
	let ends = r.num();
	Slot { kind, group, needs, tags, endings: Endings { possessive: SUFFIXES[ends % 8], clitic: CLITICS[ends / 8] } }
}

impl App {
	/// random_words draws up to n different words of a class, or else nouns,
	/// adjectives, verbs and adverbs. Without rare it draws those that most know.
	pub fn random_words(&self, class: &str, rare: bool, n: usize, seed: u64) -> Vec<Drawn> {
		let mut r = Rng(seed);
		let class = CLASSES.iter().position(|c| *c == class);
		let mut out: Vec<Drawn> = Vec::new();
		for _ in 0..TRIES {
			if out.len() >= n.clamp(1, MOST) {
				break;
			}
			// Each class is as likely, as most words are nouns.
			let c = class.unwrap_or_else(|| r.below(4));
			let (known, other) = (self.random.list(Pool::Known(c)), self.random.list(Pool::Rare(c)));
			let i = r.below(known.len() + if rare { other.len() } else { 0 });
			let (list, i) = if i < known.len() { (known, i) } else { (other, i - known.len()) };
			let id = (c < OF_ENTRIES).then(|| list.get(i) as u32);
			let Some(word) = id.map_or_else(|| Some(list.read(i).str()), |id| self.ix.rec(id).map(|r| r.lemma)) else { continue };
			if !out.iter().any(|d| d.word == word) {
				out.push(Drawn { word: word.to_string(), id });
			}
		}
		out
	}

	/// random_sentence draws a sentence of a length, or of any.
	pub fn random_sentence(&self, length: &str, seed: u64) -> Vec<Part> {
		let mut r = Rng(seed);
		let length = LENGTHS.iter().position(|l| *l == length);
		let mut lists: Vec<List> = (0..LENGTHS.len()).map(|i| self.random.list(Pool::Sentences(i))).collect();
		if let Some(i) = length {
			lists = vec![lists[i]];
		}
		(0..TRIES)
			.find_map(|_| {
				let list = lists[r.below(lists.len())];
				let i = r.below(list.len());
				self.fill(list.read(i), &mut r)
			})
			.unwrap_or_default()
	}

	/// fill puts words in the places of a sentence, no word twice.
	fn fill(&self, mut s: Reader<'static>, r: &mut Rng) -> Option<Vec<Part>> {
		let mut out: Vec<Part> = Vec::new();
		for _ in 0..s.num() {
			let kind = s.num();
			if kind == TEXT {
				out.push(Part { text: s.str().to_string(), lemma: "" });
				continue;
			}
			let slot = slot(kind, &mut s);
			let part = (0..TRIES)
				.filter_map(|_| self.word(&slot, r))
				.find(|p| !out.iter().any(|o| o.lemma == p.lemma && !p.lemma.is_empty() || o.text == p.text));
			out.push(part?);
		}
		let first = out.first_mut()?;
		first.text = upper_first(&first.text);
		Some(out)
	}

	/// word draws a word for a slot, or none if what it drew does not fit.
	fn word(&self, slot: &Slot, r: &mut Rng) -> Option<Part> {
		let list = |p| self.random.list(p);
		let id = match slot.kind {
			NOUN => list(Pool::Nouns).draw(r),
			ADJECTIVE => list(Pool::Adjectives).draw(r),
			GROUP => {
				let ids = list(Pool::Groups).read(slot.group).nums();
				ids[r.below(ids.len())]
			}
			ACT => {
				let verbs = list(Pool::Verbs);
				let i = r.below(verbs.len());
				if !suits(list(Pool::Takes).get(i), slot.needs) {
					return None;
				}
				verbs.get(i)
			}
			MANNER => {
				let all = list(Pool::Manners);
				let lemma = all.read(r.below(all.len())).str();
				return Some(Part { text: lemma.to_string(), lemma });
			}
			_ => {
				let all = list(Pool::Names);
				let forms = all.read(r.below(all.len())).strs();
				let case = slot.tags.first()?.form.number() - NOM_SG.number();
				return Some(Part { text: forms.get(case)?.to_string(), lemma: "" });
			}
		} as u32;
		let all = self.ix.all_forms(id);
		let t = *slot.tags.first()?;
		let form = all.first(t)?;
		if !slot.tags.iter().all(|&t| all.of(t).any(|f| f == form)) {
			return None;
		}
		if t.form == INS_PL && !superlative(form, self.ix.rec(id)?.lemma) {
			return None;
		}
		Some(Part { text: spell(&all, t, form, slot.endings)?, lemma: self.ix.rec(id)?.lemma })
	}
}

/// superlative is true if the plural "in" form of an adjective is also its
/// superlative, as "suurin" but not "vanhoin".
fn superlative(form: &str, lemma: &str) -> bool {
	!(lemma.ends_with('a') && form.ends_with("oin") || lemma.ends_with("is") || lemma == "pitkä" || lemma == "hyvä")
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn pools_have_their_own_places() {
		let classes = (0..CLASSES.len()).flat_map(|i| [Pool::Known(i), Pool::Rare(i)]);
		let others = [Pool::Nouns, Pool::Adjectives, Pool::Verbs, Pool::Takes, Pool::Manners, Pool::Names, Pool::Groups];
		let all = classes.chain(others).chain((0..LENGTHS.len()).map(Pool::Sentences));
		assert!(all.map(Pool::place).eq(0..Pool::COUNT));
	}

	#[test]
	fn draws_are_even() {
		let mut r = Rng(1);
		let mut n = [0; 5];
		(0..5000).for_each(|_| n[r.below(5)] += 1);
		assert!(n.iter().all(|n| (900..1100).contains(n)), "{n:?}");
	}
}
