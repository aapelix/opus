use crate::blob::{BLOCK, Blob, Got, every};
use crate::corpus::Examples;
use crate::data::{Data, Reader};
use crate::dict::Index;
use crate::text::{is_word, norm, sort, take, tokens, unique};

pub const KINDS: usize = 8;

#[derive(Clone, Copy, PartialEq)]
pub enum Sort {
	Source,
	Alphabet,
	Shortest,
	Longest,
	Newest,
	Oldest,
}

#[derive(Default)]
pub struct Found {
	pub text: String,
	pub gloss: String,
	pub en: String,
	pub source: String,
	pub url: String,
	pub original: String,
	pub lemma: String,
}

pub struct Page {
	pub items: Vec<Found>,
	pub total: usize,
	pub counts: [usize; KINDS],
}

/// Browse finds examples and sayings by their words. browse.bin is laid out in
/// sana/src/browse.ts. The words that start each bucket are in memory.
pub struct Browse {
	b: Blob,
	n: usize,
	n_buckets: usize,
	items: usize,
	own: usize,
	postings: usize,
	orders: [usize; 4],
	pairs: usize,
	buckets: usize,
	tops: usize,
	pair_at: usize,
	kind_at: [usize; KINDS + 1],
}

pub const OWN: usize = 1 << 27;
pub const PAIR_BITS: u32 = 16;
const PAIR: usize = 6;
/// A phrase found in more items than this is not read through to be sure.
const DOUBTED: usize = 100;
const TELLING: usize = 12;

struct Set(Vec<u64>);

impl Set {
	fn new(n: usize) -> Set {
		Set(vec![0; n.div_ceil(64)])
	}
	fn add(&mut self, i: usize) {
		self.0[i / 64] |= 1 << (i % 64);
	}
	fn has(&self, i: usize) -> bool {
		self.0[i / 64] >> (i % 64) & 1 == 1
	}
	fn count(&self, from: usize, to: usize) -> usize {
		let below = |i: usize| {
			let part = self.0.get(i / 64).map_or(0, |w| (w & ((1 << (i % 64)) - 1)).count_ones() as usize);
			self.0[..i / 64].iter().map(|w| w.count_ones() as usize).sum::<usize>() + part
		};
		below(to) - below(from)
	}
	fn list(&self) -> Vec<usize> {
		let mut out = Vec::new();
		for (i, &w) in self.0.iter().enumerate() {
			let mut w = w;
			while w != 0 {
				out.push(64 * i + w.trailing_zeros() as usize);
				w &= w - 1;
			}
		}
		out
	}
}

enum Term {
	Word(Vec<String>),
	Start(String),
	Phrase(String),
}

impl Term {
	fn matches(&self, w: &str) -> bool {
		match self {
			Term::Word(forms) => forms.iter().any(|f| f == w),
			Term::Start(s) => w.starts_with(s.as_str()),
			Term::Phrase(s) => tokens(s).any(|t| t == w),
		}
	}
}

fn terms(ix: &Index, q: &str) -> Vec<Term> {
	let q = take(q, 200).replace(['”', '“', '»'], "\"");
	let mut out = Vec::new();
	for (i, piece) in q.split('"').enumerate() {
		if i % 2 == 1 {
			if tokens(piece).next().is_some() {
				out.push(Term::Phrase(norm(piece).into_owned()));
			}
			continue;
		}
		for w in piece.split_whitespace() {
			for t in tokens(w) {
				if w.ends_with('*') {
					out.push(Term::Start(t.into_owned()));
					continue;
				}
				let mut forms = Vec::new();
				for id in ix.lookup(&t) {
					forms.extend(ix.all_forms(id).iter().map(|x| norm(x.1).into_owned()));
				}
				forms.push(t.into_owned());
				sort(&mut forms, |a, b| a.cmp(b));
				forms.dedup();
				out.push(Term::Word(forms));
			}
		}
	}
	out.truncate(8);
	out
}

/// mark puts stars around the words of a text that match a term.
fn mark(text: &str, terms: &[Term]) -> String {
	let mut out = String::with_capacity(text.len() + 16);
	let mut rest = text;
	while let Some(a) = rest.find(is_word) {
		let b = rest[a..].find(|c| !is_word(c)).map_or(rest.len(), |n| a + n);
		let w = &rest[a..b];
		let star = if tokens(w).any(|t| terms.iter().any(|q| q.matches(&t))) { "**" } else { "" };
		[&rest[..a], star, w, star].iter().for_each(|s| out.push_str(s));
		rest = &rest[b..];
	}
	out + rest
}

pub fn pair_hash(x: &str, y: &str) -> u32 {
	let bytes = x.bytes().chain(*b" ").chain(y.bytes());
	let h = bytes.fold(2166136261, |h: u32, b| (h ^ b as u32).wrapping_mul(16777619));
	h ^ h >> 15
}

