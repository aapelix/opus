//! What cloudflare/engine/wasm.ts calls.

use std::cell::{OnceCell, RefCell};

use crate::alloc::Alloc;
use crate::out::{num, raw};
use crate::spell::Speller;
use crate::{Answer, App, FILES, PAGED};

#[global_allocator]
static HEAP: Alloc = Alloc::new();

pub fn keep(size: usize) -> &'static mut [u8] {
	HEAP.keep(size)
}

#[link(wasm_import_module = "host")]
unsafe extern "C" {
	pub safe fn read(file: u32, block: u32, at: *mut u8, size: usize) -> u32;
}

#[derive(Default)]
struct State {
	app: OnceCell<App>,
	/// speller is there in place of app in a browser.
	speller: OnceCell<Speller>,
	/// io holds what the host wrote, and then the answer.
	io: RefCell<Vec<u8>>,
	files: RefCell<[&'static [u8]; FILES.len()]>,
}

thread_local! {
	static STATE: State = State::default();
}

/// input makes room for n bytes from the host.
#[unsafe(no_mangle)]
extern "C" fn input(n: usize) -> *mut u8 {
	STATE.with(|s| {
		let mut io = s.io.borrow_mut();
		*io = vec![0; n];
		io.as_mut_ptr()
	})
}

/// file makes room for file i.
#[unsafe(no_mangle)]
extern "C" fn file(i: usize, size: usize) -> *const u8 {
	let b = keep(size);
	let at = b.as_mut_ptr();
	STATE.with(|s| s.files.borrow_mut()[i] = b);
	at
}

/// start reads the files. The input is the version, and the sizes are those of
/// the paged files.
#[unsafe(no_mangle)]
extern "C" fn start(examples: usize, browse: usize) {
	STATE.with(|s| {
		let version = String::from_utf8_lossy(&s.io.take()).into_owned();
		let app = App::new(version, *s.files.borrow(), [examples, browse]);
		_ = s.app.set(app);
	});
}

/// learn reads the speller's files, put in as file 0.
#[unsafe(no_mangle)]
extern "C" fn learn() {
	STATE.with(|s| _ = s.speller.set(Speller::new(s.files.borrow()[0])));
}

/// spell checks the text in the input. The answer is its length and JSON.
#[unsafe(no_mangle)]
extern "C" fn spell() -> *const u8 {
	STATE.with(|s| {
		let text = String::from_utf8_lossy(&s.io.take()).into_owned();
		let json = s.speller.get().unwrap().answer(&text);
		s.io.replace([&(json.len() as u32).to_le_bytes(), json.as_bytes()].concat());
		s.io.borrow().as_ptr()
	})
}

/// handle answers the request in the input: a line with the method and the
/// address, then the body. The answer is a status, the lengths of what
/// follows, the headers and the body. When blocks are missing the status is 0
/// and the headers are the names of the blocks.
#[unsafe(no_mangle)]
extern "C" fn handle() -> *const u8 {
	STATE.with(|s| {
		let ask = String::from_utf8_lossy(&s.io.take()).into_owned();
		let app = s.app.get().unwrap();
		let a = app.answer(&ask).unwrap_or_else(|_| {
			let mut head = String::new();
			for b in app.pager.missing() {
				raw(&mut head, &[PAGED[b.file as usize], "/"]);
				num(&mut head, b.n as usize);
				head.push('\n');
			}
			Answer { status: 0, head, body: String::new() }
		});
		let mut io = Vec::with_capacity(12 + a.head.len() + a.body.len());
		for n in [a.status, a.head.len(), a.body.len()] {
			io.extend((n as u32).to_le_bytes());
		}
		io.extend(a.head.as_bytes());
		io.extend(a.body.as_bytes());
		s.io.replace(io);
		s.io.borrow().as_ptr()
	})
}
