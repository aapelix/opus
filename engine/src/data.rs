//! Reads the files Go wrote, with internal/blob, in place.

#[derive(Clone, Copy)]
pub struct Data(pub &'static [u8]);

impl Data {
	pub fn u32(self, at: usize) -> usize {
		u32::from_le_bytes(self.0[at..at + 4].try_into().unwrap()) as usize
	}
	pub fn u16(self, at: usize) -> u16 {
		u16::from_le_bytes([self.0[at], self.0[at + 1]])
	}
	pub fn read(self, at: usize) -> Reader<'static> {
		Reader { b: self.0, at }
	}
	/// find looks a key up in a table: how many there are, where each is, and
	/// the keys in order. It gives the key's place and what follows it.
	pub fn find(self, table: usize, key: &str) -> Option<(usize, Reader<'static>)> {
		let (mut lo, mut hi) = (0, self.u32(table));
		while lo < hi {
			let mid = (lo + hi) / 2;
			let mut r = self.read(self.u32(table + 4 + 4 * mid));
			match r.str().cmp(key) {
				core::cmp::Ordering::Less => lo = mid + 1,
				core::cmp::Ordering::Greater => hi = mid,
				core::cmp::Ordering::Equal => return Some((mid, r)),
			}
		}
		None
	}
}

#[derive(Clone)]
pub struct Reader<'a> {
	pub b: &'a [u8],
	pub at: usize,
}

impl<'a> Reader<'a> {
	#[inline(always)]
	pub fn num(&mut self) -> usize {
		let (mut n, mut shift) = (0, 0);
		loop {
			let x = self.b[self.at];
			self.at += 1;
			n |= ((x & 0x7f) as usize) << shift;
			if x < 0x80 {
				return n;
			}
			shift += 7;
		}
	}
	pub fn str(&mut self) -> &'a str {
		let n = self.num();
		let s = &self.b[self.at..self.at + n];
		self.at += n;
		utf8(s)
	}
	pub fn nums(&mut self) -> Vec<usize> {
		(0..self.num()).map(|_| self.num()).collect()
	}
	pub fn strs(&mut self) -> Vec<&'a str> {
		(0..self.num()).map(|_| self.str()).collect()
	}
}

pub fn utf8(b: &[u8]) -> &str {
	// Go writes whole strings only.
	unsafe { core::str::from_utf8_unchecked(b) }
}
