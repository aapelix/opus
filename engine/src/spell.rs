//! Finds misspelled words with the dictionary.

use crate::data::Data;
use crate::dict::{Index, Map, possessive_stems};
use crate::fst::Fst;
use crate::morph::vowel;
use crate::out::{field, json, list};
use crate::text::*;
use crate::words::Words;

/// Issue is a part of a text that seems wrong.
struct Issue {
	start: usize,
	end: usize,
	kind: &'static str,
	fixes: Vec<String>,
}

const MOST_FIXES: usize = 5;
/// How many different unknown words of a text get fixes.
const MOST_FIXED: usize = 40;
/// The most a fix of a capitalised word may cost for it to count as a typo and
/// not a name.
const SURE: usize = 2;

const CLITICS: [&str; 9] = ["kin", "kaan", "kään", "ko", "kö", "han", "hän", "pa", "pä"];
const NO: &str = "en et ei emme ette eivät älä älköön älkäämme älkää älkööt";
const SHORT: &str = "esim jne mm ym yms ks kts ns nk vrt ts tms jms em ao ko huom vs klo puh os ry oy oyj tri prof dos eaa jaa ekr jkr kpl krs alk lk vt ma ti ke to pe la su jäl";

/// is_common is true of words the dictionary lacks.
fn is_common(w: &str) -> bool {
	let ends = ["", "kä", "kö", "hän", "pä", "köhän", "kään"];
	SHORT.split(' ').any(|x| x == w) || ends.iter().filter_map(|e| w.strip_suffix(e)).any(|s| NO.split(' ').any(|x| x == s))
}

#[derive(Clone)]
struct Fix {
	cost: usize,
	word: String,
}

/// Speller checks spelling on its own, in a browser.
pub struct Speller {
	ix: Index,
	words: Words,
}

impl Speller {
	/// new takes the files of pack.
	pub fn new(b: &'static [u8]) -> Speller {
		let mut rest = &b[16..];
		let [entries, postings, forms, weights] = [0, 4, 8, 12].map(|at| {
			let file;
			(file, rest) = rest.split_at(Data(b).u32(at));
			file
		});
		let ix = Index::new(Data(entries), Data(postings), Fst::new(forms), Fst::EMPTY);
		Speller { words: Words::new(Data(weights), ix.n), ix }
	}

	pub fn answer(&self, text: &str) -> String {
		answer(&self.ix, &self.words, text)
	}
}

/// pack joins the files that a Speller needs, after their sizes. Of words.bin
/// it needs only the start.
pub fn pack(entries: &[u8], postings: &[u8], forms: &[u8], words: &'static [u8]) -> Vec<u8> {
	let files = [entries, postings, forms, &words[..Words::start(Data(words))]];
	let sizes = files.iter().flat_map(|f| (f.len() as u32).to_le_bytes());
	sizes.chain(files.iter().flat_map(|f| f.iter().copied())).collect()
}

/// answer gives the issues of a text in JSON.
pub fn answer(ix: &Index, words: &Words, text: &str) -> String {
	let mut s = String::new();
	list(&mut s, check(ix, words, text), |s, i| {
		crate::span(s, i.start, i.end);
		field(s, ",\"kind\"", i.kind);
		s.push_str(",\"fixes\":");
		list(s, &i.fixes, |s, f| json(s, f));
		s.push('}');
	});
	s
}

struct Checker<'a> {
	ix: &'a Index,
	words: &'a Words,
	known: Map<String, bool>,
	fixes: Map<String, Vec<Fix>>,
}

fn check(ix: &Index, words: &Words, text: &str) -> Vec<Issue> {
	let mut c = Checker { ix, words, known: Map::default(), fixes: Map::default() };
	let mut out: Vec<Issue> = Vec::new();
	let mut before = (String::new(), 0);
	for (from, to) in crate::text::words(text) {
		let word = &text[from..to];
		let key = norm(word);
		let gap = &text[before.1..from];
		if key == before.0 && gap.trim().is_empty() && !gap.contains('\n') && c.is_known(&key) {
			out.push(Issue { start: before.1, end: to, kind: "repeat", fixes: vec![String::new()] });
			before.1 = to;
			continue;
		}
		before = (key.to_string(), to);
		if glued(text, from, to) {
			continue;
		}
		for (a, b) in c.parts(word, &key) {
			out.extend(c.check(text, from + a, from + b));
		}
	}
	let (mut at, mut units) = (0, 0);
	for i in &mut out {
		for x in [&mut i.start, &mut i.end] {
			if *x < at {
				(at, units) = (0, 0);
			}
			units += utf16(&text[at..*x]);
			at = core::mem::replace(x, units);
		}
	}
	out
}

