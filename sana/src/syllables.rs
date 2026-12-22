//! Cuts the words of the dictionary into syllables.

use engine::dict::Index;
use engine::morph::{ABBR, syllables};
use engine::text::{norm, runes, take};

/// seams gives where the parts of a compound start.
fn seams(ix: &Index, word: &str, id: u32, depth: usize) -> Vec<usize> {
	let mut out = Vec::new();
	if depth >= 4 {
		return out;
	}
	let parts = ix.parts_of_entry(id);
	if parts.is_empty() {
		let Some(r) = ix.rec(id).filter(|r| r.cut > 0) else { return out };
		let places = word.char_indices().map(|x| x.0).skip(1).take_while(|&i| i < r.cut);
		let head = places.into_iter().find(|&i| runes(&word[i..]) > 4 && !ix.by_lemma(&word[i..]).is_empty());
		out.push(head.unwrap_or(r.cut));
	}
	let mut at = 0;
	for p in parts {
		at += word[at..].len() - word[at..].trim_start_matches('-').len();
		if !norm(&word[at..]).starts_with(&p.surface) {
			break;
		}
		let part = take(&word[at..], runes(&p.surface));
		out.push(at);
		let (stem, own) = (norm(p.lemma), norm(part));
		if let Some(&id) = ix.by_lemma(p.lemma).first() {
			let inner = seams(ix, &stem, id, depth + 1).into_iter();
			out.extend(inner.filter(|&s| part.is_char_boundary(s) && own.get(..s) == stem.get(..s)).map(|s| at + s));
		}
		at += part.len();
	}
	out.retain(|&s| s > 0 && s < word.len() && word.is_char_boundary(s));
	out.sort_unstable();
	out.dedup();
	out
}

/// of gives the syllables of an entry and how many of them its last part has.
/// Those of an abbreviation can't be told.
pub fn of(ix: &Index, id: u32) -> Option<(Vec<String>, usize)> {
	let r = ix.rec(id)?;
	let word = r.lemma.replace(['\u{2010}', '\u{2011}'], "-");
	if r.has(ABBR) || word.contains(|c: char| !c.is_alphabetic() && !"-'\u{2019} ".contains(c)) {
		return None;
	}
	let mut cuts = if word.len() == r.lemma.len() { seams(ix, &word, id, 0) } else { Vec::new() };
	cuts.extend(word.match_indices(['-', ' ']).map(|x| x.0 + 1));
	cuts.extend([0, word.len()]);
	cuts.sort_unstable();
	cuts.dedup();
	let (mut out, mut head) = (Vec::new(), 0);
	for w in cuts.windows(2) {
		let part = syllables(&word[w[0]..w[1]]);
		head = part.len();
		out.extend(part.into_iter().map(str::to_string));
	}
	Some((out, head))
}
