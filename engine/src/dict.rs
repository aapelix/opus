use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};
use std::rc::Rc;

use crate::data::{Data, utf8};
use crate::fst::Fst;
use crate::morph::*;
use crate::text::{last, norm, runes, sort, starts_upper, strip};

/// Fx is a hash that is quick on short keys.
#[derive(Default)]
pub struct Fx(u32);

impl Hasher for Fx {
	fn write(&mut self, b: &[u8]) {
		for c in b.chunks(4) {
			let mut w = [0; 4];
			w[..c.len()].copy_from_slice(c);
			self.write_u32(u32::from_le_bytes(w));
		}
	}
	fn write_u8(&mut self, n: u8) {
		self.write_u32(n as u32);
	}
	fn write_u32(&mut self, n: u32) {
		self.0 = (self.0.rotate_left(5) ^ n).wrapping_mul(0x9e37_79b9);
	}
	fn finish(&self) -> u64 {
		self.0 as u64 | (self.0 as u64) << 32
	}
}

pub type Map<K, V> = HashMap<K, V, BuildHasherDefault<Fx>>;

pub const KOTUS: u8 = 0;
pub const WIKT: u8 = 1;

pub struct Rec {
	pub lemma: &'static str,
	pub pos: u16,
	pub homonym: u8,
	pub cut: usize,
	pub specs: [Spec; 3],
	pub front: Spec,
	pub labels: u8,
	pub source: u8,
}

impl Rec {
	pub fn is_verb(&self) -> bool {
		self.specs.iter().any(Spec::is_verb)
	}
	pub fn has(&self, pos: u16) -> bool {
		self.pos & pos != 0
	}
}

#[derive(Clone)]
pub struct Hit {
	pub id: u32,
	pub lemma: &'static str,
	pub form: String,
}

/// Analysis is a dictionary entry a word is a form of, and which forms.
#[derive(Clone)]
pub struct Analysis {
	pub id: u32,
	pub tags: Vec<Tag>,
	pub endings: Endings,
}

impl Analysis {
	pub fn is(&self, f: F) -> bool {
		self.tags.contains(&tag(f))
	}
}

pub struct Part {
	pub surface: String,
	pub lemma: &'static str,
}

const KEPT_FORMS: usize = 1024;
const KEPT_WORDS: usize = 2048;
const GUESS_MIN: usize = 4;
const MAX_PARTS: usize = 4;

pub struct Index {
	entries: Data,
	postings: Data,
	forms: Fst,
	lemmas: Fst,
	pub n: usize,
	pub tables: Tables,
	kept: RefCell<Map<u32, Rc<Forms>>>,
	analysed: RefCell<Map<Box<str>, Rc<[Analysis]>>>,
}

impl Index {
	pub fn new(entries: Data, postings: Data, forms: Fst, lemmas: Fst) -> Index {
		Index { n: entries.u32(0), entries, postings, forms, lemmas, tables: Tables::new(), kept: Default::default(), analysed: Default::default() }
	}

	pub fn rec(&self, id: u32) -> Option<Rec> {
		if id as usize >= self.n {
			return None;
		}
		let e = self.entries;
		let p = 4 + self.n * 4 + e.u32(4 + id as usize * 4);
		let n = e.u16(p) as usize;
		let lemma = utf8(&e.0[p + 2..p + 2 + n]);
		let b = &e.0[p + 2 + n..p + 2 + n + 18];
		let spec = |at: usize| Spec { tn: b[at], av: b[at + 1], flags: b[at + 2] };
		Some(Rec {
			lemma,
			pos: u16::from_le_bytes([b[0], b[1]]),
			homonym: b[2],
			cut: b[3] as usize,
			specs: [spec(4), spec(7), spec(10)],
			front: spec(13),
			labels: b[16],
			source: b[17],
		})
	}

	/// ids reads the entries of a value in the forms: one, or a place in the
	/// postings.
	fn ids(&self, v: u64) -> Vec<u32> {
		if v & 1 == 1 {
			return vec![(v >> 1) as u32];
		}
		let p = (v >> 1) as usize;
		(0..self.postings.0[p] as usize).map(|i| self.postings.u32(p + 1 + i * 4) as u32).collect()
	}

