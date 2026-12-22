//! Builds the word index from the word lists: entries.bin, postings.bin and
//! the two transducers.

use std::cmp::Ordering;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;

use engine::dict::{KOTUS, Map};
use engine::morph::*;
use engine::text::{norm, runes};

use crate::files::{Res, Writer, chunks, each, write};

#[derive(Clone)]
struct Entry<'a> {
	lemma: &'a str,
	pos: u16,
	homonym: u8,
	specs: [Spec; 3],
	labels: u8,
	source: u8,
}

const LABELS: [&str; 7] = ["vanh.", "vanhahk.", "murt.", "ark.", "sl.", "harv.", "run."];
const SOURCES: [&str; 3] = ["wikt", "vks", "sms"];

fn pos_of(s: &str) -> u16 {
	let bit = |w| match w {
		"substantiivi" => SUBST,
		"adjektiivi" => ADJ,
		"verbi" => VERB,
		"adverbi" => ADV,
		"interjektio" => INTERJ,
		"pronomini" => PRON,
		"numeraali" => NUM,
		"konjunktio" | "alistuskonjunktio" | "rinnastuskonjunktio" => CONJ,
		"prepositio" => PREP,
		"postpositio" => POSTP,
		"lyhenne" => ABBR,
		"kieltoverbi" => NEG,
		_ => 0,
	};
	s.split(|c: char| !c.is_alphabetic()).map(bit).fold(0, |a, b| a | b)
}

/// brackets takes them off, if s has both.
fn brackets(s: &str) -> (&str, bool) {
	let inner = s.strip_prefix('(').and_then(|s| s.strip_suffix(')'));
	(inner.unwrap_or(s).trim(), inner.is_some())
}

/// spec reads a type such as "10", "(5*B)", "mon. 38" or "1*(F)".
fn spec(s: &str) -> Option<Spec> {
	let (s, rare) = brackets(s.trim());
	let plural = s.strip_prefix("mon.");
	let (tn, av) = plural.unwrap_or(s).split_once('*').unwrap_or((plural.unwrap_or(s), ""));
	let (av, may_stay) = brackets(av.trim());
	let av = match av.as_bytes() {
		[] => 0,
		[c @ b'A'..=b'M'] => *c,
		_ => return None,
	};
	let flags = rare as u8 + if may_stay && av != 0 { GRADE_MAY_STAY } else { 0 } + if plural.is_some() { PLURAL_ONLY } else { 0 };
	Some(Spec { tn: tn.trim().parse().ok()?, av, flags })
}

fn specs(s: &str) -> Option<[Spec; 3]> {
	const SPECIAL: u8 = 98;
	let mut out = [Spec::default(); 3];
	if s.is_empty() {
		return Some(out);
	}
	if !s.contains(|c: char| c.is_ascii_digit()) {
		out[0].tn = SPECIAL;
		return Some(out);
	}
	for (i, part) in s.split(',').enumerate() {
		*out.get_mut(i)? = spec(part)?;
	}
	Some(out)
}

/// parse reads tab separated lines and counts the fields it can't.
fn parse(src: &str) -> (Vec<Entry<'_>>, usize) {
	let mut bad = 0;
	let mut out = Vec::new();
	for (i, line) in src.trim_start_matches('\u{feff}').lines().enumerate() {
		let mut col = line.split('\t').map(str::trim).chain(std::iter::repeat(""));
		let mut next = || col.next().unwrap();
		let (lemma, homonym, pos, types, extra) = (next(), next(), next(), next(), next());
		if lemma.is_empty() || i == 0 && lemma == "Hakusana" {
			continue;
		}
		let of = |names: &[&str]| extra.split(',').filter_map(|t| names.iter().position(|n| *n == t.trim())).collect::<Vec<_>>();
		let specs = specs(types);
		bad += (pos_of(pos) == 0 && !pos.is_empty()) as usize + specs.is_none() as usize;
		out.push(Entry {
			lemma,
			pos: pos_of(pos),
			homonym: homonym.parse().unwrap_or(0),
			specs: specs.unwrap_or_default(),
			labels: of(&LABELS).into_iter().fold(0, |m, i| m | 1 << i),
			source: of(&SOURCES).first().map_or(KOTUS, |&i| i as u8 + 1),
		});
	}
	(out, bad)
}

pub fn is_prefix(lemma: &str) -> bool {
	lemma.ends_with(['-', '\u{2010}', '\u{2011}'])
}

/// Form is a word form and an entry it is of. head is its first bytes, so that
/// most compare without a look at the text.
#[derive(Clone, Copy)]
struct Form {
	head: u64,
	at: u32,
	len: u32,
	id: u32,
}

/// Part is sorted forms, their texts in one string.
#[derive(Default)]
struct Part {
	text: String,
	forms: Vec<Form>,
}

fn head(b: &[u8]) -> u64 {
	let mut h = [0; 8];
	let n = b.len().min(8);
	h[..n].copy_from_slice(&b[..n]);
	u64::from_be_bytes(h)
}