impl Checker<'_> {
	/// parts splits a hyphenated word not in the dictionary, so that each part
	/// is checked on its own.
	fn parts(&mut self, word: &str, key: &str) -> Vec<(usize, usize)> {
		if !word.contains('-') || self.is_name(key) || self.is_known(key) {
			return vec![(0, word.len())];
		}
		let mut at = 0;
		let mut out = Vec::new();
		for p in word.split('-') {
			if !p.is_empty() {
				out.push((at, at + p.len()));
			}
			at += p.len() + 1;
		}
		out
	}

	fn check(&mut self, text: &str, from: usize, to: usize) -> Option<Issue> {
		let word = &text[from..to];
		let issue = |kind, fixes| Some(Issue { start: from, end: to, kind, fixes });
		if after_first(word).is_empty() || after_first(word).contains(char::is_uppercase) || foreign(word) {
			return None;
		}
		let key = norm(word);
		let capital = starts_upper(word);
		if self.is_name(&key) {
			return if capital { None } else { issue("case", vec![word.split('-').map(upper_first).collect::<Vec<_>>().join("-")]) };
		}
		if self.is_known(&key) {
			return if capital { None } else { issue("case", vec![self.ix.name(&key)?]) };
		}
		if capital && !sentence_start(&text[..from]) {
			return None;
		}
		let fixes = self.fixes_of(&key);
		if fixes.iter().any(|f| f.word.replace('-', "") == key) || capital && fixes.first().is_none_or(|f| f.cost > SURE) {
			return None;
		}
		issue("typo", fixes.iter().map(|f| match_case(word, &f.word)).collect())
	}

	/// is_name reports whether w is a name, also with a clitic.
	fn is_name(&self, w: &str) -> bool {
		let bare = |w: &str| self.words.is_name(w);
		bare(w) || !self.ix.listed(w) && CLITICS.iter().filter_map(|c| w.strip_suffix(c)).any(bare)
	}

	/// is_known reports whether w is a word: a form in the dictionary, one with
	/// a possessive suffix or clitic, a compound of these, or a regular variant
	/// of one.
	fn is_known(&mut self, w: &str) -> bool {
		if let Some(&k) = self.known.get(w) {
			return k;
		}
		let known = self.listed(w) || variants(w).iter().any(|v| self.listed(v));
		self.known.insert(w.to_string(), known);
		known
	}

	fn listed(&self, w: &str) -> bool {
		let ix = self.ix;
		is_common(w) || ix.listed(w) || !ix.analyse(w).is_empty() || ix.compound(w) || !ix.readings(w, |_| true).is_empty()
	}

	/// weight says how common w is: of a compound, how common its last part is.
	fn weight(&self, w: &str) -> u16 {
		for (i, _) in w.char_indices() {
			let ids = self.ix.lookup_all(&w[i..]);
			if !ids.is_empty() || runes(&w[i..]) <= 4 {
				return ids.into_iter().map(|id| self.words.weight(id)).max().unwrap_or(0);
			}
		}
		0
	}

	/// fixes_of gives the words w may have been meant as, best first.
	fn fixes_of(&mut self, w: &str) -> Vec<Fix> {
		if let Some(f) = self.fixes.get(w) {
			return f.clone();
		}
		if self.fixes.len() >= MOST_FIXED {
			return Vec::new();
		}
		let ix = self.ix;
		let n = runes(w);
		let most = match n {
			..=3 => 2,
			4..=6 => 3,
			_ => 4,
		};
		let mut seen = vec![w.to_string()];
		let mut found = Vec::new();
		let mut add = |s: String, limit: usize| {
			if seen.contains(&s) {
				return;
			}
			let t = s.strip_suffix('t') == Some(w) && w.ends_with(['u', 'y']);
			let d = if t { 1 } else { cost(w, &s) };
			if d <= limit {
				found.push((d, u16::MAX - self.weight(&s), s.clone()));
			}
			seen.push(s);
		};
		ix.near(w, if n >= 4 { 2 } else { 1 }).into_iter().for_each(|s| add(s, most));
		accents(w).into_iter().filter(|s| ix.listed(s)).for_each(|s| add(s, 2 * n));
		if n >= 8 && !found.iter().any(|f| f.0 <= SURE) {
			let mut add = |s: String| {
				let d = cost(w, &s);
				if d <= most && s != w && !found.iter().any(|f| f.2 == s) {
					found.push((d, u16::MAX - self.weight(&s), s));
				}
			};
			self.compounds(w).into_iter().for_each(&mut add);
		}
		sort(&mut found, |a, b| a.cmp(b));
		let best = found.into_iter().take(MOST_FIXES);
		let fixes: Vec<_> = best.map(|(cost, _, w)| Fix { cost, word: ix.name(&w).unwrap_or(w) }).collect();
		self.fixes.insert(w.to_string(), fixes.clone());
		fixes
	}

	/// compounds gives compounds one edit from w, made by fixing one end of it
	/// where the other is right.
	fn compounds(&self, w: &str) -> Vec<String> {
		let ix = self.ix;
		let mut out = Vec::new();
		for (front, head) in crate::dict::splits(w).filter(|(a, b)| runes(a) >= 3 && runes(b) >= 4) {
			if ix.listed(front) {
				out.extend(ix.near(head, 1).iter().map(|s| [front, s].concat()).filter(|s| ix.compound(s)));
			}
			if ix.listed(head) {
				out.extend(ix.near(front, 1).iter().map(|s| [s, head].concat()).filter(|s| ix.compound(s)));
			}
		}
		out
	}
}