/// Post is where the items of a word are listed.
type Post = (usize, usize);

impl Browse {
	pub fn new(b: Blob) -> Browse {
		let h = |i: usize| Data(b.hot).u32(4 + 4 * i);
		Browse {
			n: h(0),
			n_buckets: h(1),
			items: h(3),
			own: h(4),
			postings: h(5),
			orders: [h(6), h(7), h(8), h(9)],
			pairs: h(10),
			buckets: h(11),
			tops: h(12),
			pair_at: h(13),
			kind_at: core::array::from_fn(|k| h(14 + k)),
			b,
		}
	}

	fn hot(&self) -> Data {
		Data(self.b.hot)
	}

	fn item(&self, ex: &Examples, i: usize) -> Got<Found> {
		let v = self.b.u32s(self.items + 4 * i, 1)?[0] as usize;
		let k = v & (OWN - 1);
		if v & OWN == 0 {
			let (x, lemma) = (ex.get(k), ex.lemma_of(k));
			let (x, lemma) = (x?, lemma?);
			return Ok(Found { text: x.text, source: x.source, url: x.url, original: x.original, lemma, ..Found::default() });
		}
		let b = self.b.span(self.own, k)?;
		let mut r = Reader { b: &b, at: 0 };
		let mut next = || r.str().to_string();
		Ok(Found { text: next(), gloss: next(), en: next(), source: next(), lemma: next(), ..Found::default() })
	}

