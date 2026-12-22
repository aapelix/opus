//! Counts letters, words and sentences in the dictionary and in the examples.

use std::collections::{BTreeMap, HashMap, HashSet};

use engine::dict::{Index, WIKT};
use engine::morph::syllables;
use engine::text::{is_word, lower, norm, runes};

use crate::browse::{kind_of, plain};
use crate::examples::{Ex, Examples};
use crate::files::{chunks, digest, each};

pub const ALPHABET: &str = "abcdefghijklmnopqrstuvwxyzåäö";
pub const VOWELS: &str = "aeiouyäöå";
const LETTERS: usize = 29;
const TOP: usize = 20;
const LONG_WORD: usize = 20;
const LONG_LEMMA: usize = 25;
const LONG_LINE: usize = 40;

pub type Counts = Vec<(String, usize)>;

#[derive(Clone, Copy, Default)]
pub struct Source {
	pub sentences: usize,
	pub words: usize,
	pub chars: usize,
}

pub struct Record {
	pub name: &'static str,
	pub unit: &'static str,
	pub word: String,
	pub n: usize,
}

/// Stats counts each example once and the words of today's Finnish. The last
/// place of each list of lengths has the longer ones too.
#[derive(Default)]
pub struct Stats {
	pub all: Source,
	pub lemmas: usize,
	pub lemma_chars: usize,
	pub letter: Counts,
	pub double: Counts,
	pub pair: Counts,
	pub word: Counts,
	pub first: Counts,
	pub end: Counts,
	pub start: Counts,
	pub word_len: Vec<usize>,
	pub lemma_len: Vec<usize>,
	pub sentence_len: Vec<usize>,
	/// harmony counts words with back, front, only neutral and both vowels.
	pub harmony: [usize; 4],
	pub sources: Vec<(&'static str, Source)>,
	pub records: Vec<Record>,
}

/// SOURCES have their kinds in browse.
const SOURCES: [(&str, usize); 6] = [("Kirjat", 2), ("Sananlaskut", 1), ("Eduskunta", 4), ("Finlex", 5), ("Wikipedia", 6), ("Tatoeba", 7)];

fn place(c: char) -> Option<usize> {
	match c {
		'a'..='z' => Some(c as usize - 'a' as usize),
		'å' => Some(26),
		'ä' => Some(27),
		'ö' => Some(28),
		_ => None,
	}
}

fn vowel(c: char) -> bool {
	VOWELS.contains(c)
}

fn consonant(c: char) -> bool {
	place(c).is_some() && !vowel(c)
}

fn bucket(h: &mut [usize], n: usize) {
	h[n.min(h.len() - 1)] += 1;
}

type Tally = HashMap<String, usize>;

fn add(m: &mut Tally, k: &str, n: usize) {
	match m.get_mut(k) {
		Some(x) => *x += n,
		None => _ = m.insert(k.to_string(), n),
	}
}

fn ranked(m: impl IntoIterator<Item = (String, usize)>, n: usize) -> Counts {
	let mut out: Vec<_> = m.into_iter().collect();
	out.sort_unstable_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
	out.truncate(n);
	out
}

/// runs gives the length of the longest row of such letters.
fn runs(w: &str, is: fn(char) -> bool) -> usize {
	w.split(|c| !is(c)).map(runes).max().unwrap_or(0)
}

fn palindrome(w: &str) -> bool {
	w.chars().eq(w.chars().rev())
}

fn harmony(w: &str) -> usize {
	match (w.contains(['a', 'o', 'u']), w.contains(['ä', 'ö', 'y'])) {
		(true, true) => 3,
		(true, false) => 0,
		(false, true) => 1,
		_ => 2,
	}
}

/// Part is the counts of some of the examples. double counts pairs of the same
/// letter and pair those of two vowels.
struct Part {
	letters: [usize; LETTERS],
	pairs: [[usize; LETTERS]; LETTERS],
	words: Tally,
	firsts: Tally,
	ends: Tally,
	word_len: Vec<usize>,
	sentence_len: Vec<usize>,
	sources: [Source; SOURCES.len()],
}

impl Default for Part {
	fn default() -> Part {
		Part {
			letters: [0; LETTERS],
			pairs: [[0; LETTERS]; LETTERS],
			words: Tally::new(),
			firsts: Tally::new(),
			ends: Tally::new(),
			word_len: vec![0; LONG_WORD + 1],
			sentence_len: vec![0; LONG_LINE + 1],
			sources: Default::default(),
		}
	}
}

impl Part {
	fn sentence(&mut self, x: &Ex) {
		let text: String = plain(&x.text).chars().map(lower).collect();
		let words: Vec<_> = text.split(|c| !is_word(c)).filter(|w| !w.is_empty()).collect();
		let Some(first) = words.first() else { return };
		add(&mut self.firsts, first, 1);
		bucket(&mut self.sentence_len, words.len());
		let kind = kind_of(&x.source, &x.url);
		let s = &mut self.sources[SOURCES.iter().position(|s| s.1 == kind).unwrap()];
		s.sentences += 1;
		s.words += words.len();
		for w in words {
			let n = runes(w);
			s.chars += n;
			bucket(&mut self.word_len, n);
			add(&mut self.words, w, 1);
			if n >= 5 {
				add(&mut self.ends, &w[engine::text::strip(w, 3).len()..], 1);
			}
			let mut last: Option<usize> = None;
			for c in w.chars() {
				let at = place(c);
				if let Some(i) = at {
					self.letters[i] += 1;
				}
				if let (Some(a), Some(b)) = (last, at) {
					self.pairs[a][b] += 1;
				}
				last = at;
			}
		}
	}