/// variants gives the forms w may be a variant of, or have an ending the
/// dictionary does not analyse on: "kielten" gives "kielien", "ollessaan"
/// gives "ollessa" and "ei käytetä" gives "käytetään".
fn variants(w: &str) -> Vec<String> {
	const SWAPS: [(&str, &str); 11] = [
		("ten", "ien"),
		("itten", "iden"),
		("eja", "eita"),
		("ejä", "eitä"),
		("ain", "akin"),
		("äin", "äkin"),
		("ine", "issa"),
		("ine", "issä"),
		("ta", "taan"),
		("tä", "tään"),
		("kse", ""),
	];
	let long = |s: &&str| runes(s) > 2;
	let mut bases = vec![w];
	bases.extend(CLITICS.iter().filter_map(|c| w.strip_suffix(c)).filter(long));
	for i in 0..bases.len() {
		let b = bases[i];
		bases.extend(possessive_stems(b).into_iter().filter(long));
		let mut end = b.chars().rev();
		if runes(b) > 4 && end.next() == Some('n') && end.next().is_some_and(|c| vowel(c) && c != 'å' && end.next() == Some(c)) {
			bases.push(strip(b, 2));
		}
	}
	let mut out: Vec<String> = bases[1..].iter().map(|s| s.to_string()).collect();
	for b in bases {
		for (from, to) in SWAPS.into_iter().chain([("sti", "n")]) {
			out.extend(b.strip_suffix(from).filter(long).map(|x| [x, to].concat()));
		}
	}
	out
}

fn pair(c: char) -> Option<char> {
	match c {
		'a' => Some('ä'),
		'ä' => Some('a'),
		'o' => Some('ö'),
		'ö' => Some('o'),
		_ => None,
	}
}

/// accents swaps each a, o, ä and ö of w in turn for its pair, as when typed
/// on a keyboard without ä and ö.
fn accents(w: &str) -> Vec<String> {
	let n = w.chars().filter(|&c| pair(c).is_some()).count();
	if n > 8 {
		return Vec::new();
	}
	let swapped = |mask: usize| {
		let mut bit = 0;
		w.chars()
			.map(|c| match pair(c) {
				Some(p) => {
					bit += 1;
					if mask >> (bit - 1) & 1 == 1 { p } else { c }
				}
				None => c,
			})
			.collect()
	};
	(1..1 << n).map(swapped).collect()
}

/// cost is how far apart a and b are, in half edits. Doubling or undoubling a
/// letter, or mixing up a and ä or o and ö, costs one; adding, dropping,
/// changing or swapping a letter costs two.
fn cost(a: &str, b: &str) -> usize {
	let (x, y): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
	let gap = |s: &[char], i: usize| if i > 0 && s[i - 1] == s[i] || s.get(i + 1) == Some(&s[i]) { 1 } else { 2 };
	let mut before = Vec::new();
	let mut last = vec![0];
	for j in 0..y.len() {
		last.push(last[j] + gap(&y, j));
	}
	for i in 1..=x.len() {
		let mut row = vec![last[0] + gap(&x, i - 1)];
		for j in 1..=y.len() {
			let (p, q) = (x[i - 1], y[j - 1]);
			let change = if p == q {
				0
			} else if pair(p) == Some(q) {
				1
			} else {
				2
			};
			let mut d = (last[j - 1] + change).min(last[j] + gap(&x, i - 1)).min(row[j - 1] + gap(&y, j - 1));
			if i > 1 && j > 1 && p == y[j - 2] && x[i - 2] == q {
				d = d.min(before[j - 2] + 2);
			}
			row.push(d);
		}
		before = core::mem::replace(&mut last, row);
	}
	last[y.len()]
}

