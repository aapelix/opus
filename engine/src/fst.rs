//! Reads the transducers of the crate fst, version 3, and of vellum, version 1.

const COMMON: &[u8; 63] = b"te/oasripcnw.hlm-du012g=:bf3y5&_4v9678k%?xCDASFIBEjPTzRNM+LOqHG";
const NONE: usize = 1;

pub struct Fst {
	b: &'static [u8],
	root: usize,
	/// indexed is true if nodes of more than 32 transitions have an index.
	indexed: bool,
}

/// Node is one state. Its transitions are stored last first.
struct Node {
	len: usize,
	last: bool,
	out: u64,
	keys: usize,
	to: usize,
	to_size: usize,
	outs: usize,
	out_size: usize,
	bottom: usize,
	one: Option<(u8, usize, u64)>,
}

impl Fst {
	/// EMPTY has no words.
	pub const EMPTY: Fst = Fst { b: &[], root: 0, indexed: false };

	pub fn new(b: &'static [u8]) -> Fst {
		let indexed = b[0] >= 2;
		let root = b.len() - if indexed { 12 } else { 8 };
		Fst { b, root: u32::from_le_bytes(b[root..root + 4].try_into().unwrap()) as usize, indexed }
	}

	fn uint(&self, at: usize, n: usize) -> u64 {
		self.b[at..at + n].iter().rev().fold(0, |v, &x| v << 8 | x as u64)
	}

	fn node(&self, at: usize) -> Node {
		let mut n = Node { len: 0, last: at == 0, out: 0, keys: 0, to: 0, to_size: 0, outs: 0, out_size: 0, bottom: 0, one: None };
		if at <= NONE {
			return n;
		}
		let head = self.b[at];
		let mut p = at;
		if head & 0x80 != 0 {
			n.len = 1;
			let key = match head & 0x3f {
				0 => {
					p -= 1;
					self.b[p]
				}
				c => COMMON[c as usize - 1],
			};
			if head & 0x40 != 0 {
				n.one = Some((key, p - 1, 0));
				return n;
			}
			p -= 1;
			let sizes = self.b[p] as usize;
			p -= sizes >> 4;
			let back = self.uint(p, sizes >> 4) as usize;
			p -= sizes & 15;
			n.one = Some((key, if back == 0 { 0 } else { p - back }, self.uint(p, sizes & 15)));
			return n;
		}
		n.last = head & 0x40 != 0;
		n.len = (head & 0x3f) as usize;
		if n.len == 0 {
			p -= 1;
			n.len = match self.b[p] {
				1 => 256,
				k => k as usize,
			};
		}
		p -= 1;
		let sizes = self.b[p] as usize;
		(n.to_size, n.out_size) = (sizes >> 4, sizes & 15);
		if self.indexed && n.len > 32 {
			p -= 256;
		}
		p -= n.len;
		n.keys = p;
		p -= n.len * n.to_size;
		n.to = p;
		p -= n.len * n.out_size;
		n.outs = p;
		if n.last && n.out_size > 0 {
			p -= n.out_size;
			n.out = self.uint(p, n.out_size);
		}
		n.bottom = p;
		n
	}

	/// at gives transition i of n, in the order they are stored.
	fn at(&self, n: &Node, i: usize) -> (u8, usize, u64) {
		if let Some(t) = n.one {
			return t;
		}
		let back = self.uint(n.to + i * n.to_size, n.to_size) as usize;
		(self.b[n.keys + i], if back == 0 { 0 } else { n.bottom - back }, self.uint(n.outs + i * n.out_size, n.out_size))
	}

	fn key(&self, n: &Node, i: usize) -> u8 {
		n.one.map_or_else(|| self.b[n.keys + i], |t| t.0)
	}

	fn step(&self, n: &Node, key: u8) -> Option<(usize, u64)> {
		if let Some((k, to, out)) = n.one {
			return (k == key).then_some((to, out));
		}
		let i = self.b[n.keys..n.keys + n.len].iter().position(|&k| k == key)?;
		let (_, to, out) = self.at(n, i);
		Some((to, out))
	}

	fn walk(&self, key: &str) -> Option<(Node, u64)> {
		let (mut n, mut sum) = (self.node(self.root), 0);
		for &k in key.as_bytes() {
			let (to, out) = self.step(&n, k)?;
			sum += out;
			n = self.node(to);
		}
		Some((n, sum))
	}

	pub fn get(&self, key: &str) -> Option<u64> {
		let (n, sum) = self.walk(key)?;
		n.last.then_some(sum + n.out)
	}