	fn top(&self, i: usize) -> &'static str {
		self.hot().read(self.hot().u32(self.tops + 4 * i)).str()
	}

	/// bucket_of gives the last bucket that starts with w or a word before it.
	fn bucket_of(&self, w: &str) -> Option<usize> {
		let (mut lo, mut hi) = (0, self.n_buckets);
		while lo < hi {
			let mid = (lo + hi) / 2;
			if self.top(mid) <= w { lo = mid + 1 } else { hi = mid }
		}
		lo.checked_sub(1)
	}

	/// posts reads the words of buckets first to last and keeps some.
	fn posts(&self, first: usize, last: usize, keep: impl Fn(&str) -> bool) -> Got<Vec<Post>> {
		let (at, end) = (self.hot().u32(self.buckets + 4 * first), self.hot().u32(self.buckets + 4 * (last + 1)));
		let b = self.b.bytes(at, end - at)?;
		let mut r = Reader { b: &b, at: 0 };
		let mut out = Vec::new();
		while r.at < b.len() {
			let (w, post) = (r.str(), (r.num(), r.num()));
			if keep(w) {
				out.push(post);
			}
		}
		Ok(out)
	}

	fn starting(&self, p: &str) -> Got<Set> {
		let first = self.bucket_of(p).unwrap_or(0);
		let mut last = first;
		while last + 1 < self.n_buckets && self.top(last + 1).starts_with(p) {
			last += 1;
		}
		self.set(self.posts(first, last, |w| w.starts_with(p))?)
	}

	/// having finds the items with one of the forms, which are in order.
	fn having<S: AsRef<str>>(&self, forms: &[S]) -> Got<Set> {
		let buckets = unique(forms.iter().filter_map(|f| self.bucket_of(f.as_ref())).collect());
		let posts = every(buckets, |i| self.posts(i, i, |w| forms.binary_search_by(|f| f.as_ref().cmp(w)).is_ok()))?;
		self.set(posts.into_iter().flatten().collect())
	}

	/// set reads where words are listed. Words next to each other are listed
	/// next to each other, so it reads them together, up to a block.
	fn set(&self, posts: Vec<Post>) -> Got<Set> {
		let mut set = Set::new(self.n);
		every(posts.chunk_by(|a, b| a.0 + a.1 == b.0 && a.0 / BLOCK == b.0 / BLOCK), |run| {
			let (from, last) = (run[0].0, run[run.len() - 1]);
			let b = self.b.bytes(self.postings + from, last.0 + last.1 - from)?;
			let mut r = Reader { b: &b, at: 0 };
			for (at, n) in run {
				let mut i = 0;
				while r.at < at + n - from {
					i += r.num();
					set.add(i);
				}
			}
			Ok(())
		})?;
		Ok(set)
	}

	/// pair finds the items with y right after x.
	fn pair(&self, x: &str, y: &str) -> Got<Set> {
		let h = pair_hash(x, y);
		let k = self.pair_at + 4 * (h >> (32 - PAIR_BITS)) as usize;
		let (from, to) = (self.hot().u32(k), self.hot().u32(k + 4));
		let mut set = Set::new(self.n);
		for b in self.b.bytes(self.pairs + PAIR * from, PAIR * (to - from))?.chunks_exact(PAIR) {
			if [b[0], b[1]] == (h as u16).to_le_bytes() {
				set.add(u32::from_le_bytes([b[2], b[3], b[4], b[5]]) as usize);
			}
		}
		Ok(set)
	}

	fn phrase(&self, ex: &Examples, text: &str) -> Got<Set> {
		let words: Vec<_> = tokens(text).collect();
		let first = &words[..words.len().min(TELLING)];
		let mut paired = [false; TELLING + 1];
		let mut parts = Vec::new();
		for i in 1..first.len() {
			if text.contains(&[&first[i - 1], " ", &first[i]].concat()) {
				(paired[i - 1], paired[i]) = (true, true);
				parts.push(self.pair(&first[i - 1], &first[i]));
			}
		}
		for i in (0..first.len()).filter(|&i| !paired[i]) {
			parts.push(self.having(&first[i..=i]));
		}
		let set = all(parts)?;
		let found = set.list();
		if found.len() > DOUBTED || words.len() <= 2 && text == words.join(" ") {
			return Ok(set);
		}
		let mut out = Set::new(self.n);
		for (f, i) in every(found, |i| Ok((self.item(ex, i)?, i)))? {
			if norm(&f.text.replace("**", "")).contains(text) || norm(&f.gloss).contains(text) {
				out.add(i);
			}
		}
		Ok(out)
	}

	/// page finds take items of the kinds wanted, or of all kinds, after
	/// skipping some.
	pub fn page(&self, ix: &Index, ex: &Examples, q: &str, want: &[usize], by: Sort, skip: usize, take: usize) -> Got<Page> {
		let terms = terms(ix, q);
		let set = if !terms.is_empty() {
			Some(all(terms.iter().map(|t| match t {
				Term::Word(forms) => self.having(forms),
				Term::Start(s) => self.starting(s),
				Term::Phrase(s) => self.phrase(ex, s),
			}))?)
		} else if q.trim().is_empty() {
			None
		} else {
			Some(Set::new(self.n))
		};
		let ranges: [(usize, usize); KINDS] = core::array::from_fn(|k| (self.kind_at[k], self.kind_at[k + 1]));
		let counts = ranges.map(|(from, to)| set.as_ref().map_or(to - from, |s| s.count(from, to)));
		let wanted = |k: &usize| want.is_empty() || want.contains(k);
		let total: usize = (0..KINDS).filter(wanted).map(|k| counts[k]).sum();
		let from: Vec<_> = (0..KINDS).filter(wanted).map(|k| ranges[k]).collect();
		let good = |i: usize| set.as_ref().is_none_or(|s| s.has(i)) && from.iter().any(|r| r.0 <= i && i < r.1);
		let is = self.walk(by, skip, take.min(total.saturating_sub(skip)), good)?;
		let mut items = every(is, |i| self.item(ex, i))?;
		for f in &mut items {
			f.text = mark(&f.text.replace("**", ""), &terms);
		}
		Ok(Page { items, total, counts })
	}

	/// walk goes through the items in order until it has found enough. When a
	/// block of the order is missing it asks for as many more as it has read,
	/// so that long walks take few rounds.
	fn walk(&self, by: Sort, skip: usize, take: usize, good: impl Fn(usize) -> bool) -> Got<Vec<usize>> {
		const STEP: usize = BLOCK / 4;
		if take == 0 {
			return Ok(Vec::new());
		}
		let order = match by {
			Sort::Source => return Ok((0..self.n).filter(|&i| good(i)).skip(skip).take(take).collect()),
			Sort::Alphabet => self.orders[0],
			Sort::Shortest | Sort::Longest => self.orders[1],
			Sort::Newest => self.orders[2],
			Sort::Oldest => self.orders[3],
		};
		let steps = self.n.div_ceil(STEP);
		let read = |k: usize| {
			let (from, to) = (k * STEP, self.n.min((k + 1) * STEP));
			let from = if by == Sort::Longest { self.n - to } else { from };
			self.b.u32s(order + 4 * from, to - k * STEP)
		};
		let mut out = Vec::new();
		let mut skip = skip;
		for k in 0..steps {
			let mut part = match read(k) {
				Ok(part) => part,
				Err(miss) => {
					(k + 1..steps.min(2 * k + 1)).for_each(|k| _ = read(k));
					return Err(miss);
				}
			};
			if by == Sort::Longest {
				part.reverse();
			}
			for i in part.into_iter().map(|i| i as usize).filter(|&i| good(i)) {
				if skip > 0 {
					skip -= 1;
					continue;
				}
				out.push(i);
				if out.len() == take {
					return Ok(out);
				}
			}
		}
		Ok(out)
	}
}

/// all gives what is in every set, once none is missing.
fn all(sets: impl IntoIterator<Item = Got<Set>>) -> Got<Set> {
	let mut sets = every(sets, |s| s)?.into_iter();
	let mut out = sets.next().unwrap_or(Set(Vec::new()));
	for s in sets {
		out.0.iter_mut().zip(s.0).for_each(|(a, b)| *a &= b);
	}
	Ok(out)
}