impl Part {
	fn get(&self, f: &Form) -> &str {
		&self.text[f.at as usize..][..f.len as usize]
	}
	fn add(&mut self, form: &str, id: u32) {
		let form = norm(form);
		self.forms.push(Form { head: head(form.as_bytes()), at: self.text.len() as u32, len: form.len() as u32, id });
		self.text.push_str(&form);
	}
	fn sort(&mut self) {
		let text = &self.text;
		let get = |f: &Form| &text.as_bytes()[f.at as usize..][..f.len as usize];
		self.forms.sort_unstable_by(|a, b| a.head.cmp(&b.head).then_with(|| get(a).cmp(get(b))).then(a.id.cmp(&b.id)));
		self.forms.dedup_by(|a, b| a.id == b.id && a.head == b.head && get(a) == get(b));
	}
	fn has(&self, form: &str) -> bool {
		let h = head(form.as_bytes());
		self.forms.binary_search_by(|f| f.head.cmp(&h).then_with(|| self.get(f).cmp(form))).is_ok()
	}
}

/// Row is how an entry inflects: from its byte cut on by specs, and before it
/// by front.
#[derive(Default)]
struct Row {
	cut: usize,
	specs: [Spec; 3],
	front: Spec,
}

fn same_class(pos: u16, head: u16) -> bool {
	let nominal = SUBST | ADJ | NUM | PRON;
	pos == 0 || pos & head & VERB != 0 || pos & nominal != 0 && head & nominal != 0
}

/// resolve finds the word that ends a compound, which it inflects as.
fn resolve(entries: &[Entry], typed: &Map<&str, usize>, known: &dyn Fn(&str) -> bool, e: &Entry) -> Option<Row> {
	for extra in [false, true] {
		for (cut, _) in e.lemma.char_indices().skip(1) {
			let (front, head) = e.lemma.split_at(cut);
			if runes(head) < 2 {
				break;
			}
			let Some(h) = typed.get(head).map(|&h| &entries[h]).filter(|h| (h.source != KOTUS) == extra) else { continue };
			if (extra || e.source != KOTUS) && !known(front) || e.source != KOTUS && !same_class(e.pos, h.pos) {
				continue;
			}
			let own = if e.specs[0].tn == 51 { typed.get(front).map(|&f| entries[f].specs[0]) } else { None };
			return Some(Row { cut, specs: h.specs, front: own.unwrap_or_default() });
		}
	}
	None
}

struct Analysed {
	rows: Vec<Row>,
	parts: Vec<Part>,
	compounds: usize,
	unresolved: usize,
}

fn analyse(entries: &[Entry], kotus: &[Part]) -> Analysed {
	let mut typed = Map::default();
	for (i, e) in entries.iter().enumerate().filter(|(_, e)| !matches!(e.specs[0].tn, 0 | 50 | 51 | 99..)) {
		typed.entry(e.lemma).or_insert(i);
	}
	let known = |front: &str| kotus.iter().any(|p| p.has(norm(front).trim_end_matches('-')));
	let (mut compounds, mut unresolved) = (0, 0);
	let mut rows = Vec::with_capacity(entries.len());
	for e in entries {
		let inflects = e.pos == 0 || e.pos & (SUBST | ADJ | VERB | PRON | NUM) != 0;
		if !matches!(e.specs[0].tn, 0 | 50 | 51) || !inflects || is_prefix(e.lemma) {
			rows.push(Row { specs: e.specs, ..Row::default() });
			continue;
		}
		let row = resolve(entries, &typed, &known, e);
		*if row.is_some() { &mut compounds } else { &mut unresolved } += 1;
		rows.push(row.unwrap_or_default());
	}
	let lemmas: HashSet<_> = entries.iter().map(|e| norm(e.lemma)).collect();
	let own = |f: &str| lemmas.contains(&norm(f));
	let all: Vec<_> = entries.iter().zip(&rows).enumerate().collect();
	let some = chunks(&all);
	let parts = each(some.len(), Tables::new, |t, i| {
		let mut out = Part::default();
		for (id, (e, r)) in some[i] {
			if !is_prefix(e.lemma) {
				forms_of(t, e, r, &own, &mut |f| out.add(f, *id as u32));
			}
		}
		out.sort();
		out
	});
	Analysed { rows, parts, compounds, unresolved }
}

fn forms_of(t: &Tables, e: &Entry, r: &Row, own: &dyn Fn(&str) -> bool, add: &mut dyn FnMut(&str)) {
	add(e.lemma);
	let forms = if r.front.tn == 0 { t.full(e.lemma, r.cut, &r.specs, r.front) } else { t.entry(e.lemma, r.cut, &r.specs, r.front) };
	forms.iter().filter(|f| f.0.form != STEM && f.0.case != STEM).for_each(|f| add(f.1));
	if e.pos & ADJ == 0 {
		return;
	}
	let Some(c) = compare(&forms, e.lemma, r.cut, &r.specs) else { return };
	let mut new = |f: &str| {
		if !own(f) {
			add(f);
		}
	};
	for (degree, of) in [(&c.better, Tables::comparative as fn(&Tables, &str) -> Forms), (&c.best, Tables::superlative)] {
		degree.iter().filter(|s| !own(s)).for_each(|s| of(t, s).iter().for_each(|f| new(f.1)));
	}
	c.more.iter().chain(&c.most).for_each(|s| new(s));
}