	fn push_hits(&self, form: &str, v: u64, out: &mut Vec<Hit>) {
		for id in self.ids(v) {
			let Some(r) = self.rec(id) else { continue };
			if out.iter().any(|h| h.id == id || h.lemma == r.lemma) {
				continue;
			}
			let form = if norm(r.lemma) == form { r.lemma } else { form };
			out.push(Hit { id, lemma: r.lemma, form: form.to_string() });
		}
	}

	pub fn exact(&self, q: &str) -> Vec<Hit> {
		let key = norm(q);
		let mut hits = Vec::new();
		if let Some(v) = self.forms.get(&key) {
			self.push_hits(&key, v, &mut hits);
			sort(&mut hits, |a, b| (norm(a.lemma) != key).cmp(&(norm(b.lemma) != key)));
			return hits;
		}
		for a in self.analyse(&key).iter() {
			if let Some(r) = self.rec(a.id).filter(|r| !hits.iter().any(|h: &Hit| h.lemma == r.lemma)) {
				hits.push(Hit { id: a.id, lemma: r.lemma, form: key.to_string() });
			}
		}
		hits
	}

	/// search gives the hits of a query and whether they are only close to it.
	pub fn search(&self, q: &str) -> (Vec<Hit>, bool) {
		const MOST: usize = 20;
		let key = norm(q);
		if key.is_empty() {
			return (Vec::new(), false);
		}
		let mut hits = self.exact(&key);
		self.forms.starting(&key, &mut |k, v| {
			let more = hits.len() < MOST;
			if more {
				self.push_hits(k, v, &mut hits);
			}
			more
		});
		if !hits.is_empty() {
			for h in &mut hits {
				if norm(h.lemma).starts_with(&*key) {
					h.form = h.lemma.to_string();
				}
			}
			return (hits, false);
		}
		let n = runes(&key);
		if n < 3 {
			return (hits, true);
		}
		let mut found = Vec::new();
		self.forms.near(&key, if n >= 6 { 2 } else { 1 }, &mut |k, v, edits| {
			found.push((edits, self.lemmas.get(k).is_none(), k.to_string(), v));
		});
		sort(&mut found, |a, b| a.cmp(b));
		for (_, _, form, v) in found {
			if hits.len() >= MOST {
				break;
			}
			self.push_hits(&form, v, &mut hits);
		}
		hits.truncate(MOST);
		(hits, true)
	}

	/// near gives the forms at most d edits, 1 or 2, from w.
	pub fn near(&self, w: &str, d: usize) -> Vec<String> {
		let mut out = Vec::new();
		self.forms.near(&norm(w), d, &mut |k, _, _| out.push(k.to_string()));
		out
	}

	pub fn complete(&self, key: &str, f: &mut dyn FnMut(&str, u32)) {
		self.lemmas.starting(key, &mut |k, v| {
			f(k, v as u32);
			true
		});
	}

	pub fn by_lemma(&self, lemma: &str) -> Vec<u32> {
		let key = norm(lemma);
		let Some(first) = self.lemmas.get(&key) else { return Vec::new() };
		let mut ids = vec![first as u32];
		for id in first as u32 + 1.. {
			if !self.rec(id).is_some_and(|r| norm(r.lemma) == key) {
				break;
			}
			ids.push(id);
		}
		ids
	}

	pub fn lookup_all(&self, form: &str) -> Vec<u32> {
		self.forms.get(&norm(form)).map_or(Vec::new(), |v| self.ids(v))
	}

	pub fn listed(&self, form: &str) -> bool {
		self.forms.get(&norm(form)).is_some()
	}

