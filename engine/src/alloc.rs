//! A small, fast allocator. Sizes round up to a power of two and freed blocks
//! wait in a list for their size; big blocks that stay for good take only the
//! pages they need.

use core::alloc::{GlobalAlloc, Layout};
use core::arch::wasm32::{memory_grow, memory_size};
use core::cell::UnsafeCell;
use core::ptr::null_mut;

const PAGE: usize = 1 << 16;
const SMALLEST: usize = 16;

struct Heap {
	free: [*mut u8; 32],
	next: usize,
	end: usize,
}

pub struct Alloc(UnsafeCell<Heap>);

// The engine runs on one thread.
unsafe impl Sync for Alloc {}

unsafe extern "C" {
	static __heap_base: u8;
}

fn class(size: usize) -> u32 {
	size.max(SMALLEST).next_power_of_two().trailing_zeros()
}

impl Alloc {
	pub const fn new() -> Alloc {
		Alloc(UnsafeCell::new(Heap { free: [null_mut(); 32], next: 0, end: 0 }))
	}

	/// take cuts size bytes off the end of the heap, growing it when needed.
	fn take(&self, size: usize) -> *mut u8 {
		let h = unsafe { &mut *self.0.get() };
		if h.end == 0 {
			h.next = (&raw const __heap_base as usize).next_multiple_of(SMALLEST);
			h.end = memory_size(0) * PAGE;
		}
		let at = h.next;
		let to = at + size.next_multiple_of(SMALLEST);
		if to > h.end {
			if memory_grow(0, (to - h.end).div_ceil(PAGE)) == usize::MAX {
				return null_mut();
			}
			h.end = memory_size(0) * PAGE;
		}
		h.next = to;
		at as *mut u8
	}

	/// keep gives size bytes that are never freed.
	pub fn keep(&self, size: usize) -> &'static mut [u8] {
		let p = self.take(size);
		assert!(!p.is_null());
		unsafe { core::slice::from_raw_parts_mut(p, size) }
	}
}

unsafe impl GlobalAlloc for Alloc {
	unsafe fn alloc(&self, l: Layout) -> *mut u8 {
		let c = class(l.size());
		let list = unsafe { &mut (&mut *self.0.get()).free[c as usize] };
		let p = *list;
		if p.is_null() {
			return self.take(1 << c);
		}
		*list = unsafe { *(p as *mut *mut u8) };
		p
	}

	unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
		unsafe {
			let list = &mut (&mut *self.0.get()).free[class(l.size()) as usize];
			*(p as *mut *mut u8) = *list;
			*list = p;
		}
	}

	unsafe fn realloc(&self, p: *mut u8, l: Layout, size: usize) -> *mut u8 {
		if class(size) == class(l.size()) {
			return p;
		}
		unsafe {
			let q = self.alloc(Layout::from_size_align_unchecked(size, l.align()));
			if !q.is_null() {
				core::ptr::copy_nonoverlapping(p, q, size.min(l.size()));
				self.dealloc(p, l);
			}
			q
		}
	}
}
