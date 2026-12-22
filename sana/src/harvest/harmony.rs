//! Learns which words take other vowels than their letters suggest.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use engine::morph::{Forms, is_back};
use engine::text::{norm, runes};
use serde::Deserialize;

use crate::files::{Dict, Res, lines, read};

#[derive(Deserialize)]
struct Text {
	text: String,
}

fn counts(files: &[String]) -> Res<HashMap<String, u32>> {
	let mut out = HashMap::new();
	for file in files {
		for l in lines(read(file)?).filter_map(|l| serde_json::from_slice::<Text>(l).ok()) {
			for w in l.text.split(|c: char| !c.is_alphabetic() && c != '\'').filter(|w| runes(w) > 3) {
				*out.entry(w.to_lowercase()).or_default() += 1;
			}
		}
	}
	Ok(out)
}

/// only_vowels is true of forms that differ by harmony alone.
fn only_vowels(x: &str, y: &str) -> bool {
	const PAIRS: [(char, char); 3] = [('a', 'ä'), ('o', 'ö'), ('u', 'y')];
	let pair = |(a, b)| a == b || PAIRS.contains(&(a, b)) || PAIRS.contains(&(b, a));
	x != y && runes(x) == runes(y) && x.chars().zip(y.chars()).all(pair)
}

/// learn prints the words that texts use with the other vowels, and those
/// that end in one.
pub fn learn(dir: &Path, files: &[String]) -> Res<()> {
	let (ix, counts) = (Dict::open(dir)?.index(), counts(files)?);
	let count = |s: &str| counts.get(&*norm(s)).copied().unwrap_or(0);
	// Each has its vowels, how often they are used, and how often the others.
	let mut out: BTreeSet<(String, bool, u32, u32)> = BTreeSet::new();
	let (mut done, mut unseen) = (HashSet::new(), Vec::new());
	for id in 0..ix.n as u32 {
		let r = ix.rec(id).unwrap();
		let (front, head) = r.lemma.split_at(r.cut);
		let compound = r.cut > 0 && is_back(r.lemma) != ix.tables.harmony(head);
		let (front, guess) = if compound { (front, ix.tables.harmony(head)) } else { ("", is_back(head)) };
		let key = [front, head].concat();
		if head.contains(char::is_uppercase) || !done.insert(key.clone()) || !guess && head.contains(['ä', 'ö']) {
			continue;
		}
		let (mut so, mut other, mut forms) = (0, 0, 0);
		for &s in r.specs.iter().filter(|s| (1..99).contains(&s.tn)) {
			let [a, b] = [guess, !guess].map(|back| {
				let mut out = Forms::new(front);
				ix.tables.forms(head, s, back, &mut out);
				out
			});
			for ((_, x), (_, y)) in a.iter().zip(b.iter()) {
				if only_vowels(x, y) && ix.lookup(y).iter().all(|&o| o == id) {
					let n = count(y);
					so += count(x);
					other += n;
					forms += (n > 0) as u32;
				}
			}
		}
		if forms >= 2 && other > 3 * so {
			out.insert((key, !guess, other, so));
		} else if guess && so == 0 && !compound {
			unseen.push(key);
		}
	}
	let tail = |w: &String| {
		let known = |(x, t): &(&str, &str)| {
			runes(t) >= 4 && !t.contains(['a', 'o', 'u', 'ä', 'ö', 'y']) && !ix.by_lemma(t).is_empty() && !ix.lookup(x).is_empty()
		};
		w.char_indices().filter(|x| x.0 >= 3).map(|(i, _)| w.split_at(i)).find(known).map(|x| x.1.to_string())
	};
	let tails: Vec<_> = out.iter().filter(|h| !h.1).filter_map(|h| tail(&h.0)).collect();
	let learned: HashSet<_> = out.iter().map(|h| h.0.clone()).collect();
	for w in unseen {
		let front = tails.iter().find_map(|t| w.strip_suffix(&**t));
		if front.is_some_and(|f| runes(f) >= 3) && !learned.contains(&w) {
			out.insert((w, false, 0, 0));
		}
	}
	for (word, back, so, other) in out {
		println!("{word} {}", if back { "a" } else { "ä" });
		eprintln!("{word}: {so} against {other}");
	}
	Ok(())
}