/// merge calls f with each form in order and the entries it is of.
fn merge(parts: &[Part], mut f: impl FnMut(&str, &[u32]) -> Res<()>) -> Res<()> {
	let mut heads: Vec<(&Part, &[Form])> = parts.iter().map(|p| (p, &p.forms[..])).filter(|p| !p.1.is_empty()).collect();
	let less = |a: &(&Part, &[Form]), b: &(&Part, &[Form])| {
		let (x, y) = (&a.1[0], &b.1[0]);
		x.head.cmp(&y.head).then_with(|| a.0.get(x).cmp(b.0.get(y))).then(x.id.cmp(&y.id))
	};
	// Kept in order, the next form last.
	heads.sort_unstable_by(|a, b| less(b, a));
	let mut form = "";
	let mut ids = Vec::new();
	while let Some((part, forms)) = heads.pop() {
		let next = part.get(&forms[0]);
		if next != form {
			if !ids.is_empty() {
				f(form, &ids)?;
			}
			form = next;
			ids.clear();
		}
		ids.push(forms[0].id);
		if forms.len() > 1 {
			let rest = (part, &forms[1..]);
			let at = heads.partition_point(|h| less(h, &rest) == Ordering::Greater);
			heads.insert(at, rest);
		}
	}
	if ids.is_empty() { Ok(()) } else { f(form, &ids) }
}

pub fn build(files: &[String], dir: &Path) -> Res<()> {
	let mut src = String::new();
	for p in files {
		src.push_str(&fs::read_to_string(p)?);
		if !src.ends_with('\n') {
			src.push('\n');
		}
	}
	let (mut entries, bad) = parse(&src);
	let all = entries.len();
	let mut kotus = Vec::new();
	if entries.iter().any(|e| e.source != KOTUS) {
		let own: Vec<_> = entries.iter().filter(|e| e.source == KOTUS).cloned().collect();
		kotus = analyse(&own, &[]).parts;
		entries.retain(|e| e.source == KOTUS || !kotus.iter().any(|p| p.has(&norm(e.lemma))));
	}
	let a = analyse(&entries, &kotus);
	drop(kotus);
	fs::create_dir_all(dir)?;

	let mut lemmas = BTreeMap::new();
	for (id, e) in entries.iter().enumerate().filter(|(_, e)| !is_prefix(e.lemma)) {
		lemmas.entry(norm(e.lemma).into_owned()).or_insert(id as u64);
	}
	write(dir.join("lemmas.fst"), fst::Map::from_iter(lemmas)?.as_fst().as_bytes())?;

	// A form of one entry has its number; others say where the numbers are.
	const MOST: usize = 255;
	let mut postings = vec![0];
	let (mut forms, mut shared) = (0, 0);
	let mut out = fst::MapBuilder::memory();
	merge(&a.parts, |form, ids| {
		forms += 1;
		if let [id] = ids {
			return Ok(out.insert(form, (*id as u64) << 1 | 1)?);
		}
		shared += 1;
		out.insert(form, (postings.len() as u64) << 1)?;
		let ids = &ids[..ids.len().min(MOST)];
		postings.push(ids.len() as u8);
		postings.extend(ids.iter().flat_map(|id| id.to_le_bytes()));
		Ok(())
	})?;
	write(dir.join("forms.fst"), &out.into_inner()?)?;
	write(dir.join("postings.bin"), &postings)?;

	let mut w = Writer::default();
	w.u32(entries.len());
	let places = w.reserve(entries.len());
	let start = w.at();
	for (i, (e, r)) in entries.iter().zip(&a.rows).enumerate() {
		w.put(places + 4 * i, w.at() - start);
		w.0.extend((e.lemma.len() as u16).to_le_bytes());
		w.0.extend(e.lemma.as_bytes());
		w.0.extend(e.pos.to_le_bytes());
		w.0.extend([e.homonym, r.cut as u8]);
		w.0.extend(r.specs.iter().chain([&r.front]).flat_map(|s| [s.tn, s.av, s.flags]));
		w.0.extend([e.labels, e.source]);
	}
	write(dir.join("entries.bin"), &w.0)?;
	println!(
		"{} entries ({} compounds resolved, {} unresolved, {bad} odd fields, {} extra words dropped as forms of Kotus words), {forms} forms ({shared} ambiguous)",
		entries.len(),
		a.compounds,
		a.unresolved,
		all - entries.len()
	);
	Ok(())
}
