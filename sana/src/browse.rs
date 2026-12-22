//! Lays out browse.bin: the examples and sayings by their words.

use std::collections::{BTreeMap, HashMap, HashSet};

use engine::browse::{KINDS, OWN, PAIR_BITS, pair_hash};
use engine::dict::Index;
use engine::text::{lower, norm, runes, tokens};

use crate::examples::{Ex, Examples, from_old_books};
use crate::files::{Writer, chunks, digest, each};
use crate::senses::Senses;

const IDIOM: usize = 0;
pub const PROVERB: usize = 1;
pub const BOOK: usize = 2;
const WIKTIONARY: usize = 3;
pub const PARLIAMENT: usize = 4;
pub const LAW: usize = 5;
pub const WIKIPEDIA: usize = 6;
pub const TATOEBA: usize = 7;

pub fn kind_of(source: &str, url: &str) -> usize {
	if from_old_books(source) {
		PROVERB
	} else if url.starts_with("https://www.gutenberg.org/") {
		BOOK
	} else if url.starts_with("https://tatoeba.org/") {
		TATOEBA
	} else if source.starts_with("Eduskun") {
		PARLIAMENT
	} else if source.starts_with("Finlex") {
		LAW
	} else {
		WIKIPEDIA
	}
}

pub fn plain(s: &str) -> String {
	s.replace("**", "")
}

/// date reads "3.5.1999" or a year from the name of a source, as 19990503.
fn date(source: &str) -> u32 {
	let year = |y: u32| (1500..=2100).contains(&y);
	for w in source.split([' ', '(', ')', ',']) {
		let mut p = w.split('.').map(|n| n.parse::<u32>().unwrap_or(0));
		let (d, m, y) = (p.next().unwrap_or(0), p.next().unwrap_or(0), p.next().unwrap_or(0));
		if (1..=31).contains(&d) && (1..=12).contains(&m) && year(y) {
			return y * 10000 + m * 100 + d;
		}
	}
	let years = source.split(|c: char| !c.is_ascii_digit()).filter(|w| w.len() == 4);
	years.filter_map(|w| w.parse().ok()).rfind(|&y| year(y)).map_or(0, |y: u32| y * 10000)
}

/// collate gives what a text is sorted by: å, ä and ö go last.
fn collate(s: &str) -> String {
	let letter = |c| match lower(c) {
		'å' => '{',
		'ä' => '|',
		'ö' => '}',
		c => c,
	};
	s.trim_start_matches(|c: char| !c.is_alphanumeric()).chars().take(40).map(letter).collect()
}

/// Own is an item that the examples don't have.
struct Own<'a> {
	text: String,
	gloss: &'a str,
	en: &'a str,
	source: &'a str,
	lemma: &'static str,
}

#[derive(Clone, Copy)]
enum At {
	Own(usize),
	Example(usize),
}

struct Items<'a> {
	kinds: [Vec<At>; KINDS],
	owns: Vec<Own<'a>>,
}

fn collect<'a>(ix: &Index, senses: &'a Senses, ex: &Examples) -> Items<'a> {
	let mut all = Items { kinds: Default::default(), owns: Vec::new() };
	let mut seen = HashSet::new();
	let mut fresh = |text: &str| seen.insert(digest(norm(text).as_bytes()));
	let mut idioms = HashMap::new();
	for (id, ws) in senses.iter().enumerate().filter(|x| !x.1.is_empty()) {
		let lemma = ix.rec(id as u32).unwrap().lemma;
		for w in ws {
			let quotes = w.idioms.iter().flat_map(|i| &i.examples).chain(&w.quotes);
			let quotes = quotes.map(|x| (&x.text, x.source.as_deref().unwrap_or("")));
			for (text, source) in w.senses.iter().flat_map(|s| &s.examples).map(|x| (&x.text, &*x.source)).chain(quotes) {
				let text = plain(text);
				if fresh(&text) {
					all.kinds[WIKTIONARY].push(At::Own(all.owns.len()));
					all.owns.push(Own { text, gloss: "", en: "", source, lemma });
				}
			}
		}
		for i in ws.iter().flat_map(|w| &w.idioms) {
			let at = *idioms.entry(norm(&i.phrase)).or_insert_with(|| {
				let n = all.owns.len();
				all.kinds[if i.proverb { PROVERB } else { IDIOM }].push(At::Own(n));
				let source = if i.source.is_some() { "Englanninkielinen Wikisanakirja" } else { "" };
				all.owns.push(Own { text: i.phrase.clone(), gloss: "", en: &i.en, source, lemma });
				n
			});
			if all.owns[at].gloss.is_empty() {
				all.owns[at].gloss = &i.gloss;
			}
		}
	}
	let said: HashSet<Vec<_>> = idioms.keys().map(|p| tokens(p).collect()).collect();
	for (i, x) in ex.all.iter().enumerate() {
		let (kind, text) = (kind_of(&x.source, &x.url), plain(&x.text));
		if !(kind == PROVERB && said.contains(&tokens(&text).collect::<Vec<_>>())) && fresh(&text) {
			all.kinds[kind].push(At::Example(i));
		}
	}
	all
}

/// Part is what some of the items hold.
#[derive(Default)]
struct Part {
	words: HashMap<String, Vec<u32>>,
	pairs: Vec<(u32, u32)>,
	/// order has what each item is sorted by: its text, length and date.
	order: Vec<(String, usize, u32)>,
}