	fn merge(&mut self, p: Part) {
		let sum = |a: &mut [usize], b: &[usize]| a.iter_mut().zip(b).for_each(|(a, b)| *a += b);
		sum(&mut self.letters, &p.letters);
		sum(self.pairs.as_flattened_mut(), p.pairs.as_flattened());
		sum(&mut self.word_len, &p.word_len);
		sum(&mut self.sentence_len, &p.sentence_len);
		for (a, b) in self.sources.iter_mut().zip(p.sources) {
			a.add(b);
		}
		for (a, b) in [(&mut self.words, p.words), (&mut self.firsts, p.firsts), (&mut self.ends, p.ends)] {
			b.into_iter().for_each(|(k, n)| *a.entry(k).or_default() += n);
		}
	}
}

impl Source {
	fn add(&mut self, b: Source) {
		self.sentences += b.sentences;
		self.words += b.words;
		self.chars += b.chars;
	}
}

impl Stats {
	pub fn build(modern: &[Modern], ex: &Examples) -> Stats {
		let some = chunks(&ex.all);
		let mut seen = HashSet::new();
		let texts = each(some.len(), || (), |_, i| some[i].iter().map(|x| digest(plain(&x.text).as_bytes())).collect::<Vec<_>>());
		let fresh: Vec<&Ex> = texts.into_iter().flatten().zip(&ex.all).filter(|(d, _)| seen.insert(*d)).map(|x| x.1).collect();
		let some = chunks(&fresh);
		let mut p = Part::default();
		for part in each(
			some.len(),
			|| (),
			|_, i| {
				let mut p = Part::default();
				some[i].iter().for_each(|x| p.sentence(x));
				p
			},
		) {
			p.merge(part);
		}
		let abc: Vec<char> = ALPHABET.chars().collect();
		let pairs = |same: bool| {
			let all = (0..LETTERS).flat_map(|a| (0..LETTERS).map(move |b| (a, b)));
			let all = all.filter(|&(a, b)| (a == b) == same && (same || vowel(abc[a]) && vowel(abc[b])) && p.pairs[a][b] > 0);
			ranked(all.map(|(a, b)| (String::from_iter([abc[a], abc[b]]), p.pairs[a][b])), TOP)
		};
		let mut s = Stats {
			letter: ranked(abc.iter().zip(p.letters).map(|(c, n)| (c.to_string(), n)), LETTERS),
			double: pairs(true),
			pair: pairs(false),
			word: ranked(p.words, TOP),
			first: ranked(p.firsts, TOP),
			end: ranked(p.ends, TOP),
			word_len: p.word_len,
			sentence_len: p.sentence_len,
			sources: SOURCES.iter().map(|s| s.0).zip(p.sources).collect(),
			..Stats::default()
		};
		p.sources.into_iter().for_each(|x| s.all.add(x));
		s.count(modern);
		s
	}

