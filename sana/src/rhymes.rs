//! Finds the words that rhyme.

use std::collections::{HashMap, HashSet};

use engine::dict::Index;
use engine::morph::syllable_vowel;
use engine::text::norm;

use crate::examples::Examples;
use crate::files::{Dict, chunks, each};
use crate::lexicon::is_prefix;
use crate::syllables;

const COMMON: usize = 3;
const MOST: usize = 100;

/// Syllable is the numbers of a syllable and of its rime, which starts with
/// its first vowel.
type Syllable = (u32, u32);
const NONE: u32 = u32::MAX;

/// key is the rime of the syllable n from the end, and the one after it.
fn key(syl: &[Syllable], n: usize) -> Option<(u32, u32)> {
	let rime = syl.get(n.checked_sub(1)?)?.1;
	(rime != NONE).then_some((rime, if n == 2 { syl[0].0 } else { NONE }))
}

struct Word {
	lemma: &'static str,
	/// syl holds the syllables, the last one first.
	syl: Vec<Syllable>,
	head: usize,
	common: bool,
	/// tails are the words that this one is a compound of, if it ends in them.
	tails: Vec<u32>,
}

/// Rhymes has the words by their last two rhyming syllables, or their only
/// one. A key is a rime and the syllable after it.
#[derive(Default)]
pub struct Rhymes {
	words: Vec<Word>,
	number: HashMap<String, u32>,
	rimes: Vec<u32>,
	by: HashMap<(u32, u32), Vec<u32>>,
}

pub struct Group {
	pub syllables: usize,
	pub words: Vec<&'static str>,
}

fn clean(s: &str) -> String {
	norm(s).replace(['-', '\'', '’', ' '], "")
}

impl Rhymes {
	pub fn build(dict: Dict, ex: &Examples) -> Rhymes {
		let ix = dict.index();
		let mut seen = HashSet::new();
		let ids: Vec<u32> = (0..ix.n as u32)
			.filter(|&id| {
				let lemma = ix.rec(id).unwrap().lemma;
				!is_prefix(lemma) && !lemma.contains(' ') && seen.insert(norm(lemma))
			})
			.collect();
		let some = chunks(&ids);
		let read = |ix: &mut Index, i: usize| some[i].iter().filter_map(|&id| Some((id, syllables::of(ix, id)?))).collect::<Vec<_>>();
		let mut out = Rhymes::default();
		for (id, (s, head)) in each(some.len(), || dict.index(), read).into_iter().flatten() {
			let syl: Vec<_> = s.iter().rev().map(|x| out.add(clean(x))).collect();
			let Some(key) = key(&syl, syl.len().min(2)) else { continue };
			out.by.entry(key).or_default().push(out.words.len() as u32);
			let lemma = ix.rec(id).unwrap().lemma;
			out.words.push(Word { lemma, syl, head, common: ex.of(lemma).len() >= COMMON, tails: Vec::new() });
		}
		let at: HashMap<_, _> = out.words.iter().enumerate().map(|(i, w)| (norm(w.lemma), i as u32)).collect();
		let tails = each(
			out.words.len(),
			|| dict.index(),
			|ix, i| {
				let l = norm(out.words[i].lemma);
				let tail = |(i, _)| at.get(&l[i..]).copied().filter(|_| !ix.lookup(&l[..i]).is_empty());
				l.char_indices().skip(3).filter_map(tail).collect()
			},
		);
		out.words.iter_mut().zip(tails).for_each(|(w, t)| w.tails = t);
		out
	}

	fn add(&mut self, s: String) -> Syllable {
		if let Some(&n) = self.number.get(&s) {
			return (n, self.rimes[n as usize]);
		}
		let n = self.rimes.len() as u32;
		self.rimes.push(NONE);
		self.number.insert(s.clone(), n);
		// A rime is a syllable too, and its own rime.
		if let Some(i) = s.find(syllable_vowel) {
			self.rimes[n as usize] = self.add(s[i..].to_string()).0;
		}
		(n, self.rimes[n as usize])
	}

	fn get(&self, s: &str) -> Syllable {
		let of = |s: &str| self.number.get(s).copied().unwrap_or(NONE);
		(of(s), s.find(syllable_vowel).map_or(NONE, |i| of(&s[i..])))
	}

	/// rhyming counts the syllables that rhyme, from the first sound of the
	/// last one that differs.
	fn rhyming(a: &[Syllable], b: &[Syllable]) -> usize {
		let same = a.iter().zip(b).take_while(|(a, b)| a.0 == b.0 && a.0 != NONE).count();
		match (a.get(same), b.get(same)) {
			(Some(a), Some(b)) if a.1 == b.1 && a.1 != NONE => same + 1,
			_ => 0,
		}
	}

	/// of finds the rhymes of a word with these syllables, the longest first.
	pub fn of(&self, (s, head): &(Vec<String>, usize)) -> Vec<Group> {
		let syl: Vec<_> = s.iter().rev().map(|x| self.get(&clean(x))).collect();
		let one = if *head == 1 { key(&syl, 1) } else { None };
		let rhyme = |w: &Word| Some(Rhymes::rhyming(&syl, &w.syl)).filter(|&n| n > 0 && (w.head == w.syl.len() || n > w.head && w.head != *head));
		let mut found = Vec::new();
		for &i in key(&syl, 2).into_iter().chain(one).filter_map(|k| self.by.get(&k)).flatten() {
			let w = &self.words[i as usize];
			if let Some(n) = rhyme(w) {
				found.push((!n, !w.common, w.syl.len().abs_diff(syl.len()), i));
			}
		}
		found.sort_unstable();
		found
			.chunk_by(|a, b| a.0 == b.0)
			.filter_map(|same| {
				let n = !same[0].0;
				// A compound of another rhyme adds nothing.
				let compound = |w: &&Word| w.tails.iter().any(|&t| rhyme(&self.words[t as usize]) == Some(n));
				let all = same.iter().map(|f| &self.words[f.3 as usize]).filter(|w| !compound(w));
				let words: Vec<_> = all.map(|w| w.lemma).take(MOST).collect();
				(!words.is_empty()).then_some(Group { syllables: n, words })
			})
			.collect()
	}
}

#[cfg(test)]
mod tests {
	use super::*;

	#[test]
	fn rhyming() {
		for (a, b, want) in [
			("ta·lo", "va·lo", 2),
			("yö", "työ", 1),
			("o·pet·ta·ja", "lo·pet·ta·ja", 4),
			("ta·lo", "ki·vi·ta·lo", 0),
			("ta·lo", "ta·lo", 0),
			("ta·lo", "tal·lo", 0),
			("ka·la", "kä·lä", 0),
		] {
			let mut r = Rhymes::default();
			let mut read = |s: &str| s.rsplit('·').map(|x| r.add(x.to_string())).collect::<Vec<_>>();
			let (x, y) = (read(a), read(b));
			assert_eq!(Rhymes::rhyming(&x, &y), want, "{a} {b}");
		}
	}
}