fn look(items: &[(usize, usize, At)], owns: &[Own], ex: &[Ex]) -> Part {
	let mut out = Part::default();
	for &(i, kind, at) in items {
		let (text, gloss, source) = match at {
			At::Own(k) => (plain(&owns[k].text), owns[k].gloss, owns[k].source),
			At::Example(k) => (plain(&ex[k].text), "", &*ex[k].source),
		};
		for s in [&text, gloss] {
			let (whole, words) = (norm(s), tokens(s).collect::<Vec<_>>());
			for w in words.windows(2).filter(|w| whole.contains(&[&w[0], " ", &w[1]].concat())) {
				out.pairs.push((pair_hash(&w[0], &w[1]), i as u32));
			}
			for w in words {
				match out.words.get_mut(&*w) {
					Some(v) if v.last() == Some(&(i as u32)) => {}
					Some(v) => v.push(i as u32),
					None => _ = out.words.insert(w.into_owned(), vec![i as u32]),
				}
			}
		}
		out.order.push((collate(&text), runes(&text), if kind == WIKIPEDIA { 0 } else { date(source) }));
	}
	out
}

/// build lays out browse.bin and tells how much of its start is hot.
pub fn build(ix: &Index, senses: &Senses, ex: &Examples) -> (Vec<u8>, usize) {
	const PER_BUCKET: usize = 64;
	let Items { kinds, owns } = collect(ix, senses, ex);
	let items: Vec<_> =
		kinds.iter().enumerate().flat_map(|(k, v)| v.iter().map(move |&at| (k, at))).enumerate().map(|(i, (k, at))| (i, k, at)).collect();
	let n = items.len();
	let some = chunks(&items);
	let mut words: BTreeMap<String, Vec<u32>> = BTreeMap::new();
	let (mut pairs, mut keys) = (Vec::new(), Vec::with_capacity(n));
	for p in each(some.len(), || (), |_, i| look(some[i], &owns, &ex.all)) {
		p.words.into_iter().for_each(|(w, v)| words.entry(w).or_default().extend(v));
		pairs.extend(p.pairs);
		keys.extend(p.order);
	}
	pairs.sort_unstable();
	pairs.dedup();
	let sorted = |k: usize| {
		let mut v: Vec<u32> = (0..n as u32).collect();
		let of = |&i: &u32| &keys[i as usize];
		match k {
			0 => v.sort_by(|a, b| of(a).0.cmp(&of(b).0)),
			1 => v.sort_by_key(|i| of(i).1),
			2 => v.sort_by_key(|i| std::cmp::Reverse(of(i).2)),
			// What has no date goes last here too.
			_ => v.sort_by_key(|i| of(i).2.wrapping_sub(1)),
		}
		v
	};
	let orders = each(4, || (), |_, k| sorted(k));

	let mut w = Writer::default();
	let n_buckets = words.len().div_ceil(PER_BUCKET);
	let head = w.reserve(15 + KINDS + 1);
	let (buckets, tops, pair_at) = (w.reserve(n_buckets + 1), w.reserve(n_buckets), w.reserve((1 << PAIR_BITS) + 1));
	for (i, word) in words.keys().step_by(PER_BUCKET).enumerate() {
		w.mark(tops + 4 * i);
		w.str(word);
	}
	let hot = w.at();
	for &(_, kind, at) in &items {
		let v = match at {
			At::Own(i) => OWN | i,
			At::Example(i) => i,
		};
		w.u32(kind << 28 | v);
	}
	let orders: Vec<_> = orders
		.into_iter()
		.map(|v| {
			let at = w.at();
			v.into_iter().for_each(|i| w.u32(i as usize));
			at
		})
		.collect();
	let own_at = w.reserve(owns.len() + 1);
	for (i, o) in owns.iter().enumerate() {
		w.mark(own_at + 4 * i);
		[&*o.text, o.gloss, o.en, o.source, o.lemma].iter().for_each(|s| w.str(s));
	}
	w.mark(own_at + 4 * owns.len());
	let mut posts = Writer::default();
	for (i, (word, is)) in words.iter().enumerate() {
		if i % PER_BUCKET == 0 {
			w.mark(buckets + 4 * (i / PER_BUCKET));
		}
		w.str(word);
		let (at, mut last) = (posts.at(), 0);
		for i in is {
			posts.num((i - last) as usize);
			last = *i;
		}
		w.num(at);
		w.num(posts.at() - at);
	}
	w.mark(buckets + 4 * n_buckets);
	let postings = w.at();
	w.0.extend(posts.0);
	let pairs_at = w.at();
	for i in 0..=1 << PAIR_BITS {
		w.put(pair_at + 4 * i, pairs.partition_point(|p| ((p.0 >> (32 - PAIR_BITS)) as usize) < i));
	}
	for (h, i) in &pairs {
		w.0.extend((*h as u16).to_le_bytes());
		w.0.extend(i.to_le_bytes());
	}
	let mut fields = vec![hot, n, n_buckets, pairs.len(), hot, own_at, postings];
	fields.extend(orders);
	fields.extend([pairs_at, buckets, tops, pair_at, 0]);
	fields.extend(kinds.iter().scan(0, |sum, v| {
		*sum += v.len();
		Some(*sum)
	}));
	for (i, v) in fields.into_iter().enumerate() {
		w.put(head + 4 * i, v);
	}
	(w.0, hot)
}

#[cfg(test)]
mod tests {
	#[test]
	fn dates() {
		for (s, want) in [
			("Eduskunnan täysistunto 24.10.2025 (PTK 102/2025 vp)", 20251024),
			("Aleksis Kivi: Seitsemän veljestä (1870)", 18700000),
			("Ps. 25:3", 0),
		] {
			assert_eq!(super::date(s), want, "{s}");
		}
	}
}
