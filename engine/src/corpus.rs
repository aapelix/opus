use crate::blob::{Blob, Got, every};
use crate::data::{Data, Reader};
use crate::text::norm;

pub struct Ex {
	pub text: String,
	pub original: String,
	pub source: String,
	pub url: String,
}

/// Examples are the example sentences, by lemma. The lemmas are in memory.
pub struct Examples {
	b: Blob,
	n: usize,
	first: usize,
	keys: usize,
	lemmas: usize,
	exs: usize,
}

impl Examples {
	pub fn new(b: Blob) -> Examples {
		let hot = Data(b.hot);
		let n = hot.u32(0);
		let lemmas = hot.u32(12);
		Examples { b, n, first: 16, keys: 16 + 4 * (n + 1), lemmas, exs: lemmas + 4 * n }
	}

	fn hot(&self) -> Data {
		Data(self.b.hot)
	}

	fn search(&self, below: impl Fn(usize) -> bool) -> usize {
		let (mut lo, mut hi) = (0, self.n);
		while lo < hi {
			let mid = (lo + hi) / 2;
			if below(mid) { lo = mid + 1 } else { hi = mid }
		}
		lo
	}

	/// range gives where the examples of a lemma start and end.
	pub fn range(&self, lemma: &str) -> (usize, usize) {
		let k = norm(lemma);
		let hot = self.hot();
		let key = |i| hot.read(hot.u32(self.keys + 4 * i)).str();
		let l = self.search(|i| key(i) < &*k);
		if l == self.n || key(l) != k {
			return (0, 0);
		}
		(hot.u32(self.first + 4 * l), hot.u32(self.first + 4 * (l + 1)))
	}

	pub fn count(&self, lemma: &str) -> usize {
		let (from, to) = self.range(lemma);
		to - from
	}

	/// get gives example i.
	pub fn get(&self, i: usize) -> Got<Ex> {
		let b = self.b.span(self.exs, i)?;
		let mut r = Reader { b: &b, at: 0 };
		let mut next = || r.str().to_string();
		Ok(Ex { text: next(), original: next(), source: next(), url: next() })
	}

	pub fn of(&self, lemma: &str) -> Got<Vec<Ex>> {
		let (from, to) = self.range(lemma);
		every(from..to, |i| self.get(i))
	}

	pub fn lemma_of(&self, i: usize) -> Got<String> {
		let l = self.search(|l| self.hot().u32(self.first + 4 * l) <= i) - 1;
		self.b.str(self.b.u32s(self.lemmas + 4 * l, 1)?[0] as usize)
	}
}