	/// lookup gives the entries form is a form of, from the best source that
	/// has any.
	pub fn lookup(&self, form: &str) -> Vec<u32> {
		let mut all = self.lookup_all(form);
		let rank = |id: u32| match self.rec(id) {
			Some(r) if r.source == KOTUS => 0,
			Some(r) if r.source == WIKT => 1,
			Some(r) if norm(r.lemma) == norm(form) => 2,
			_ => 3,
		};
		let best = all.iter().map(|&id| rank(id)).min().unwrap_or(3);
		all.retain(|&id| best < 3 && rank(id) == best);
		all
	}

	/// all_forms gives every form of an entry, with the cases of a verb's
	/// participles.
	pub fn all_forms(&self, id: u32) -> Rc<Forms> {
		if let Some(f) = self.kept.borrow().get(&id) {
			return f.clone();
		}
		let forms = Rc::new(self.rec(id).map_or_else(Forms::default, |r| {
			let mut out = self.tables.full(r.lemma, r.cut, &r.specs, r.front);
			out.shrink();
			out
		}));
		let mut kept = self.kept.borrow_mut();
		if kept.len() >= KEPT_FORMS {
			kept.clear();
		}
		kept.insert(id, forms.clone());
		forms
	}

	/// analyse finds what w is a form of, also with a possessive suffix or a
	/// clitic.
	pub fn analyse(&self, word: &str) -> Rc<[Analysis]> {
		let w = norm(word);
		if let Some(a) = self.analysed.borrow().get(&*w) {
			return a.clone();
		}
		let found: Rc<[Analysis]> = self.analyse_new(&w).into();
		let mut kept = self.analysed.borrow_mut();
		if kept.len() >= KEPT_WORDS {
			kept.clear();
		}
		kept.insert((&*w).into(), found.clone());
		found
	}

	fn analyse_new(&self, w: &str) -> Vec<Analysis> {
		let found = self.analyse_bare(w, "");
		if !found.is_empty() {
			return found;
		}
		for (clitic, front) in [("kin", "kin"), ("kaan", "kään"), ("ko", "kö"), ("han", "hän"), ("pa", "pä")] {
			for end in [clitic, front] {
				if let Some(stem) = w.strip_suffix(end).filter(|s| s.len() > 1) {
					let found = self.analyse_bare(stem, clitic);
					if !found.is_empty() {
						return found;
					}
				}
			}
		}
		Vec::new()
	}

	fn analyse_bare(&self, w: &str, clitic: &'static str) -> Vec<Analysis> {
		let mut out = Vec::new();
		for id in self.lookup(w) {
			let mut tags: Vec<Tag> = self.all_forms(id).iter().filter(|x| norm(x.1) == w).map(|x| x.0).collect();
			tags.dedup();
			if !tags.is_empty() {
				out.push(Analysis { id, tags, endings: Endings { possessive: "", clitic } });
			}
		}
		if out.is_empty() { self.analyse_possessive(w, clitic) } else { out }
	}

	pub fn analyse_possessive(&self, w: &str, clitic: &'static str) -> Vec<Analysis> {
		let Some(possessive) = possessive_of(w) else { return Vec::new() };
		let mut ids = Vec::new();
		let mut stems = possessive_stems(w);
		stems.extend(w.strip_suffix("en"));
		for s in stems {
			// The last two are for words that are always plural: "opintonsa".
			let mut tries = vec![s.to_string()];
			tries.extend(["n", "na", "nä", "t", "jen"].map(|end| [s, end].concat()));
			tries.extend(s.strip_suffix('e').map(|x| [x, "i"].concat()));
			for t in tries {
				ids.extend(self.lookup(&t));
			}
		}
		let bare = Endings { possessive, clitic: "" };
		let mut out = Vec::new();
		for id in crate::text::unique(ids) {
			let all = self.all_forms(id);
			let fits = |x: &(Tag, &str)| spell(&all, x.0, x.1, bare).is_some_and(|s| norm(&s) == w || long_third(&s, w));
			let mut tags: Vec<Tag> = all.iter().filter(fits).map(|x| x.0).collect();
			tags.dedup();
			if !tags.is_empty() {
				out.push(Analysis { id, tags, endings: Endings { possessive, clitic } });
			}
		}
		out
	}

