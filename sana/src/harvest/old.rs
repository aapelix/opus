//! Finds what a word in an old book is today.

use engine::dict::{Index, possessive_stems};
use engine::morph::{ADJ, vowel};
use engine::text::{last, runes, starts_upper, upper_first};

const CLITICS: [&str; 11] = ["kaan", "kään", "kin", "han", "hän", "pas", "päs", "pa", "pä", "ko", "kö"];
const COMPARATIVES: [&str; 9] = ["mpi", "mman", "mpaa", "mpää", "mma", "mmä", "mmi", "mpa", "mpä"];
const FIXED: [(&str, &str); 17] = [
	("ele", "älä"),
	("elä", "älä"),
	("elkää", "älkää"),
	("elköön", "älköön"),
	("elkämme", "älkäämme"),
	("ompi", "on"),
	("onpi", "on"),
	("kuki", "kukin"),
	("miki", "mikin"),
	("äiä", "äijä"),
	("äiän", "äijän"),
	("äitin", "äidin"),
	("kewiät", "kevät"),
	("warahin", "varahin"),
	("mettä", "metsä"),
	("kell'", "kellä"),
	("sill'", "sillä"),
];
const ENDS: [(&str, &str); 11] = [
	("llen", "lle"),
	("mma", "mme"),
	("mmä", "mme"),
	("nunna", "nut"),
	("nynnä", "nyt"),
	("tonna", "ton"),
	("tönnä", "tön"),
	("hia", "ita"),
	("hiä", "itä"),
	("hilla", "illa"),
	("hillä", "illä"),
];
const LONG: [(&str, &str); 3] = [("oa", "aa"), ("öä", "ää"), ("eä", "ää")];
const INSIDE: [(&str, &str); 19] = [
	("ia", "ea"),
	("iä", "eä"),
	("ia", "ija"),
	("iä", "ijä"),
	("iu", "eu"),
	("ios", "ijos"),
	("oinen", "onen"),
	("oise", "ose"),
	("oist", "ost"),
	("one", "oine"),
	("öne", "öine"),
	("ane", "aine"),
	("äne", "äine"),
	("ase", "aise"),
	("äse", "äise"),
	("ua", "uva"),
	("uo", "uvo"),
	("yä", "yvä"),
	("yö", "yvö"),
];

/// direct also takes possessive suffixes off.
pub fn direct(ix: &Index, w: &str) -> Vec<u32> {
	let tries = std::iter::once(w).chain(possessive_stems(w));
	tries.map(|s| ix.lookup(s)).find(|ids| !ids.is_empty()).unwrap_or_default()
}

/// resolve also takes clitics off.
pub fn resolve(ix: &Index, w: &str) -> Vec<u32> {
	let bare = CLITICS.iter().filter_map(|c| w.strip_suffix(c)).filter(|s| runes(s) >= 2);
	std::iter::once(w).chain(bare).map(|s| direct(ix, s)).find(|ids| !ids.is_empty()).unwrap_or_default()
}

fn comparative(ix: &Index, w: &str) -> bool {
	let adj = |parts: &[&str]| ix.lookup(&parts.concat()).into_iter().any(|id| ix.rec(id).is_some_and(|r| r.has(ADJ)));
	COMPARATIVES.iter().any(|m| {
		let Some(i) = w.rfind(m).filter(|&i| i > 2 && w.len() - i <= m.len() + 5) else { return false };
		let stem = &w[..i];
		adj(&[stem]) || adj(&[stem, "n"]) || stem.strip_suffix('e').is_some_and(|s| adj(&[s, "a"]) || adj(&[s, "ä"]))
	})
}

fn last_vowel(s: &str) -> Option<char> {
	last(s).filter(|&c| vowel(c) && c != 'å')
}

/// variants gives ways to write w today, the likeliest first.
fn variants(ix: &Index, w: &str) -> Vec<String> {
	if let Some(s) = w.strip_suffix('\'') {
		let ends = if last_vowel(s).is_some() { ["", "a", "ä", "e", "n"] } else { ["a", "ä", "i", "e", "n"] };
		return ends.iter().map(|e| [s, e].concat()).collect();
	}
	let mut v = Vec::new();
	if w.ends_with("ki") {
		v.push([w, "n"].concat());
	}
	if let Some((s, x)) = w.strip_suffix("pi").and_then(|s| Some((s, last_vowel(s)?))) {
		let verb = |f: &String| ix.lookup(f).into_iter().any(|id| ix.rec(id).is_some_and(|r| r.is_verb()));
		v.extend([format!("{s}{x}"), s.to_string()].into_iter().filter(verb));
	}
	let swap = |(from, to): &(&str, &str)| Some([w.strip_suffix(from)?, to].concat());
	v.extend(ENDS.iter().filter_map(swap));
	let cs: Vec<(usize, char)> = w.char_indices().collect();
	for c in cs.windows(3).skip(2).filter(|c| c[1].1 == 'h' && [c[0].1, c[2].1].iter().all(|&c| vowel(c) && c != 'å')) {
		v.push([&w[..c[1].0], &w[c[2].0..]].concat());
	}
	for s in ["ta", "tä"].iter().filter_map(|e| w.strip_suffix(e)) {
		if let Some(x) = last(s).filter(|c| "aä".contains(*c)) {
			v.push(format!("{s}{x}"));
		}
	}
	v.extend(LONG.iter().filter_map(swap));
	for (from, to) in INSIDE {
		v.extend(w.match_indices(from).filter(|x| x.0 > 0).map(|(i, _)| [&w[..i], to, &w[i + from.len()..]].concat()));
	}
	v
}

/// word gives an old word, in lower case, as it is written now.
pub fn word(ix: &Index, old: &str) -> String {
	if let Some(x) = FIXED.iter().find(|x| x.0 == old) {
		return x.1.to_string();
	}
	let mut w = old.replace('w', "v").replace('\'', "");
	if old.ends_with('\'') {
		w.push('\'');
	}
	let known = |w: &str| !resolve(ix, w).is_empty() || comparative(ix, w);
	if known(&w) {
		return w;
	}
	if let Some(s) = w.strip_suffix("ki").filter(|s| runes(s) >= 4) {
		let m = word(ix, s);
		if known(&m) {
			return m + "kin";
		}
	}
	let first = variants(ix, &w);
	if let Some(x) = first.iter().find(|x| known(x)) {
		return x.clone();
	}
	let more = first.iter().filter(|_| runes(&w) >= 5).flat_map(|x| variants(ix, x)).find(|y| known(y));
	more.unwrap_or(w)
}

/// modernise spells each word as it is written now. If careful, it changes
/// only words without apostrophes that the dictionary lacks, and only into
/// ones it has, so mostly modern text keeps its names and elisions.
pub fn modernise(ix: &Index, text: &str, careful: bool) -> String {
	let mut out = String::with_capacity(text.len());
	let mut rest = text;
	while let Some(c) = rest.chars().next() {
		if !c.is_alphabetic() {
			out.push(c);
			rest = &rest[c.len_utf8()..];
			continue;
		}
		let (w, more) = rest.split_at(rest.find(|c: char| !c.is_alphabetic() && c != '\'').unwrap_or(rest.len()));
		rest = more;
		let lower = w.to_lowercase();
		let new = word(ix, &lower);
		if careful && (w.contains('\'') || !resolve(ix, &lower).is_empty() || resolve(ix, &new).is_empty()) {
			out += w;
		} else {
			out += &if starts_upper(w) { upper_first(&new) } else { new };
		}
	}
	out
}
