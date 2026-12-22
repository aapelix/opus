//! Reads the big files in blocks, which the host hands over when it has them.

use std::cell::{Cell, RefCell};

use crate::data::utf8;
use crate::dict::Map;

pub const BLOCK: usize = 1 << 16;
const KEPT: usize = 64;

/// Miss says that a block was not at hand. The host fetches the missing blocks
/// and asks again.
pub struct Miss;

pub type Got<T> = Result<T, Miss>;

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Block {
	pub file: u8,
	pub n: u32,
}

struct Page {
	b: &'static mut [u8],
	used: Cell<u32>,
}

#[derive(Default)]
pub struct Pager {
	pages: RefCell<Map<Block, Page>>,
	clock: Cell<u32>,
	missing: RefCell<Vec<Block>>,
}

#[cfg(target_arch = "wasm32")]
use crate::wasm::{keep, read};

/// Elsewhere whole files are in memory.
#[cfg(not(target_arch = "wasm32"))]
mod whole {
	pub fn keep(size: usize) -> &'static mut [u8] {
		vec![0; size].leak()
	}
	pub fn read(_: u32, _: u32, _: *mut u8, _: usize) -> u32 {
		0
	}
}
#[cfg(not(target_arch = "wasm32"))]
use whole::{keep, read};

impl Pager {
	pub fn missing(&self) -> Vec<Block> {
		self.missing.take()
	}

	/// with calls f with a block of size bytes.
	fn with(&self, id: Block, size: usize, f: impl FnOnce(&[u8])) -> Got<()> {
		self.clock.set(self.clock.get() + 1);
		let mut pages = self.pages.borrow_mut();
		if let Some(p) = pages.get(&id) {
			p.used.set(self.clock.get());
			f(&p.b[..size]);
			return Ok(());
		}
		let oldest = || pages.iter().min_by_key(|x| x.1.used.get()).map(|x| *x.0);
		let b = match oldest().filter(|_| pages.len() >= KEPT) {
			Some(old) => pages.remove(&old).unwrap().b,
			None => keep(BLOCK),
		};
		let ok = read(id.file as u32, id.n, b.as_mut_ptr(), size) == 1;
		if ok {
			f(&b[..size]);
		} else if !self.missing.borrow().contains(&id) {
			self.missing.borrow_mut().push(id);
		}
		// A block that was missing leaves a page that no one asks for.
		let id = if ok { id } else { Block { file: u8::MAX, n: self.clock.get() } };
		pages.insert(id, Page { b, used: Cell::new(if ok { self.clock.get() } else { 0 }) });
		if ok { Ok(()) } else { Err(Miss) }
	}
}

/// Blob is a file whose start is in memory.
pub struct Blob {
	pub hot: &'static [u8],
	pub size: usize,
	pub file: u8,
	pub pager: &'static Pager,
}

impl Blob {
	/// bytes copies n bytes. It asks for all blocks it misses, not only the
	/// first.
	pub fn bytes(&self, at: usize, n: usize) -> Got<Vec<u8>> {
		assert!(at + n <= self.size);
		let mut out = Vec::with_capacity(n);
		let (mut at, end) = (at, at + n);
		if at < self.hot.len() {
			let to = end.min(self.hot.len());
			out.extend_from_slice(&self.hot[at..to]);
			at = to;
		}
		let mut got = Ok(());
		while at < end {
			let (i, from) = (at / BLOCK, at % BLOCK);
			let part = (end - at).min(BLOCK - from);
			let id = Block { file: self.file, n: i as u32 };
			let one = self.pager.with(id, BLOCK.min(self.size - i * BLOCK), |b| out.extend_from_slice(&b[from..from + part]));
			got = got.and(one);
			at += part;
		}
		got.map(|_| out)
	}

	pub fn u32s(&self, at: usize, n: usize) -> Got<Vec<u32>> {
		Ok(self.bytes(at, 4 * n)?.chunks_exact(4).map(|b| u32::from_le_bytes(b.try_into().unwrap())).collect())
	}

	/// span reads what lies between entry i of a table of places and the next.
	pub fn span(&self, table: usize, i: usize) -> Got<Vec<u8>> {
		let at = self.u32s(table + 4 * i, 2)?;
		self.bytes(at[0] as usize, (at[1] - at[0]) as usize)
	}

	/// str reads a string that is most often short.
	pub fn str(&self, at: usize) -> Got<String> {
		const SHORT: usize = 64;
		let b = self.bytes(at, SHORT.min(self.size - at))?;
		let mut r = crate::data::Reader { b: &b, at: 0 };
		let n = r.num();
		if r.at + n <= b.len() {
			return Ok(utf8(&b[r.at..r.at + n]).to_string());
		}
		Ok(utf8(&self.bytes(at + r.at, n)?).to_string())
	}
}

/// every keeps going when one misses, so that one round asks for all.
pub fn every<T, U>(of: impl IntoIterator<Item = T>, f: impl FnMut(T) -> Got<U>) -> Got<Vec<U>> {
	let all: Vec<Got<U>> = of.into_iter().map(f).collect();
	all.into_iter().collect()
}