	/// unlisted reports whether w is a form the index does not list: a case
	/// of a participle, a comparative or superlative, or a case of an entry
	/// the index does not inflect.
	pub fn unlisted(&self, w: &str) -> bool {
		let w = norm(w);
		let n = runes(&w);
		let mut seen = Vec::new();
		for cut in 1..=7.min(n.saturating_sub(3)) {
			let stem = strip(&w, cut);
			for end in ["", "a", "ä", "e", "i", "n", "s", "u", "y", "ut", "yt", "nen"] {
				for id in self.lookup_all(&[stem, end].concat()) {
					if seen.contains(&id) {
						continue;
					}
					if self.unlisted_of(id, &w) {
						return true;
					}
					seen.push(id);
				}
			}
		}
		false
	}

	fn unlisted_of(&self, id: u32, w: &str) -> bool {
		let has = |f: &Forms| f.iter().any(|x| norm(x.1) == w);
		let Some(r) = self.rec(id) else { return false };
		let all = self.all_forms(id);
		if has(&all) {
			return true;
		}
		let t = &self.tables;
		let spec = |tn| Spec { tn, ..Spec::default() };
		if r.is_verb() {
			return all.of(tag(PCP_AGENT)).any(|x| has(&t.plain(x, spec(10))));
		}
		if r.specs[0].tn == 0 {
			let tn = match r.lemma {
				l if r.has(NUM) && l.ends_with('s') => 45,
				l if l.ends_with("nen") => 38,
				l if l.ends_with("as") || l.ends_with("äs") => 41,
				_ => return false,
			};
			return has(&t.plain(r.lemma, spec(tn)));
		}
		r.has(ADJ | PRON) && t.compared(&all, r.lemma, r.cut, &r.specs, w)
	}

	/// parts_of_entry takes a compound in the dictionary apart.
	pub fn parts_of_entry(&self, id: u32) -> Vec<Part> {
		let Some(r) = self.rec(id).filter(|r| !r.has(ABBR)) else { return Vec::new() };
		let whole = norm(r.lemma);
		if r.cut == 0 {
			return if r.pos == SUBST { self.guess(&whole, SUBST, true, MAX_PARTS) } else { Vec::new() };
		}
		if !r.lemma.is_char_boundary(r.cut) {
			return Vec::new();
		}
		let (front, head) = r.lemma.split_at(r.cut);
		let (front, head) = (norm(front), norm(head));
		let mut p = self.join(&front, &head, (2, 3), SUBST | ADJ | VERB, true, 2);
		if p.is_empty() {
			p = self.guess(&whole, SUBST | ADJ, true, 2);
		}
		if p.is_empty() {
			p = self.join(&front, &head, (2, 3), SUBST | ADJ, true, MAX_PARTS);
		}
		p
	}

	/// parts_of_unknown takes a compound missing from the dictionary apart.
	pub fn parts_of_unknown(&self, word: &str) -> Vec<Part> {
		let w = norm(word);
		if !self.lookup(&w).is_empty() {
			return Vec::new();
		}
		self.guess(&w, SUBST | ADJ, false, MAX_PARTS)
	}

	/// compound reports whether w is a compound: modifiers followed by a form
	/// of a noun or adjective, which may have a possessive suffix or clitic.
	pub fn compound(&self, w: &str) -> bool {
		let w = norm(w);
		!w.contains(char::is_whitespace)
			&& splits(&w).any(|(front, head)| {
				let front = front.trim_end_matches('-');
				runes(front) >= 2
					&& runes(head) >= GUESS_MIN
					&& self.nominal(head)
					&& (self.modifier(front).is_some() || self.numeral(front) || !self.modifier_parts(front, MAX_PARTS - 1).is_empty())
			})
	}

	/// nominal reports whether w is a form of a noun or adjective, or a
	/// participle or noun made of a verb.
	fn nominal(&self, w: &str) -> bool {
		self.analyse(w)
			.iter()
			.any(|a| self.rec(a.id).is_some_and(|r| r.pos == 0 || r.has(SUBST | ADJ)) || a.tags.iter().any(|t| t.form == INF4 || t.form.pcp()))
	}

