//! Reads and writes the data files.

use std::fs;
use std::hash::Hasher;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

use engine::data::Data;
use engine::dict::Index;
use engine::fst::Fst;

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

/// read keeps a file in memory for good.
pub fn read(path: impl AsRef<Path>) -> Res<&'static [u8]> {
	let path = path.as_ref();
	Ok(fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?.leak())
}

/// write puts a whole file in place at once.
pub fn write(path: impl AsRef<Path>, b: &[u8]) -> Res<()> {
	let tmp = path.as_ref().with_added_extension("tmp");
	fs::write(&tmp, b)?;
	Ok(fs::rename(tmp, path)?)
}

/// lines gives the lines of a file that are not empty.
pub fn lines(b: &[u8]) -> impl Iterator<Item = &[u8]> {
	b.split(|&c| c == b'\n').filter(|l| !l.is_empty())
}

/// Dict is the files of the word index. Each thread opens its own Index.
#[derive(Clone, Copy)]
pub struct Dict(pub [&'static [u8]; 4]);

pub const DICT: [&str; 4] = ["entries.bin", "postings.bin", "forms.fst", "lemmas.fst"];

impl Dict {
	pub fn open(dir: &Path) -> Res<Dict> {
		let mut f = [&[][..]; 4];
		for (f, name) in f.iter_mut().zip(DICT) {
			*f = read(dir.join(name))?;
		}
		Ok(Dict(f))
	}

	pub fn index(&self) -> Index {
		let [entries, postings, forms, lemmas] = self.0;
		Index::new(Data(entries), Data(postings), Fst::new(forms), Fst::new(lemmas))
	}
}

/// each calls f with 0 to n-1 on every core and gives the results in order.
/// Each thread makes its own state.
pub fn each<S, T: Send>(n: usize, state: impl Fn() -> S + Sync, f: impl Fn(&mut S, usize) -> T + Sync) -> Vec<T> {
	let next = AtomicUsize::new(0);
	let work = || {
		let mut s = state();
		let mut out = Vec::new();
		loop {
			let i = next.fetch_add(1, Ordering::Relaxed);
			if i >= n {
				return out;
			}
			out.push((i, f(&mut s, i)));
		}
	};
	let mut all: Vec<_> = thread::scope(|s| {
		let threads: Vec<_> = (0..cores().min(n)).map(|_| s.spawn(work)).collect();
		threads.into_iter().flat_map(|t| t.join().unwrap()).collect()
	});
	all.sort_unstable_by_key(|x| x.0);
	all.into_iter().map(|x| x.1).collect()
}

pub fn cores() -> usize {
	thread::available_parallelism().map_or(1, |n| n.get())
}

/// chunks splits v for each: many more parts than cores, as some take longer.
pub fn chunks<T>(v: &[T]) -> Vec<&[T]> {
	v.chunks(v.len().div_ceil(16 * cores()).max(1)).collect()
}

/// Digest is FNV-1a in 64 bits, enough to see whether a file has changed.
pub struct Digest(u64);

impl Default for Digest {
	fn default() -> Digest {
		Digest(0xcbf2_9ce4_8422_2325)
	}
}

impl Hasher for Digest {
	fn write(&mut self, b: &[u8]) {
		self.0 = b.iter().fold(self.0, |h, &c| (h ^ c as u64).wrapping_mul(0x100_0000_01b3));
	}
	fn finish(&self) -> u64 {
		self.0
	}
}

pub fn digest(b: &[u8]) -> u64 {
	let mut d = Digest::default();
	d.write(b);
	d.finish()
}

/// Writer lays out a file for engine::data to read.
#[derive(Default)]
pub struct Writer(pub Vec<u8>);

impl Writer {
	pub fn at(&self) -> usize {
		self.0.len()
	}
	pub fn u32(&mut self, n: usize) {
		self.0.extend((n as u32).to_le_bytes());
	}
	pub fn num(&mut self, mut n: usize) {
		while n >= 0x80 {
			self.0.push(n as u8 | 0x80);
			n >>= 7;
		}
		self.0.push(n as u8);
	}
	pub fn str(&mut self, s: &str) {
		self.num(s.len());
		self.0.extend(s.as_bytes());
	}
	pub fn strs<S: AsRef<str>>(&mut self, v: &[S]) {
		self.num(v.len());
		v.iter().for_each(|s| self.str(s.as_ref()));
	}
	pub fn nums(&mut self, v: &[u32]) {
		self.num(v.len());
		v.iter().for_each(|&n| self.num(n as usize));
	}
	/// reserve makes room for n numbers that put fills in later.
	pub fn reserve(&mut self, n: usize) -> usize {
		let at = self.at();
		self.0.resize(at + 4 * n, 0);
		at
	}
	pub fn put(&mut self, at: usize, n: usize) {
		self.0[at..at + 4].copy_from_slice(&(n as u32).to_le_bytes());
	}
	/// mark puts where the file ends now.
	pub fn mark(&mut self, at: usize) {
		self.put(at, self.at());
	}
	/// table writes keys in order, each with what f writes of it.
	pub fn table<'a, V: 'a>(
		&mut self,
		m: impl IntoIterator<Item = (&'a String, &'a V), IntoIter: ExactSizeIterator>,
		mut f: impl FnMut(&mut Writer, &V),
	) {
		let m = m.into_iter();
		self.u32(m.len());
		let at = self.reserve(m.len());
		for (i, (k, v)) in m.enumerate() {
			self.mark(at + 4 * i);
			self.str(k);
			f(self, v);
		}
	}
}