/// foreign reports whether word has a letter Finnish is not written with.
fn foreign(word: &str) -> bool {
	word.chars().map(lower).any(|c| c.is_alphabetic() && !c.is_ascii() && !['å', 'ä', 'ö', 'š', 'ž'].contains(&c))
}

/// sentence_start reports whether a sentence or line starts after before, so
/// that a capital tells nothing of a word being a name.
fn sentence_start(before: &str) -> bool {
	const OPEN: &str = "\"'«»“”„‘’()[]–—-*•";
	let c = before.chars().rev().find(|&c| c == '\n' || !c.is_whitespace() && !OPEN.contains(c));
	c.is_none_or(|c| "\n.!?…:".contains(c))
}

/// glued reports whether a word is part of something else, such as a link, an
/// email address, a number or a word with a foreign ending like "show'n".
fn glued(text: &str, from: usize, to: usize) -> bool {
	let start = text[..from].rfind(char::is_whitespace).map_or(0, |i| i);
	let end = text[to..].find(char::is_whitespace).map_or(text.len(), |i| to + i);
	let chunk = &text[start..end];
	if chunk.contains("://") || chunk.contains('@') || chunk.to_ascii_lowercase().contains("www.") {
		return true;
	}
	let (mut before, mut after) = (text[..from].chars().rev(), text[to..].chars());
	touching(before.next(), before.next()) || touching(after.next(), after.next())
}

/// touching reports whether c, next to a word, joins it to more text, as a
/// digit does, or a full stop or colon with a letter or digit beyond it.
fn touching(c: Option<char>, beyond: Option<char>) -> bool {
	let Some(c) = c else { return false };
	if is_digit(c) || "/\\_#&=+%$€".contains(c) || c == '-' && beyond.is_some_and(|b| b.is_whitespace() || b == ',') {
		return true;
	}
	['.', ':', '\'', '’'].contains(&c) && beyond.is_some_and(|b| b.is_alphabetic() || is_digit(b))
}

fn is_digit(c: char) -> bool {
	c.is_ascii_digit() || !c.is_ascii() && c.is_numeric()
}

#[cfg(test)]
mod tests {
	#[test]
	fn cost() {
		for (a, b, want) in
			[("kissa", "kissa", 0), ("kisa", "kissa", 1), ("paiva", "päivä", 2), ("ksisa", "kissa", 2), ("talo", "kalo", 2), ("", "ab", 4)]
		{
			assert_eq!(super::cost(a, b), want, "{a} {b}");
		}
	}

	#[test]
	fn accents() {
		assert!(super::accents("paiva").contains(&"päivä".into()));
		assert!(super::accents("kissin").is_empty());
	}

	#[test]
	fn sentence_start() {
		for (before, want) in [("", true), ("Hei. ", true), ("Hän sanoi: \"", true), ("rivi\n- ", true), ("ja ", false), ("(ja) ", false)] {
			assert_eq!(super::sentence_start(before), want, "{before:?}");
		}
	}

	#[test]
	fn glued() {
		for (text, want) in [
			("(sana)", false),
			("'sana'", false),
			("x sana. Y", false),
			("esimerkki.sana", true),
			("sana@posti.fi", true),
			("https://sana.fi/polku", true),
			("show'sana", true),
			("12sana", true),
			("sana- ja", true),
		] {
			let at = text.find("sana").unwrap();
			assert_eq!(super::glued(text, at, at + 4), want, "{text}");
		}
	}

	#[test]
	fn variants() {
		for (w, want) in [
			("kielten", "kielien"),
			("ollessaan", "ollessa"),
			("käytetä", "käytetään"),
			("joitain", "joitakin"),
			("voittaakseen", "voittaa"),
			("romaaneja", "romaaneita"),
			("talokin", "talo"),
		] {
			assert!(super::variants(w).contains(&want.into()), "{w}");
		}
	}
}