	/// numeral reports whether w is a form of a numeral, which a compound
	/// numeral starts with in the same case as it ends: "kahteenkymmeneen".
	fn numeral(&self, w: &str) -> bool {
		self.lookup_all(w).into_iter().any(|id| self.rec(id).is_some_and(|r| r.has(NUM)))
	}

	fn guess(&self, w: &str, pos: u16, base: bool, most: usize) -> Vec<Part> {
		if w.contains(char::is_whitespace) {
			return Vec::new();
		}
		splits(w)
			.filter(|(_, head)| !["ismi", "isti", "nisti", "otus", "into"].contains(head))
			.map(|(front, head)| self.join(front, head, (GUESS_MIN, GUESS_MIN), pos, base, most))
			.find(|p| !p.is_empty())
			.unwrap_or_default()
	}

	fn join(&self, front: &str, head: &str, min: (usize, usize), pos: u16, base: bool, most: usize) -> Vec<Part> {
		let front = front.trim_end_matches('-');
		if most < 2 || runes(front) < min.0 || runes(head) < min.1 {
			return Vec::new();
		}
		let ids = if base { self.by_lemma(head) } else { self.lookup(head) };
		let Some(lemma) = self.pick(&ids, |r| r.pos == 0 || r.has(pos)) else { return Vec::new() };
		let mut parts = self.modifiers(front, most - 1);
		if !parts.is_empty() {
			parts.push(Part { surface: head.to_string(), lemma });
		}
		parts
	}

	fn modifiers(&self, w: &str, most: usize) -> Vec<Part> {
		match self.modifier(w) {
			Some(lemma) => vec![Part { surface: w.to_string(), lemma }],
			None => self.modifier_parts(w, most),
		}
	}

	fn modifier_parts(&self, w: &str, most: usize) -> Vec<Part> {
		if most < 2 {
			return Vec::new();
		}
		for (a, b) in splits(w) {
			let a = a.trim_end_matches('-');
			if runes(a) < GUESS_MIN || runes(b) < GUESS_MIN {
				continue;
			}
			let Some(lemma) = self.modifier(b) else { continue };
			let mut parts = self.modifiers(a, most - 1);
			if !parts.is_empty() {
				parts.push(Part { surface: b.to_string(), lemma });
				return parts;
			}
		}
		Vec::new()
	}

