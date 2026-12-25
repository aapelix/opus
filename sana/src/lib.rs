//! The engine's word index and inflection, which sana/src/engine.ts calls. The
//! input of each call and its answer are laid out as engine::data reads them.

use std::cell::{OnceCell, RefCell};

use engine::data::{Data, Reader};
use engine::dict::{Index, possessive_stems};
use engine::fst::Fst;
use engine::morph::*;
use engine::pages;
use engine::text::unique;
use engine::words::{Defs, best};
use fst::MapBuilder;

/// The four files of the index, and first.bin or the weights of the entries.
const FILES: usize = 6;
const DEFS: usize = 4;
const WEIGHTS: usize = 5;
const OWNERS: [&str; 5] = ["ni", "si", "nsa", "mme", "nne"];

struct State {
	files: RefCell<[&'static [u8]; FILES]>,
	index: OnceCell<Index>,
	tables: Tables,
	/// io holds the input, and then the answer.
	io: RefCell<Vec<u8>>,
	keys: RefCell<MapBuilder<Vec<u8>>>,
}

thread_local! {
	static STATE: State = State {
		files: Default::default(),
		index: OnceCell::new(),
		tables: Tables::new(),
		io: Default::default(),
		keys: RefCell::new(MapBuilder::memory()),
	};
}

impl State {
	fn file(&self, i: usize) -> Data {
		Data(self.files.borrow()[i])
	}

	fn ix(&self) -> &Index {
		let [entries, postings, forms, lemmas] = [0, 1, 2, 3].map(|i| self.file(i));
		self.index.get_or_init(|| Index::new(entries, postings, Fst::new(forms.0), Fst::new(lemmas.0)))
	}
}

#[derive(Default)]
struct Out(Vec<u8>);

impl Out {
	fn num(&mut self, mut n: usize) {
		while n >= 0x80 {
			self.0.push(n as u8 | 0x80);
			n >>= 7;
		}
		self.0.push(n as u8);
	}
	fn str(&mut self, s: &str) {
		self.num(s.len());
		self.0.extend(s.as_bytes());
	}
	fn strs<S: AsRef<str>>(&mut self, v: &[S]) {
		self.num(v.len());
		v.iter().for_each(|s| self.str(s.as_ref()));
	}
	fn nums(&mut self, v: &[u32]) {
		self.num(v.len());
		v.iter().for_each(|&n| self.num(n as usize));
	}
	fn tag(&mut self, t: Tag) {
		self.num(t.form.number());
		self.num(t.case.number());
	}
	fn forms(&mut self, all: &Forms) {
		self.num(all.len());
		for (t, text) in all.iter() {
			self.tag(t);
			self.str(text);
		}
	}
}

fn spec(r: &mut Reader) -> Spec {
	Spec { tn: r.num() as u8, av: r.num() as u8, flags: r.num() as u8 }
}

/// entry reads a lemma, its cut, its types and the type of its front.
fn entry<'a>(r: &mut Reader<'a>) -> (&'a str, usize, [Spec; 3], Spec) {
	(r.str(), r.num(), [spec(r), spec(r), spec(r)], spec(r))
}

/// room makes room for n bytes of input.
#[unsafe(no_mangle)]
extern "C" fn room(n: usize) -> *mut u8 {
	STATE.with(|s| {
		let mut io = s.io.borrow_mut();
		io.clear();
		io.resize(n, 0);
		io.as_mut_ptr()
	})
}

/// hold makes room for file i, which stays.
#[unsafe(no_mangle)]
extern "C" fn hold(i: usize, n: usize) -> *const u8 {
	let b = vec![0; n].leak();
	STATE.with(|s| s.files.borrow_mut()[i] = b);
	b.as_ptr()
}