	/// starting calls f with each key that starts with p, in order, until it
	/// returns false.
	pub fn starting(&self, p: &str, f: &mut dyn FnMut(&str, u64) -> bool) {
		if let Some((n, sum)) = self.walk(p) {
			self.each(&n, sum, &mut p.as_bytes().to_vec(), f);
		}
	}

	fn each(&self, n: &Node, sum: u64, key: &mut Vec<u8>, f: &mut dyn FnMut(&str, u64) -> bool) -> bool {
		if n.last && !f(text(key), sum + n.out) {
			return false;
		}
		for i in (0..n.len).rev() {
			let (k, to, out) = self.at(n, i);
			key.push(k);
			let on = self.each(&self.node(to), sum + out, key, f);
			key.pop();
			if !on {
				return false;
			}
		}
		true
	}

	/// near calls f with each key at most d edits from word, d being 1 or 2,
	/// and how many edits that is.
	pub fn near(&self, word: &str, d: usize, f: &mut dyn FnMut(&str, u64, usize)) {
		let word: Vec<char> = word.chars().collect();
		let mut row = [FAR; 5];
		for j in 0..=d {
			row[d + j] = j as u8;
		}
		let mut s = Near { fst: self, word: &word, d, key: Vec::new(), f };
		s.visit(&self.node(self.root), 0, 0, row);
	}
}

const FAR: u8 = 9;

struct Near<'a> {
	fst: &'a Fst,
	word: &'a [char],
	d: usize,
	key: Vec<u8>,
	f: &'a mut dyn FnMut(&str, u64, usize),
}

impl Near<'_> {
	/// visit walks on from a key of i letters. row holds the edits between it
	/// and each start of the word whose length is i-d to i+d.
	fn visit(&mut self, n: &Node, i: usize, sum: u64, row: [u8; 5]) {
		let d = self.d;
		if n.last && self.word.len() + d >= i && self.word.len() <= i + d {
			let edits = row[self.word.len() + d - i] as usize;
			if edits <= d {
				(self.f)(text(&self.key), sum + n.out, edits);
			}
		}
		let some = self.only(i, &row);
		for k in (0..n.len).rev() {
			if some.is_some_and(|s| !s.contains(&self.fst.key(n, k))) {
				continue;
			}
			let (b, to, out) = self.fst.at(n, k);
			self.key.push(b);
			if b < 0x80 {
				self.letter(b as char, to, i, sum + out, row);
			} else {
				let more = b.leading_ones() - 1;
				self.rest(more, (b & (0x3f >> more)) as u32, to, i, sum + out, row);
			}
			self.key.pop();
		}
	}

	/// only gives the first bytes of the letters that can come next, when no
	/// edits are left.
	fn only(&self, i: usize, row: &[u8; 5]) -> Option<[u8; 5]> {
		let d = self.d;
		if row.iter().any(|&v| (v as usize) < d) {
			return None;
		}
		let mut some = [0; 5];
		for k in (0..=2 * d).filter(|&k| row[k] as usize == d) {
			if let Some(c) = (i + k).checked_sub(d).and_then(|j| self.word.get(j)) {
				some[k] = c.encode_utf8(&mut [0; 4]).as_bytes()[0];
			}
		}
		Some(some)
	}

	/// rest reads the last bytes of a letter.
	fn rest(&mut self, more: u32, c: u32, at: usize, i: usize, sum: u64, row: [u8; 5]) {
		if more == 0 {
			return self.letter(char::from_u32(c).unwrap_or(' '), at, i, sum, row);
		}
		let n = self.fst.node(at);
		for k in (0..n.len).rev() {
			let (b, to, out) = self.fst.at(&n, k);
			self.key.push(b);
			self.rest(more - 1, c << 6 | (b & 0x3f) as u32, to, i, sum + out, row);
			self.key.pop();
		}
	}

	fn letter(&mut self, c: char, to: usize, i: usize, sum: u64, row: [u8; 5]) {
		let d = self.d;
		let mut new = [FAR; 5];
		let mut best = FAR;
		for k in 0..=2 * d {
			let Some(j) = (i + 1 + k).checked_sub(d) else { continue };
			if j > self.word.len() {
				break;
			}
			let mut v = if k < 2 * d { row[k + 1] + 1 } else { FAR };
			if j > 0 {
				v = v.min(row[k] + (self.word[j - 1] != c) as u8);
				if k > 0 {
					v = v.min(new[k - 1] + 1);
				}
			}
			new[k] = v.min(FAR);
			best = best.min(v);
		}
		if best as usize <= d {
			self.visit(&self.fst.node(to), i + 1, sum, new);
		}
	}
}

fn text(key: &[u8]) -> &str {
	// Every key is a whole word.
	unsafe { core::str::from_utf8_unchecked(key) }
}