	/// modifier gives the lemma of a word that can start a compound: a base
	/// form, a genitive, or "ihmis" of "ihminen".
	fn modifier(&self, w: &str) -> Option<&'static str> {
		let not_verb = |r: &Rec| !r.has(VERB | NEG);
		if let Some(l) = self.pick(&self.by_lemma(w), not_verb) {
			return Some(l);
		}
		let form_of = |id: u32, f: &[F], w: &str| f.iter().any(|&f| self.all_forms(id).of(tag(f)).any(|x| norm(x) == w));
		if let Some(stem) = w.strip_suffix('s') {
			let nen = [stem, "nen"].concat();
			let mut ids = self.by_lemma(&nen);
			ids.extend(self.lookup(&nen).into_iter().filter(|&id| form_of(id, &[INF4], &nen)));
			if let Some(l) = self.pick(&ids, |_| true) {
				return Some(l);
			}
		}
		let mut ids = self.lookup(w);
		ids.retain(|&id| self.rec(id).is_some_and(|r| not_verb(&r)) && form_of(id, &[GEN_SG, GEN_PL], w));
		self.pick(&ids, |_| true)
	}

	fn pick(&self, ids: &[u32], keep: impl Fn(&Rec) -> bool) -> Option<&'static str> {
		let good = |r: &Rec| keep(r) && !r.has(ABBR) && !r.lemma.contains(char::is_uppercase);
		ids.iter().filter_map(|&id| self.rec(id)).find(good).map(|r| r.lemma)
	}

	/// name returns w written as a name, if it is only ever a form of a name:
	/// "Helsingissä" for "helsingissä", "EU" for "eu".
	pub fn name(&self, w: &str) -> Option<String> {
		let ids = self.lookup_all(w);
		let mut upper = true;
		for &id in &ids {
			let r = self.rec(id).filter(|r| starts_upper(r.lemma))?;
			upper = upper && crate::text::after_first(r.lemma).contains(char::is_uppercase);
		}
		if ids.is_empty() {
			return None;
		}
		Some(if upper { crate::text::upper_all(w) } else { crate::text::upper_first(w) })
	}

	/// is_empty_word is true of words that say little on their own.
	pub fn is_empty_word(&self, id: u32) -> bool {
		self.rec(id).is_none_or(|r| r.has(PRON | CONJ | NEG | PREP | POSTP) || ["olla", "jokin", "joku"].contains(&r.lemma))
	}

	/// lemmas gives what a word can be a form of, unless it says little.
	pub fn lemmas(&self, word: &str) -> Vec<Cow<'static, str>> {
		let found = self.analyse(word);
		if found.iter().any(|a| self.is_empty_word(a.id)) {
			return Vec::new();
		}
		let mut out: Vec<_> = found.iter().filter_map(|a| self.rec(a.id)).map(|r| norm(r.lemma)).collect();
		sort(&mut out, |a, b| a.cmp(b));
		out.dedup();
		out
	}

	/// pos_of gives all that a lemma can be.
	pub fn pos_of(&self, lemma: &str) -> u16 {
		self.by_lemma(lemma).into_iter().filter_map(|id| self.rec(id)).fold(0, |p, r| p | r.pos)
	}

	/// split takes a word missing from the dictionary apart, if its end is a
	/// noun or adjective.
	pub fn split<'a>(&self, w: &'a str) -> (&'a str, &'a str) {
		if self.pos_of(w) != 0 {
			return ("", w);
		}
		splits(w).find(|(a, b)| a.len() > 2 && b.len() > 3 && self.pos_of(b) & (SUBST | ADJ) != 0).unwrap_or(("", w))
	}

	/// in_person turns "itsensä" to "itseni".
	pub fn in_person(&self, w: &str, possessive: &'static str) -> Option<String> {
		if let Some(verb) = w.strip_suffix("kseen")
			&& self.analyse(verb).iter().any(|a| a.is(INF1))
		{
			return Some([verb, "kse", possessive].concat());
		}
		if self.analyse(w).iter().any(|a| a.endings.possessive.is_empty()) {
			return None;
		}
		let found = self.analyse_possessive(w, "");
		let a = found.iter().find(|a| a.endings.possessive == "nsa")?;
		let all = self.all_forms(a.id);
		spell(&all, a.tags[0], all.first(a.tags[0])?, Endings { possessive, ..a.endings })
	}
}

/// splits gives each way to cut w in two.
pub fn splits(w: &str) -> impl Iterator<Item = (&str, &str)> {
	w.char_indices().skip(1).map(|(i, _)| w.split_at(i))
}

pub fn possessive_stems(t: &str) -> Vec<&str> {
	let mut v: Vec<&str> = ["ni", "si", "mme", "nne"].iter().filter_map(|s| t.strip_suffix(s)).collect();
	for s in ["nsa", "nsä"] {
		if let Some(x) = t.strip_suffix(s) {
			v.extend([x, &t[..x.len() + 1]]);
		}
	}
	for s in ["an", "än"] {
		v.extend(t.strip_suffix(s).filter(|x| last(x).is_some_and(|c| vowel(c) && c != 'å')));
	}
	v
}

fn possessive_of(w: &str) -> Option<&'static str> {
	let own = ["ni", "si", "mme", "nne"].into_iter().find(|s| w.ends_with(s));
	own.or(["nsa", "nsä", "an", "än", "en"].iter().any(|s| w.ends_with(s)).then_some("nsa"))
}

/// long_third reports whether w is short with -nsa in place of -an.
fn long_third(short: &str, w: &str) -> bool {
	let stem = w.strip_suffix("nsa").or(w.strip_suffix("nsä"));
	stem.is_some_and(|s| !s.is_empty() && strip(short, 2) == s)
}
