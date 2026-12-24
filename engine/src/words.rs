//! Reads words.bin, which sana/src/words.rs writes.

use crate::data::{Data, Reader};
use crate::dict::Index;
use crate::fst::Fst;
use crate::text::{norm, runes, sort};

pub struct Words {
	d: Data,
	n: usize,
	names: Fst,
}

pub struct Saying {
	pub phrase: &'static str,
	pub gloss: &'static str,
	pub lemma: &'static str,
	clauses: Reader<'static>,
}

pub struct Clause {
	/// words holds the lemmas each word can be, as places in the meanings.
	pub words: Vec<Vec<usize>>,
	pub headed: bool,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Way {
	Verb,
	Noun,
	Simile,
	Double,
	Fixed,
}

pub struct Idiom {
	pub phrase: Vec<&'static str>,
	pub then: Vec<&'static str>,
	pub like: &'static str,
	pub way: Way,
	pub rude: bool,
}

pub struct Fixed {
	pub then: Vec<&'static str>,
	pub instead: &'static str,
	pub rude: bool,
}

#[derive(Clone, Copy)]
pub struct Lexicon {
	d: Data,
	at: usize,
}

const WEIGHTS: usize = 0;
const NAMES: usize = 1;
const TOP: usize = 2;
const SYNONYMS: usize = 3;
const SAYINGS: usize = 4;
const MEANING: usize = 5;
const OF_WORD: usize = 6;
pub const SHARED: usize = 7;
pub const DARK: usize = 8;
pub const RELAXED: usize = 9;
pub const FORMAL: usize = 10;
pub const RUDE: usize = 11;

impl Words {
	pub fn new(d: Data, n: usize) -> Words {
		Words { d, n, names: Fst::new(&d.0[d.u32(4 * NAMES)..Words::start(d)]) }
	}

	fn part(&self, i: usize) -> usize {
		self.d.u32(4 * i)
	}

	/// start is where the weights and names end in words.bin. They come first.
	pub fn start(d: Data) -> usize {
		d.u32(4 * TOP)
	}

	/// weight says how common an entry is.
	pub fn weight(&self, id: u32) -> u16 {
		if (id as usize) < self.n { self.d.u16(self.part(WEIGHTS) + 2 * id as usize) } else { 0 }
	}

	/// is_name reports whether w, in lower case, is written with a capital.
	pub fn is_name(&self, w: &str) -> bool {
		self.names.get(w).is_some()
	}

	pub fn synonyms(&self, id: u32) -> Vec<&'static str> {
		let at = self.part(SYNONYMS);
		let (mut lo, mut hi) = (0, self.d.u32(at));
		while lo < hi {
			let mid = (lo + hi) / 2;
			let row = at + 4 + 8 * mid;
			match self.d.u32(row).cmp(&(id as usize)) {
				core::cmp::Ordering::Less => lo = mid + 1,
				core::cmp::Ordering::Greater => hi = mid,
				core::cmp::Ordering::Equal => return self.d.read(self.d.u32(row + 4)).strs(),
			}
		}
		Vec::new()
	}

	pub fn saying(&self, i: usize) -> Saying {
		let mut r = self.d.read(self.d.u32(self.part(SAYINGS) + 4 + 4 * i));
		Saying { phrase: r.str(), gloss: r.str(), lemma: r.str(), clauses: r }
	}

	/// meaning finds a lemma among the meanings of sayings.
	pub fn meaning(&self, lemma: &str) -> Option<usize> {
		self.d.find(self.part(MEANING), lemma).map(|x| x.0)
	}

	/// meant_by gives the clauses a lemma is in, each as a saying and which of
	/// its clauses.
	pub fn meant_by(&self, lemma: usize) -> impl Iterator<Item = (usize, usize)> {
		let mut r = self.d.read(self.d.u32(self.part(MEANING) + 4 + 4 * lemma));
		r.str();
		(0..r.num()).map(move |_| (r.num(), r.num()))
	}

	pub fn sayings_of(&self, lemma: &str) -> Vec<usize> {
		self.d.find(self.part(OF_WORD), lemma).map_or(Vec::new(), |mut x| x.1.nums())
	}

	pub fn lexicon(&self, i: usize) -> Lexicon {
		Lexicon { d: self.d, at: self.part(i) }
	}

	/// suggest gives the entries whose lemmas start with q, best first.
	pub fn suggest(&self, ix: &Index, q: &str) -> Vec<u32> {
		let q = norm(q);
		if runes(&q) < 2 {
			return Vec::new();
		}
		if let Some((_, mut r)) = self.d.find(self.part(TOP), &q) {
			return r.nums().into_iter().map(|id| id as u32).collect();
		}
		best(ix, &q, |id| self.weight(id))
	}
}

/// best gives the entries whose lemmas start with q, those of most weight
/// first.
pub fn best(ix: &Index, q: &str, weight: impl Fn(u32) -> u16) -> Vec<u32> {
	const MOST: usize = 8;
	let mut found = Vec::new();
	ix.complete(q, &mut |key, id| {
		let same = (id..).take_while(|&id| ix.rec(id).is_some_and(|r| norm(r.lemma) == key));
		found.push((key != q, u16::MAX - same.map(&weight).max().unwrap_or(0), runes(key), key.to_string(), id));
	});
	sort(&mut found, |a, b| a.cmp(b));
	found.into_iter().take(MOST).map(|x| x.4).collect()
}

impl Saying {
	pub fn clause(&self, k: usize) -> Clause {
		let mut r = self.clauses.clone();
		r.num();
		for _ in 0..k {
			for _ in 0..r.num() / 2 {
				for _ in 0..r.num() {
					r.num();
				}
			}
		}
		let n = r.num();
		Clause { words: (0..n / 2).map(|_| r.nums()).collect(), headed: n % 2 == 1 }
	}
}

impl Lexicon {
	pub fn idioms(self, lemma: &str) -> impl Iterator<Item = Idiom> {
		let found = self.d.find(self.d.u32(self.at), lemma);
		found.into_iter().flat_map(|(_, mut r)| {
			(0..r.num()).map(move |_| {
				let n = r.num();
				let way = [Way::Verb, Way::Noun, Way::Simile, Way::Double, Way::Fixed][n / 2];
				Idiom { rude: n % 2 == 1, way, phrase: r.strs(), then: r.strs(), like: r.str() }
			})
		})
	}

	pub fn fixed(self, word: &str) -> impl Iterator<Item = Fixed> {
		let found = self.d.find(self.d.u32(self.at + 4), word);
		found.into_iter().flat_map(|(_, mut r)| (0..r.num()).map(move |_| Fixed { rude: r.num() == 1, then: r.strs(), instead: r.str() }))
	}
}

pub struct Def {
	pub text: &'static str,
	pub register: Vec<&'static str>,
}

/// Defs are the first definition of each entry, in first.bin.
pub struct Defs(pub Data);

impl Defs {
	pub fn get(&self, id: u32) -> Option<Def> {
		let (at, end) = (self.0.u32(4 * id as usize), self.0.u32(4 * id as usize + 4));
		if at == end {
			return None;
		}
		let mut r = self.0.read(at);
		let mut d = Def { text: r.str(), register: Vec::new() };
		while r.at < end {
			d.register.push(r.str());
		}
		Some(d)
	}

	pub fn of(&self, ix: &Index, lemma: &str) -> Option<Def> {
		ix.by_lemma(lemma).into_iter().find_map(|id| self.get(id))
	}
}