	fn count(&mut self, modern: &[Modern]) {
		let mut starts = Tally::new();
		let new = |name, unit| Record { name, unit, word: String::new(), n: 0 };
		self.lemma_len = vec![0; LONG_LEMMA + 1];
		self.records = vec![
			new("Pisin sana", "kirjainta"),
			new("Eniten tavuja", "tavua"),
			new("Pisin palindromi", "kirjainta"),
			new("Eniten vokaaleja peräkkäin", "vokaalia"),
			new("Eniten konsonantteja peräkkäin", "konsonanttia"),
		];
		for m in modern {
			let (w, n) = (&m.word, runes(&m.word));
			self.lemmas += 1;
			self.lemma_chars += n;
			bucket(&mut self.lemma_len, n);
			add(&mut starts, engine::text::take(w, 1), 1);
			self.harmony[harmony(w)] += 1;
			if w.contains('-') {
				continue;
			}
			let same = if n > 4 && palindrome(w) { n } else { 0 };
			for (r, n) in self.records.iter_mut().zip([n, m.syllables, same, runs(w, vowel), runs(w, consonant)]) {
				if n > r.n || n == r.n && w.len() < r.word.len() {
					(r.word, r.n) = (w.clone(), n);
				}
			}
		}
		self.start = ranked(starts, LETTERS);
	}
}

/// Modern is a word of today's Finnish, with the classes of all its entries.
pub struct Modern {
	pub word: String,
	pub pos: u16,
	pub syllables: usize,
}

/// modern gives the words in alphabetical order, without those of other
/// letters, phrases and suffixes.
pub fn modern(ix: &Index) -> Vec<Modern> {
	let mut all: BTreeMap<_, u16> = BTreeMap::new();
	for r in (0..ix.n as u32).filter_map(|id| ix.rec(id)).filter(|r| r.source <= WIKT) {
		let w = norm(r.lemma);
		if !w.starts_with('-') && w.chars().all(|c| c == '-' || place(c).is_some()) {
			let key = w.replace('-', "").replace('å', "{").replace('ä', "|").replace('ö', "}");
			*all.entry((key, w)).or_default() |= r.pos;
		}
	}
	all.into_iter().map(|((_, w), pos)| Modern { syllables: syllables(&w).len(), word: w.into_owned(), pos }).collect()
}

/// lists writes a line for each word, by its first letter: the word, its
/// syllables and its classes as the bits in engine::morph.
pub fn lists(modern: &[Modern]) -> Vec<(char, String)> {
	let first = |m: &Modern| m.word.chars().next().unwrap();
	modern
		.chunk_by(|a, b| first(a) == first(b))
		.map(|v| (first(&v[0]), v.iter().map(|m| format!("{}\t{}\t{}\n", m.word, m.syllables, m.pos)).collect()))
		.collect()
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn words() {
		for (w, h, vowels, consonants, same) in [
			("talo", 0, 1, 1, false),
			("kylä", 1, 1, 1, false),
			("tie", 2, 2, 1, false),
			("hääyöaie", 3, 7, 1, false),
			("saippuakauppias", 0, 2, 2, true),
			("ångström", 1, 1, 5, false),
		] {
			assert_eq!((harmony(w), runs(w, vowel), runs(w, consonant), palindrome(w)), (h, vowels, consonants, same), "{w}");
		}
	}

	#[test]
	fn split() {
		let all: Vec<_> = ["aamu", "auto", "äiti", "öljy"].map(|w| Modern { word: w.into(), pos: 1, syllables: 2 }).into();
		let want = [('a', "aamu\t2\t1\nauto\t2\t1\n"), ('ä', "äiti\t2\t1\n"), ('ö', "öljy\t2\t1\n")];
		assert_eq!(lists(&all), want.map(|(c, s)| (c, s.to_string())));
	}
}