macro_rules! calls {
	($($(#[$doc:meta])* $name:ident($s:ident, $r:ident, $w:ident) $body:block)*) => {
		$($(#[$doc])* #[unsafe(no_mangle)] extern "C" fn $name() -> *const u8 {
			STATE.with(|$s| {
				let input = $s.io.take();
				let ($r, $w) = (&mut Reader { b: &input, at: 0 }, &mut Out::default());
				$body
				$s.io.replace(std::mem::take(&mut $w.0));
				$s.io.borrow().as_ptr()
			})
		})*
	};
}

calls! {
	lookup(s, r, w) { w.nums(&s.ix().lookup(r.str())); }
	lookup_all(s, r, w) { w.nums(&s.ix().lookup_all(r.str())); }
	by_lemma(s, r, w) { w.nums(&s.ix().by_lemma(r.str())); }
	exact(s, r, w) { w.nums(&s.ix().exact(r.str()).iter().map(|h| h.id).collect::<Vec<_>>()); }
	lemmas(s, r, w) { w.strs(&s.ix().lemmas(r.str())); }
	listed(s, r, w) { w.num(s.ix().listed(r.str()) as usize); }
	compound(s, r, w) { w.num(s.ix().compound(r.str()) as usize); }
	empty_word(s, r, w) { w.num(s.ix().is_empty_word(r.num() as u32) as usize); }
	analyse(s, r, w) {
		let all = s.ix().analyse(r.str());
		w.num(all.len());
		for a in all.iter() {
			w.num(a.id as usize);
			w.str(a.endings.possessive);
			w.str(a.endings.clitic);
			w.num(a.tags.len());
			a.tags.iter().for_each(|t| w.tag(*t));
		}
	}
	all_forms(s, r, w) { w.forms(&s.ix().all_forms(r.num() as u32)); }
	parts(s, r, w) {
		let parts = s.ix().parts_of_entry(r.num() as u32);
		w.num(parts.len());
		for p in parts {
			w.str(&p.surface);
			w.str(p.lemma);
		}
	}
	/// parts_page shows the parts of an entry as its page does.
	parts_page(s, r, w) {
		let (ix, mut html) = (s.ix(), String::new());
		pages::compound(&mut html, ix, &Defs(s.file(DEFS)), &ix.parts_of_entry(r.num() as u32));
		w.str(&html);
	}
	split(s, r, w) {
		let (front, head) = s.ix().split(r.str());
		w.strs(&[front, head]);
	}
	in_person(s, r, w) {
		let (word, own) = (r.str(), r.str());
		let own = OWNERS.into_iter().find(|o| *o == own).unwrap();
		w.strs(s.ix().in_person(word, own).as_slice());
	}
	/// keys gives the lemmas that start with a text, in order.
	keys(s, r, w) {
		let mut all = Vec::new();
		s.ix().complete(r.str(), &mut |key, _| all.push(key.to_string()));
		w.strs(&all);
	}
	top(s, r, w) {
		let weights = s.file(WEIGHTS);
		w.nums(&best(s.ix(), r.str(), |id| weights.u16(2 * id as usize)));
	}

	entry_forms(s, r, w) {
		let (lemma, cut, specs, front) = entry(r);
		w.forms(&s.tables.entry(lemma, cut, &specs, front));
	}
	full_forms(s, r, w) {
		let (lemma, cut, specs, front) = entry(r);
		w.forms(&s.tables.full(lemma, cut, &specs, front));
	}
	plain_forms(s, r, w) {
		let (lemma, spec) = (r.str(), spec(r));
		w.forms(&s.tables.plain(lemma, spec));
	}
	/// forms_with gives those of a compound with back or front vowels.
	forms_with(s, r, w) {
		let (front, head, spec, back) = (r.str(), r.str(), spec(r), r.num() == 1);
		let mut out = Forms::new(front);
		s.tables.forms(head, spec, back, &mut out);
		w.forms(&out);
	}
	comparative(s, r, w) { w.forms(&s.tables.comparative(r.str())); }
	superlative(s, r, w) { w.forms(&s.tables.superlative(r.str())); }
	/// possessives gives each case of an entry with the suffix of each owner.
	possessives(s, r, w) {
		let (lemma, cut, specs, front) = entry(r);
		let all = s.tables.entry(lemma, cut, &specs, front);
		for t in (0..24).map(|i| tag(NOM_SG.plus(i))) {
			for owner in OWNERS {
				w.strs(&unique(all.of(t).filter_map(|x| with_possessive(&all, t, x, owner)).collect()));
			}
		}
	}
	comparison(s, r, w) {
		let (lemma, cut, specs, front) = entry(r);
		let c = compare(&s.tables.entry(lemma, cut, &specs, front), lemma, cut, &specs);
		w.num(c.is_some() as usize);
		c.iter().flat_map(|c| [&c.better, &c.best, &c.adverb, &c.more, &c.most]).for_each(|v| w.strs(v));
	}
	harmony(s, r, w) { w.num(s.tables.harmony(r.str()) as usize); }
	back(_s, r, w) { w.num(is_back(r.str()) as usize); }
	agreeing(_s, r, w) { w.num(is_agreeing(r.str()) as usize); }
	negative(_s, r, w) { w.strs(&negations(r.str())); }
	cut_syllables(_s, r, w) { w.strs(&syllables(r.str())); }
	stems(_s, r, w) { w.strs(&possessive_stems(r.str())); }

	/// add_keys puts keys in the transducer that is being built, in order.
	add_keys(s, r, _w) {
		let mut keys = s.keys.borrow_mut();
		for _ in 0..r.num() {
			let (key, value) = (r.str(), r.num());
			keys.insert(key, value as u64).unwrap();
		}
	}
	/// built gives the transducer after its size.
	built(s, _r, w) {
		let b = s.keys.replace(MapBuilder::memory()).into_inner().unwrap();
		w.0.extend((b.len() as u32).to_le_bytes());
		w.0.extend(b);
	}
}
